import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import {
  handleStudioApiRequest,
  issueServerAuthToken,
  _seedTestAuthAccount,
} from '../server/studioBackendEngine.mjs';
import { discoverModelsFromKey, getProviderModels } from '../src/services/aiModelDiscoveryService';
import { parsePromptPipelineCommands } from '../src/services/promptPipelineOrchestrator';
import {
  saveUserProfile,
  restoreUserProfileFromServer,
  getUserProfile,
} from '../src/services/userProfileService';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

interface RoutePayloadResponse {
  success?: boolean;
  code?: string;
  encryptedAtRest?: boolean;
  discoveryMode?: string;
  dispatched?: boolean;
  status?: string;
  videoUrl?: string;
  [key: string]: unknown;
}

async function requestJson(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: RoutePayloadResponse; text: string }> {
  return new Promise((resolve, reject) => {
    const bodyStr = payload !== undefined ? JSON.stringify(payload) : '';
    const reqHeaders: Record<string, string | number> = { ...headers };
    if (payload !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    const req = http.request(
      { hostname: '127.0.0.1', port, path: urlPath, method, headers: reqHeaders },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: RoutePayloadResponse;
          try {
            json = text ? (JSON.parse(text) as RoutePayloadResponse) : {};
          } catch {
            json = {};
          }
          resolve({ status: Number(res.statusCode || 500), json, text });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('Detailed Audit & Acceptance: API Key Binding, Model Discovery & Plugin URL Web', () => {
  let server: http.Server;
  let port = 0;
  const userCode = 'SNP_AUDIT_API_01';
  let authToken = '';
  const origLocalStorage = globalThis.localStorage;
  const origSessionStorage = globalThis.sessionStorage;

  beforeAll(async () => {
    _seedTestAuthAccount({
      code: userCode,
      password: 'AuditPass#1234',
      clientName: 'Audit Tester',
      registeredGmail: 'audit@synapes.local',
    });
    authToken = issueServerAuthToken(userCode);
    server = http.createServer(async (req, res) => {
      const handled = await handleStudioApiRequest(req, res);
      if (!handled) {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const profileFile = path.resolve(process.cwd(), 'data', 'user_profiles', `${userCode}.json`);
    if (fs.existsSync(profileFile)) {
      fs.rmSync(profileFile, { force: true });
    }
  });

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
    globalThis.sessionStorage.setItem(`synapes_auth_token_${userCode}`, authToken);
    globalThis.sessionStorage.setItem('synapes_auth_token', authToken);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(globalThis, 'localStorage', {
      value: origLocalStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: origSessionStorage,
      configurable: true,
      writable: true,
    });
  });

  it('A1. Profile backup encrypts all provider keys at rest and restore merges local keys without overwriting non-empty keys', async () => {
    // 1. Verify live server encryption at rest + decrypt roundtrip
    const serverSnapshot = {
      code: userCode,
      name: 'Audit Tester',
      email: 'audit@synapes.local',
      aiConfig: {
        mode: 'gemini',
        activeProvider: 'gemini',
        gemini: { apiKey: '', model: 'gemini-2.5-flash' },
        openai: { apiKey: '', model: 'gpt-4o' },
        claude: { apiKey: '', model: 'claude-3-7-sonnet-20250219' },
        deepseek: { apiKey: '', model: 'deepseek-chat' },
        grok: { apiKey: '', model: 'grok-2' },
        plugin: { apiToken: '', endpointUrl: 'https://hooks.example.com/v1', name: 'custom-webhook' },
        threeDEngine: { provider: 'tripo3d-api', apiKey: '', workerUrl: '', modelId: 'v2.5-20250123' },
        videoAiEngine: { provider: 'zhipu-cogvideox', apiKey: '', workerUrl: '', modelId: 'cogvideox-flash', durationSec: 5 },
      },
      channels: [],
      projects: [],
    };

    const backupSecret = {
      ...serverSnapshot,
      aiConfig: {
        ...serverSnapshot.aiConfig,
        openai: { apiKey: 'sk-proj-secret-server-1234', model: 'gpt-4o' },
      },
    };
    const saveRes = await requestJson(
      port,
      'POST',
      '/api/user/profile-backup',
      { userCode, profile: backupSecret },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(saveRes.status).toBe(200);
    expect(saveRes.json.encryptedAtRest).toBe(true);

    const diskFile = path.resolve(process.cwd(), 'data', 'user_profiles', `${userCode}.json`);
    const diskRaw = fs.readFileSync(diskFile, 'utf8');
    expect(diskRaw).not.toContain('sk-proj-secret-server-1234');
    expect(diskRaw).toContain('enc:gcm:v1:');

    // 2. Seed local profile with freshly bound keys for ALL providers
    vi.useFakeTimers();
    saveUserProfile(userCode, {
      name: 'Audit Tester',
      aiConfig: {
        mode: 'openai',
        activeProvider: 'openai',
        gemini: { apiKey: 'AIzaSyLocalGeminiKey12345', model: 'gemini-2.5-flash' },
        openai: { apiKey: 'sk-proj-LocalOpenAiKey9999', model: 'gpt-4o' },
        claude: { apiKey: 'sk-ant-api03-LocalClaudeKey', model: 'claude-3-7-sonnet-20250219' },
        deepseek: { apiKey: 'sk-LocalDeepSeekKey888888', model: 'deepseek-chat' },
        grok: { apiKey: 'xai-LocalGrokKey7777777', model: 'grok-2' },
        plugin: {
          apiToken: 'plg_LocalPluginToken6666',
          endpointUrl: 'https://my-local-plugin.example.com/gen',
          name: 'custom-webhook',
        },
        threeDEngine: {
          provider: 'tripo3d-api',
          apiKey: 'tsk_LocalTripoKey555555',
          workerUrl: 'https://local-3d.trycloudflare.com',
          modelId: 'v2.5-20250123',
        },
        videoAiEngine: {
          provider: 'runway',
          apiKey: 'rk_LocalRunwayKey444444',
          workerUrl: '',
          modelId: 'gen4_turbo',
          durationSec: 5,
        },
      },
    });
    vi.clearAllTimers();
    vi.useRealTimers();

    // Server returns empty keys in snapshot -> restoreUserProfileFromServer must NOT wipe local keys
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          profile: serverSnapshot,
          checksumValid: true,
          updatedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const restored = await restoreUserProfileFromServer(userCode);
    expect(restored.success).toBe(true);
    const mergedCfg = restored.profile!.aiConfig;
    expect(mergedCfg.gemini.apiKey).toBe('AIzaSyLocalGeminiKey12345');
    expect(mergedCfg.openai.apiKey).toBe('sk-proj-LocalOpenAiKey9999');
    expect(mergedCfg.claude.apiKey).toBe('sk-ant-api03-LocalClaudeKey');
    expect(mergedCfg.deepseek.apiKey).toBe('sk-LocalDeepSeekKey888888');
    expect(mergedCfg.grok.apiKey).toBe('xai-LocalGrokKey7777777');
    expect(mergedCfg.plugin.apiToken).toBe('plg_LocalPluginToken6666');
    expect(mergedCfg.threeDEngine?.apiKey).toBe('tsk_LocalTripoKey555555');
    expect(mergedCfg.videoAiEngine?.apiKey).toBe('rk_LocalRunwayKey444444');
    expect(getUserProfile(userCode).aiConfig.openai.apiKey).toBe('sk-proj-LocalOpenAiKey9999');
  });

  it('A2. AiEngineSettingsView draft synchronizes models and endpoints when config changes', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'AiEngineSettingsView.tsx'),
      'utf8'
    );
    expect(src).toMatch(/models:\s*Record<string,\s*string>/);
    expect(src).toContain('currentDraft.models');
    expect(src).toContain('currentDraft.endpoints');
  });

  it('B1. discoverModelsFromKey for OpenAI with non-chat models does NOT fall through into /api/plugin/discover-models', async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      calledUrls.push(url);
      if (url.includes('api.openai.com')) {
        return new Response(JSON.stringify({ data: [{ id: 'text-embedding-3-large' }, { id: 'whisper-1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: false, models: [] }), { status: 400 });
    });

    const res = await discoverModelsFromKey('openai', 'sk-proj-OnlyEmbeddingsKey1234');
    expect(res.success).toBe(false);
    expect(res.models).toEqual([]);
    expect(calledUrls).toEqual(['https://api.openai.com/v1/models']);
    expect(calledUrls.some((u) => u.includes('/api/plugin/discover-models'))).toBe(false);
  });

  it('B2. discoverModelsFromKey falls back to backend /api/ai/discover-models when browser CORS/network blocks direct fetch', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.anthropic.com/v1/models' && init?.headers && 'anthropic-dangerous-direct-browser-access' in (init.headers as Record<string, string>)) {
        throw new TypeError('Failed to fetch (simulated browser CORS block)');
      }
      if (url === '/api/ai/discover-models') {
        const parsedBody = JSON.parse(String(init?.body || '{}'));
        const reqHeaders = (init?.headers || {}) as Record<string, string>;
        const backendRes = await requestJson(port, 'POST', '/api/ai/discover-models', parsedBody, reqHeaders);
        return new Response(JSON.stringify(backendRes.json), {
          status: backendRes.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.anthropic.com/v1/models') {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'claude-3-7-sonnet-20250219', display_name: 'Claude 3.7 Sonnet' },
              { id: 'claude-3-5-haiku-20241022', display_name: 'Claude 3.5 Haiku' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const res = await discoverModelsFromKey('claude', 'sk-ant-api03-testCorsFallback999');
      expect(res.success).toBe(true);
      expect(res.models.map((m) => m.id)).toContain('claude-3-7-sonnet-20250219');
      expect(fetchSpy.mock.calls.some(([u]) => String(u) === '/api/ai/discover-models')).toBe(true);
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('B3. Backend /api/plugin/discover-models respects explicit DeepSeek/Custom endpoint over sk- regex & handles keyless Webhook/ComfyUI URLs', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const probedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      probedUrls.push(url);
      if (url === 'https://api.deepseek.com/v1/models') {
        return new Response(
          JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://my-comfy.trycloudflare.com/v1/models') {
        return new Response('Not found', { status: 404 });
      }
      if (url === 'https://my-comfy.trycloudflare.com/system_stats') {
        return new Response(JSON.stringify({ system: { comfyui_version: '0.3.14' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://hook.customvideo.example.com/v1/models') {
        return new Response('Not found', { status: 404 });
      }
      if (url === 'https://hook.customvideo.example.com/render') {
        return new Response(JSON.stringify({ ok: true, service: 'custom-render' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      // 1. DeepSeek sk-... key with explicit endpoint MUST NOT hit api.openai.com
      const dsRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: 'sk-deepseek999999999999999999', endpoint: 'https://api.deepseek.com/v1' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(dsRes.status).toBe(200);
      expect(dsRes.json.success).toBe(true);
      expect(probedUrls).toContain('https://api.deepseek.com/v1/models');
      expect(probedUrls).not.toContain('https://api.openai.com/v1/models');

      // 2. Empty key & no endpoint still returns 400 EMPTY_KEY
      const emptyRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: '123' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(emptyRes.status).toBe(400);
      expect(emptyRes.json.code).toBe('EMPTY_KEY');

      // 3. Keyless ComfyUI Worker URL succeeds via /system_stats
      const comfyRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: '', endpoint: 'https://my-comfy.trycloudflare.com' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(comfyRes.status).toBe(200);
      expect(comfyRes.json.success).toBe(true);
      expect(comfyRes.json.discoveryMode).toBe('comfyui_worker');

      // 4. Keyless Custom Webhook URL verifies reachability & blocks SSRF
      const ssrfRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: '', endpoint: 'https://127.0.0.1/webhook' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(ssrfRes.status).toBe(403);

      const hookRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: '', endpoint: 'https://hook.customvideo.example.com/render' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(hookRes.status).toBe(200);
      expect(hookRes.json.success).toBe(true);
      expect(hookRes.json.discoveryMode).toBe('webhook_reachable');
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('C1. CreateProjectModal exposes Custom Plugin URL input in Step 1 (no UX deadlock before script_preview)', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'CreateProjectModal.tsx'),
      'utf8'
    );
    const previewIdx = src.indexOf("workflowStep === 'script_preview'");
    const firstInputStep = src.slice(0, previewIdx > 0 ? previewIdx : src.length);
    expect(firstInputStep).toContain('setInlineCustomPluginUrl');
    expect(src).toMatch(/selectedPluginTool\s*===\s*['"]custom['"]\s*&&\s*\r?\n?\s*\/\^https:\\\/\\\//);
  });

  it('C2. /api/plugin/dispatch rejects SSRF/placeholder URLs and dispatches keyless custom webhook end-to-end', async () => {
    const blockedSsrf = await requestJson(
      port,
      'POST',
      '/api/plugin/dispatch',
      {
        provider: 'custom',
        endpoint: 'https://127.0.0.1:8443/hook',
        allowKeylessWebhook: true,
        prompt: 'test ssrf',
      },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(blockedSsrf.status).toBe(403);

    const placeholderUrl = await requestJson(
      port,
      'POST',
      '/api/plugin/dispatch',
      {
        provider: 'custom',
        endpoint: 'https://your-custom-api.com/v1/generate',
        allowKeylessWebhook: true,
        prompt: 'test placeholder',
      },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(placeholderUrl.status).toBe(400);

    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);
    const fakeMp4 = Buffer.alloc(64, 0x20);
    fakeMp4.write('ftypisom', 4, 'ascii');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://video-hook.example.com/generate') {
        return new Response(
          JSON.stringify({
            jobId: 'hook_job_1',
            result: { mp4_url: 'https://cdn.example.com/output_clip.mp4' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://cdn.example.com/output_clip.mp4') {
        return new Response(fakeMp4, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const dispatchOk = await requestJson(
        port,
        'POST',
        '/api/plugin/dispatch',
        {
          provider: 'custom',
          endpoint: 'https://video-hook.example.com/generate',
          allowKeylessWebhook: true,
          prompt: 'Cận cảnh robot AI trong studio',
          inputMapping: '{"prompt":"{{prompt}}","duration":{{duration}}}',
          outputMapping: 'result.mp4_url',
        },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(dispatchOk.status).toBe(200);
      expect(dispatchOk.json.success).toBe(true);
      expect(dispatchOk.json.dispatched).toBe(true);
      expect(dispatchOk.json.status).toBe('completed');
      expect(dispatchOk.json.videoUrl).toContain('/api/render-jobs/saved?jobId=');
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('D1. OpenAI-compatible custom endpoint keeps non-gpt chat models & keyless Plugin URL caches discovered models', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://openrouter.ai/api/v1/models') {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'meta-llama/llama-3.3-70b-instruct' },
              { id: 'qwen/qwen-2.5-72b-instruct' },
              { id: 'whisper-1' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/plugin/discover-models') {
        return new Response(
          JSON.stringify({
            success: true,
            vendor: 'hook.keyless.example.com',
            endpoint: 'https://hook.keyless.example.com/render',
            models: [
              { id: 'wan-2.2-custom', name: 'Wan 2.2 Custom', tag: 'Webhook Live', isLiveFromKey: true },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const openRouterRes = await discoverModelsFromKey(
      'openai',
      'sk-or-v1-testkey1234567890',
      'https://openrouter.ai/api/v1'
    );
    expect(openRouterRes.success).toBe(true);
    expect(openRouterRes.models.map((m) => m.id)).toContain('meta-llama/llama-3.3-70b-instruct');
    expect(openRouterRes.models.map((m) => m.id)).toContain('qwen/qwen-2.5-72b-instruct');
    expect(openRouterRes.models.map((m) => m.id)).not.toContain('whisper-1');

    const keylessRes = await discoverModelsFromKey(
      'plugin',
      '',
      'https://hook.keyless.example.com/render'
    );
    expect(keylessRes.success).toBe(true);
    const restoredPluginModels = getProviderModels('plugin', {
      mode: 'plugin',
      activeProvider: 'plugin',
      gemini: { apiKey: '', model: 'gemini-2.5-flash' },
      openai: { apiKey: '', model: 'gpt-4o' },
      claude: { apiKey: '', model: 'claude-3-7-sonnet-20250219' },
      deepseek: { apiKey: '', model: 'deepseek-chat' },
      grok: { apiKey: '', model: 'grok-2' },
      plugin: { apiToken: '', endpointUrl: 'https://hook.keyless.example.com/render', name: 'custom-webhook' },
    });
    expect(restoredPluginModels.map((m) => m.id)).toContain('wan-2.2-custom');
  });

  it('D2. Custom Plugin URL async webhook resolves relative nested status_url, interpolates {{model}}, polls, persists & streams MP4', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const fakeMp4 = Buffer.alloc(128, 0x20);
    fakeMp4.write('ftypisom', 4, 'ascii');
    let capturedSubmitBody: Record<string, unknown> = {};
    let capturedGenericAuthHeader: string | null = 'UNSET';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://async-hook.example.com/v1/render') {
        capturedSubmitBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            task_id: 'async_99',
            data: { status_url: '/v1/tasks/async_99' },
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://async-hook.example.com/v1/tasks/async_99') {
        return new Response(
          JSON.stringify({
            status: 'completed',
            data: { media: { mp4: 'https://cdn.example.com/async_99.mp4' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://cdn.example.com/async_99.mp4') {
        return new Response(fakeMp4, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
      }
      if (url === 'https://generic-hook.example.com/run') {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedGenericAuthHeader = hdrs.Authorization ?? null;
        return new Response(
          JSON.stringify({ status: 'completed', out: { clip: 'https://cdn.example.com/async_99.mp4' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const dispatchRes = await requestJson(
        port,
        'POST',
        '/api/plugin/dispatch',
        {
          provider: 'custom',
          modelId: 'my-wan-2.2-pro',
          endpoint: 'https://async-hook.example.com/v1/render',
          allowKeylessWebhook: true,
          prompt: 'Flying car over Saigon skyline',
          inputMapping: '{"prompt":"{{prompt}}","model":"{{model}}","duration":{{duration}}}',
          outputMapping: 'data.media.mp4',
        },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(dispatchRes.status).toBe(200);
      expect(dispatchRes.json.status).toBe('processing');
      expect(capturedSubmitBody.model).toBe('my-wan-2.2-pro');
      const jobId = String(dispatchRes.json.jobId || '');
      expect(jobId).toBeTruthy();

      const pollRes = await requestJson(
        port,
        'GET',
        `/api/render-jobs/status?jobId=${encodeURIComponent(jobId)}`,
        undefined,
        { Authorization: `Bearer ${authToken}` }
      );
      expect(pollRes.status).toBe(200);
      expect(pollRes.json.status).toBe('completed');
      expect(pollRes.json.videoUrl).toBe(`/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`);

      // Stream saved MP4 with Range request
      const savedRes = await requestJson(
        port,
        'GET',
        `/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`,
        undefined,
        { Authorization: `Bearer ${authToken}`, Range: 'bytes=0-15' }
      );
      expect(savedRes.status).toBe(206);
      expect(savedRes.text.length).toBe(16);

      // Generic branch keyless dispatch omits empty Authorization header & extracts outputMapping
      const genericRes = await requestJson(
        port,
        'POST',
        '/api/plugin/dispatch',
        {
          provider: 'custom',
          endpoint: 'https://generic-hook.example.com/run',
          allowKeylessWebhook: true,
          outputMapping: 'out.clip',
          payload: { job: 'generic-1' },
        },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(genericRes.status).toBe(200);
      expect(capturedGenericAuthHeader).toBeNull();
      expect(genericRes.json.status).toBe('completed');
      expect(genericRes.json.videoUrl).toContain('/api/render-jobs/saved?jobId=');
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('D3. Wiring checks: CreateProjectModal passes pluginModel, AiEngineSettingsView syncs plugin.model, OpenAI reasoning & Grok supported', () => {
    const createModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'CreateProjectModal.tsx'),
      'utf8'
    );
    expect(createModalSrc).toContain('pluginModel: selectedPluginModel');

    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'AiEngineSettingsView.tsx'),
      'utf8'
    );
    expect(settingsSrc).toContain('model: nextModels.plugin');
    expect(settingsSrc).toContain('model: models.plugin');

    const studioPanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'VideoAiSceneStudioPanel.tsx'),
      'utf8'
    );
    expect(studioPanelSrc).toContain('isCommercialKeyRequiredHost');

    const engineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server', 'studioBackendEngine.mjs'),
      'utf8'
    );
    expect(engineSrc).toContain('max_completion_tokens: 6000');
    expect(engineSrc).toContain("cleanProv === 'grok'");
  });

  it('E1. /api/plugin/discover-models verifies Kling JWT HS256, RunwayML, fal.ai, Zhipu, and Claude keys', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    let capturedKlingAuth = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const hdrs = (init?.headers || {}) as Record<string, string>;
      if (url.includes('api.klingai.com/v1/videos/text2video')) {
        capturedKlingAuth = hdrs.Authorization || '';
        return new Response(JSON.stringify({ code: 0, data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.dev.runwayml.com/v1/organization')) {
        return new Response(JSON.stringify({ creditBalance: 420 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('api.fal.ai/v1/models')) {
        return new Response(
          JSON.stringify({ models: [{ endpoint_id: 'fal-ai/kling-video/v1.6/standard/image-to-video', metadata: { display_name: 'Kling 1.6 via fal' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.bigmodel.cn/api/paas/v4/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'cogvideox-flash' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const klingRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: 'klingAccessKey123:klingSecretKey987654321', endpoint: 'https://api.klingai.com/v1/videos/text2video' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(klingRes.status).toBe(200);
      expect(klingRes.json.success).toBe(true);
      expect(klingRes.json.discoveryMode).toBe('kling_jwt_verified');
      // Verify JWT HS256 format (Bearer header.payload.sig)
      expect(capturedKlingAuth).toMatch(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

      const runwayRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: 'key_runwayLiveToken1234567890abcdef', endpoint: 'https://api.dev.runwayml.com/v1/image_to_video' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(runwayRes.status).toBe(200);
      expect(runwayRes.json.success).toBe(true);
      expect(runwayRes.json.discoveryMode).toBe('runway_org_verified');

      const falRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: 'falKeyId:falKeySecret999999', endpoint: 'https://queue.fal.run' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(falRes.status).toBe(200);
      expect(falRes.json.success).toBe(true);
      expect(falRes.json.discoveryMode).toBe('fal_key_verified');

      const zhipuRes = await requestJson(
        port,
        'POST',
        '/api/plugin/discover-models',
        { apiKey: 'zhipuLiveApiKey1234567890', endpoint: 'https://open.bigmodel.cn/api/paas/v4/videos/generations' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(zhipuRes.status).toBe(200);
      expect(zhipuRes.json.success).toBe(true);
      expect(zhipuRes.json.discoveryMode).toBe('zhipu_verified');
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('E2. Prompt-Command Orchestrator combines LLM (GPT/Claude) + Video (Kling/Custom Plugin URL) + ElevenLabs Voice independently', () => {
    const mockConfig = {
      mode: 'gemini' as const,
      activeProvider: 'gemini' as const,
      gemini: { apiKey: 'AIzaSyGeminiKey1234567890', model: 'gemini-2.5-flash' },
      openai: { apiKey: 'sk-proj-OpenAiKey1234567890', model: 'gpt-4o' },
      claude: { apiKey: 'sk-ant-ClaudeKey1234567890', model: 'claude-3-7-sonnet-20250219' },
      deepseek: { apiKey: '', model: 'deepseek-chat' },
      grok: { apiKey: '', model: 'grok-2' },
      plugin: { apiToken: 'plg_token_12345', endpointUrl: 'https://hook.example.com/v1', name: 'custom-webhook' },
      videoAiEngine: { provider: 'kling-official' as const, apiKey: 'ak_kling_123:sk_kling_987654321', modelId: 'kling-v2-master', durationSec: 5 },
      elevenlabs: { apiKey: 'sk_1234567890abcdef1234567890abcdef12345678', voiceId: '21m00Tcm4TlvDq8ikWAM' },
    };

    const plan1 = parsePromptPipelineCommands(
      '@gpt:gpt-4o @kling:kling-v2-master @elevenlabs Làm video giới thiệu siêu xe điện tương lai',
      mockConfig,
      { provider: 'gemini', model: 'gemini-2.5-flash', pluginId: 'runway', pluginModel: 'gen4_turbo', pluginEndpoint: '', pluginToken: '' }
    );
    expect(plan1.hasDirectives).toBe(true);
    expect(plan1.cleanPrompt).toBe('Làm video giới thiệu siêu xe điện tương lai');
    expect(plan1.llm.provider).toBe('openai');
    expect(plan1.llm.model).toBe('gpt-4o');
    expect(plan1.llm.apiKey).toBe('sk-proj-OpenAiKey1234567890');
    expect(plan1.video.pluginId).toBe('kling');
    expect(plan1.video.modelId).toBe('kling-v2-master');
    expect(plan1.video.apiKey).toBe('ak_kling_123:sk_kling_987654321');
    expect(plan1.voice.preferredEngine).toBe('elevenlabs');
    expect(plan1.voice.hasElevenLabsKey).toBe(true);

    const plan2 = parsePromptPipelineCommands(
      '@claude @plugin:https://n8n.example.com/webhook/video-gen @voice:elevenlabs Bản tin công nghệ AI 2026',
      mockConfig,
      { provider: 'gemini', model: 'gemini-2.5-flash', pluginId: 'kling', pluginModel: 'kling-v1-6', pluginEndpoint: '', pluginToken: '' }
    );
    expect(plan2.llm.provider).toBe('claude');
    expect(plan2.video.pluginId).toBe('custom');
    expect(plan2.video.endpointUrl).toBe('https://n8n.example.com/webhook/video-gen');
    expect(plan2.video.hasCredential).toBe(true);
    expect(plan2.cleanPrompt).toBe('Bản tin công nghệ AI 2026');
  });
});
