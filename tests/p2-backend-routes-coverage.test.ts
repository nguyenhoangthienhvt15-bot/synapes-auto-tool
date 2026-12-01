import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dns from 'node:dns';
import {
  handleStudioApiRequest,
  issueServerAuthToken,
  _seedTestAuthAccount,
} from '../server/studioBackendEngine.mjs';
import { isSafeExternalUrlSyntax } from '../server/safeHttpClient.mjs';
import { CIRCUIT_BREAKERS } from '../server/incidentReporter.mjs';
import { dispatchByok3DReconstructionServer } from '../server/multiview3dOrchestrator.mjs';
import { STAMP_BASE64 } from '../src/data/stampBase64';
import { QR_CODE_BASE64 } from '../src/data/qrCodeBase64';
import { GL_TRANSITION_SHADERS_16 } from '../src/utils/glTransitionShaders16';

interface RouteJsonResponse {
  success?: boolean;
  status?: string;
  code?: string;
  error?: string;
  vendor?: string;
  mode?: string;
  styles?: Array<{ id: string }>;
  channels?: Record<string, unknown>;
  connected?: boolean;
  serverConfigured?: boolean;
  translatedLines?: string[];
  recommendedRate?: number;
  sha256Checksum?: string;
  signatureImage?: string;
  totals?: { all?: number };
  [key: string]: unknown;
}

async function requestJson(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: RouteJsonResponse; text: string }> {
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
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: RouteJsonResponse = {};
          try {
            json = text ? (JSON.parse(text) as RouteJsonResponse) : {};
          } catch {
            /* non-JSON response */
          }
          resolve({ status: res.statusCode || 500, headers: res.headers, json, text });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('P2 Modular Backend Routes & Architecture Coverage Suite', () => {
  const testUserCode = 'SNP_P2_ROUTE_TEST';
  const testUserEmail = 'p2-route-test@synapes.local';
  let server: http.Server;
  let port = 0;
  let validAuthToken = '';
  const regFile = path.resolve(process.cwd(), 'data', 'registrations.json');
  let prevRegRaw: string | null = null;

  beforeAll(async () => {
    if (fs.existsSync(regFile)) {
      prevRegRaw = fs.readFileSync(regFile, 'utf8');
    }
    _seedTestAuthAccount({
      code: testUserCode,
      clientName: 'P2 Route Tester',
      registeredGmail: testUserEmail,
      password: 'P2_Route_Pass!2026',
      planTier: 'enterprise',
    });
    validAuthToken = issueServerAuthToken(testUserCode);

    server = http.createServer(async (req, res) => {
      try {
        const handled = await handleStudioApiRequest(req, res);
        if (!handled) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Not Found' }));
        }
      } catch (err: unknown) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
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
    const profileFile = path.resolve(process.cwd(), 'data', 'user_profiles', `${testUserCode}.json`);
    if (fs.existsSync(profileFile)) {
      fs.unlinkSync(profileFile);
    }
    const stitchFile = path.resolve(process.cwd(), 'data', 'drive_archives', 'stitch_master_p2_route_test.json');
    if (fs.existsSync(stitchFile)) {
      fs.unlinkSync(stitchFile);
    }
    if (prevRegRaw !== null) {
      fs.writeFileSync(regFile, prevRegRaw, 'utf8');
    } else if (fs.existsSync(regFile)) {
      fs.unlinkSync(regFile);
    }
  });

  it('1. Analytics & System routes: watchdog, ip-time, unlock-status, github-repo validation, mcp worker SSRF guard', async () => {
    const watchdog = await requestJson(port, 'GET', '/api/system/health-watchdog');
    expect(watchdog.status).toBe(200);
    expect(watchdog.json.status).toBe('healthy');
    expect(watchdog.json.selfHealing).toBe('active');

    const ipTime = await requestJson(port, 'GET', '/api/system/ip-time');
    expect(ipTime.status).toBe(200);
    expect(typeof ipTime.json.timezone).toBe('string');

    const unlockStatus = await requestJson(port, 'GET', '/api/security/unlock-status');
    expect(unlockStatus.status).toBe(200);

    const badRepo = await requestJson(port, 'POST', '/api/github-repo/inspect', { repo: 'not a valid repo!!' });
    expect(badRepo.status).toBe(400);
    expect(badRepo.json.success).toBe(false);

    const unauthMcp = await requestJson(port, 'POST', '/api/mcp/verify-worker', {
      serverId: 'node-runtime',
      command: 'node',
    });
    expect(unauthMcp.status).toBe(401);

    const ssrfMcp = await requestJson(
      port,
      'POST',
      '/api/mcp/verify-worker',
      {
        serverId: 'test-mcp',
        endpointUrl: 'http://127.0.0.1:8188/prompt',
      },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(ssrfMcp.status).toBe(400);
    expect(ssrfMcp.json.reachable).toBe(false);

    const missingBinMcp = await requestJson(
      port,
      'POST',
      '/api/mcp/verify-worker',
      {
        serverId: 'node-runtime',
        command: 'node',
      },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(missingBinMcp.status).toBe(200);
    expect(missingBinMcp.json.reachable).toBe(true);
  });

  it('2. Analytics traffic POST & User Profile Backup / Signature endpoints enforce auth & work round-trip', async () => {
    const unauthTrafficPost = await requestJson(port, 'POST', '/api/analytics/platform-traffic', {
      platform: 'youtube',
      viewsDelta: 120,
    });
    expect(unauthTrafficPost.status).toBe(401);

    const unauthBackupGet = await requestJson(port, 'GET', `/api/user/profile-backup?code=${testUserCode}`);
    expect(unauthBackupGet.status).toBe(401);

    const backupPost = await requestJson(
      port,
      'POST',
      '/api/user/profile-backup',
      {
        userCode: testUserCode,
        profile: { projects: [], channels: [], driveEmail: testUserEmail, driveConnected: false },
      },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(backupPost.status).toBe(200);
    expect(backupPost.json.success).toBe(true);
    expect(typeof backupPost.json.sha256Checksum).toBe('string');

    const backupGet = await requestJson(
      port,
      'GET',
      `/api/user/profile-backup?code=${testUserCode}`,
      undefined,
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(backupGet.status).toBe(200);
    expect(backupGet.json.success).toBe(true);

    const regSigUnauth = await requestJson(
      port,
      'GET',
      `/api/registration-signature?email=${encodeURIComponent(testUserEmail)}`
    );
    expect(regSigUnauth.status).toBe(401);

    const saveReg = await requestJson(port, 'POST', '/api/save-registration', {
      skipFormRelay: true,
      action: 'register_test_noop',
      email: testUserEmail,
      fullName: 'P2 Route Tester',
    });
    expect(saveReg.status).toBe(200);
    expect(saveReg.json.success).toBe(true);

    const gvizEmpty = await requestJson(port, 'GET', '/api/sheet-gviz?sheetId=');
    expect(gvizEmpty.status).toBe(200);
    expect(gvizEmpty.json.ok).toBe(false);
  });

  it('3. Media Research, SSRF Proxies & Video Deconstruct / Clone / Stitch routes behave deterministically', async () => {
    const emptyTopic = await requestJson(port, 'GET', '/api/topic-research?q=');
    expect(emptyTopic.status).toBe(400);

    const emptyBroll = await requestJson(port, 'GET', '/api/video-broll-search?q=');
    expect(emptyBroll.status).toBe(400);

    const ssrfImg = await requestJson(port, 'GET', '/api/image-proxy?url=http://127.0.0.1/secret.png');
    expect(ssrfImg.status).toBe(403);
    expect(ssrfImg.json.code).toBe('SSRF_BLOCKED');

    expect(isSafeExternalUrlSyntax('http://169.254.169.254/latest/meta-data/')).toBe(false);

    const unauthDeconstruct = await requestJson(port, 'POST', '/api/video-deconstruct', {
      manualTranscript: 'unauth',
    });
    expect(unauthDeconstruct.status).toBe(401);

    const deconstructRes = await requestJson(
      port,
      'POST',
      '/api/video-deconstruct',
      {
        manualTranscript: 'Đây là kịch bản kiểm thử hệ thống biên tập P2 trên SYNAPES Studio.',
      },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(deconstructRes.status).toBe(200);
    expect(deconstructRes.json).toBeTruthy();

    const unauthClone = await requestJson(port, 'POST', '/api/video-clone-synthesize', {});
    expect(unauthClone.status).toBe(401);

    const badClone = await requestJson(
      port,
      'POST',
      '/api/video-clone-synthesize',
      {},
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(badClone.status).toBe(400);

    const unauthStitch = await requestJson(port, 'POST', '/api/video-stitch', { projectId: 'p2_route_test' });
    expect(unauthStitch.status).toBe(401);

    const stitchOk = await requestJson(
      port,
      'POST',
      '/api/video-stitch',
      { projectId: 'p2_route_test', clips: [{ id: 'c1' }], totalDurationSec: 12 },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(stitchOk.status).toBe(200);
    expect(stitchOk.json.success).toBe(true);
  });

  it('4. Voice Studio, OAuth / Channels / Drive, 3D Assets, Render Jobs & Plugin discovery routes respond accurately', async () => {
    const voiceHealth = await requestJson(port, 'GET', '/api/voicestudio/health');
    expect(voiceHealth.status).toBe(200);
    expect(voiceHealth.json.status).toBe('ok');

    const dubVi = await requestJson(port, 'POST', '/api/voicestudio/translate-dub', {
      targetLang: 'vi',
      lines: ['Xin chào SYNAPES'],
    });
    expect(dubVi.status).toBe(200);
    expect(dubVi.json.translatedLines).toEqual(['Xin chào SYNAPES']);

    const designAnalyze = await requestJson(port, 'POST', '/api/voicestudio/design-analyze', {
      prompt: 'Giọng nam phát thanh viên miền Nam truyền cảm',
      gender: 'Nam',
      age: '26-45',
    });
    expect(designAnalyze.status).toBe(200);
    expect(typeof designAnalyze.json.pitch).toBe('number');

    const oauthConfig = await requestJson(port, 'GET', '/api/oauth/google/config-status');
    expect(oauthConfig.status).toBe(200);
    expect(oauthConfig.json.success).toBe(true);

    const unauthOauthStart = await requestJson(port, 'POST', '/api/oauth/google/start', { platform: 'youtube' });
    expect(unauthOauthStart.status).toBe(401);

    const channelsStatus = await requestJson(
      port,
      'GET',
      '/api/channels/status',
      undefined,
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(channelsStatus.status).toBe(200);
    expect(channelsStatus.json.success).toBe(true);

    const driveStatus = await requestJson(
      port,
      'GET',
      '/api/drive/status',
      undefined,
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(driveStatus.status).toBe(200);
    expect(driveStatus.json.success).toBe(true);

    const styles3d = await requestJson(port, 'GET', '/api/assets-3d/styles?planTier=enterprise');
    expect(styles3d.status).toBe(200);
    expect(Array.isArray(styles3d.json.styles)).toBe(true);

    const missingRenderJob = await requestJson(
      port,
      'GET',
      '/api/render-jobs/status?jobId=nonexistent_p2',
      undefined,
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(missingRenderJob.status).toBe(404);

    const missingAssetJob = await requestJson(
      port,
      'GET',
      '/api/assets-3d/status?jobId=nonexistent_p2',
      undefined,
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(missingAssetJob.status).toBe(404);

    const ssrfWorkerHealth = await requestJson(
      port,
      'POST',
      '/api/assets-3d/worker-health',
      { workerUrl: 'https://127.0.0.1:8443' },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(ssrfWorkerHealth.status).toBe(403);
    expect(ssrfWorkerHealth.json.code).toBe('SSRF_BLOCKED_WORKER_URL');

    const unauthPluginKey = await requestJson(port, 'POST', '/api/plugin/discover-models', { apiKey: '123' });
    expect(unauthPluginKey.status).toBe(401);

    const emptyPluginKey = await requestJson(
      port,
      'POST',
      '/api/plugin/discover-models',
      { apiKey: '123' },
      { Authorization: `Bearer ${validAuthToken}` }
    );
    expect(emptyPluginKey.status).toBe(400);
    expect(emptyPluginKey.json.code).toBe('EMPTY_KEY');
  });

  it('5. P2 structural invariants: lightweight public assets, 16 shaders, modular routes, /healthz Docker/Railway, zero silent E2E guards', () => {
    expect(STAMP_BASE64).toBe('/con_dau_do_tron_ks_nguyen_hoang_thien.png');
    expect(QR_CODE_BASE64).toBe('/qr_code_thanh_toan_timo.jpg');
    expect(STAMP_BASE64.length).toBeLessThan(200);
    expect(QR_CODE_BASE64.length).toBeLessThan(200);

    expect(GL_TRANSITION_SHADERS_16).toHaveLength(16);

    const rootDir = process.cwd();
    const expectedRouteFiles = [
      'analyticsSystemRoutes.mjs',
      'assets3dPluginRoutes.mjs',
      'mediaCatalogs.mjs',
      'socialDriveRoutes.mjs',
      'voiceStudioRoutes.mjs',
    ];
    for (const fname of expectedRouteFiles) {
      expect(fs.existsSync(path.join(rootDir, 'server', 'routes', fname))).toBe(true);
    }

    const railwayRaw = fs.readFileSync(path.join(rootDir, 'railway.json'), 'utf8');
    expect(railwayRaw).toContain('"/healthz"');

    const dockerRaw = fs.readFileSync(path.join(rootDir, 'Dockerfile.backend'), 'utf8');
    expect(dockerRaw).toContain('AS builder');
    expect(dockerRaw).toContain('AS runner');
    expect(dockerRaw).toContain('/healthz');

    for (const spec of ['anti-fake-activity.spec.ts', 'schedule-and-projects.spec.ts', 'video-creation.spec.ts']) {
      const content = fs.readFileSync(path.join(rootDir, 'tests', 'e2e', spec), 'utf8');
      expect(content).not.toMatch(/if\s*\(\s*await\s+[^)]*\.isVisible\(\s*\)\s*\)/);
    }
  });

  it('6. P2 continuation: circuit breakers gate Runway/Kling routes, Tripo3D uploads PNG for file_token, and refactors hold', async () => {
    const rootDir = process.cwd();
    const backendSrc = fs.readFileSync(path.join(rootDir, 'server', 'studioBackendEngine.mjs'), 'utf8');
    const handlerStart = backendSrc.indexOf('export async function handleStudioApiRequest(');
    expect(handlerStart).toBeGreaterThan(-1);
    const handlerBody = backendSrc.slice(handlerStart);
    expect(handlerBody).not.toMatch(/\r?\n {2}(?:async )?function [a-zA-Z0-9_]+\(/);
    expect(backendSrc).not.toContain('gemini-3.6-flash');
    expect(backendSrc).not.toContain('gemini-3.8-flash');

    const authModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'AuthModal.tsx'), 'utf8');
    expect(authModalSrc).toMatch(/React\.lazy\(\(\)\s*=>[\s\S]*import\(['"]\.\/RegisterModal['"]\)/);
    expect(authModalSrc).toContain('<Suspense');

    try {
      for (let i = 0; i < 6; i++) {
        CIRCUIT_BREAKERS.runway.recordFailure();
        CIRCUIT_BREAKERS.kling.recordFailure();
      }
      expect(CIRCUIT_BREAKERS.runway.isOpen()).toBe(true);
      expect(CIRCUIT_BREAKERS.kling.isOpen()).toBe(true);

      const runwayBlocked = await requestJson(
        port,
        'POST',
        '/api/render-jobs/submit',
        { provider: 'runway', apiKey: 'rk_test_12345678', prompt: 'test runway circuit breaker' },
        { Authorization: `Bearer ${validAuthToken}` }
      );
      expect(runwayBlocked.status).toBe(503);
      expect(runwayBlocked.json.code).toBe('CIRCUIT_BREAKER_OPEN');

      const klingBlocked = await requestJson(
        port,
        'POST',
        '/api/render-jobs/submit',
        { provider: 'kling-official', apiKey: 'ak_test:sk_test_123456', prompt: 'test kling circuit breaker' },
        { Authorization: `Bearer ${validAuthToken}` }
      );
      expect(klingBlocked.status).toBe(503);
      expect(klingBlocked.json.code).toBe('CIRCUIT_BREAKER_OPEN');
    } finally {
      CIRCUIT_BREAKERS.runway.recordSuccess();
      CIRCUIT_BREAKERS.kling.recordSuccess();
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p2-tripo3d-'));
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);
    const capturedCalls: Array<{ url: string; method: string; body: unknown }> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = String(init?.method || 'GET').toUpperCase();
      capturedCalls.push({ url, method, body: init?.body });
      if (url.endsWith('/v2/openapi/upload')) {
        return new Response(JSON.stringify({ code: 0, data: { image_token: 'tripo_img_tok_front' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/v2/openapi/task')) {
        return new Response(JSON.stringify({ code: 0, data: { task_id: 'tripo_task_p2_ok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
    });

    try {
      const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';
      const assetsMap = new Map();
      const tripoResult = await dispatchByok3DReconstructionServer({
        body: {
          characterId: 'char_p2_tripo',
          characterName: 'P2 Tripo Character',
          byok3d: { provider: 'tripo3d-api', apiKey: 'tsk_test_123456789' },
        },
        validation: {
          styleMeta: { id: '3d-stylized-pixar', targetPolyCount: 30000 },
          parsedImages: [
            {
              slot: 'front',
              mimeType: 'image/png',
              base64: tinyPngBase64,
              dataUrl: `data:image/png;base64,${tinyPngBase64}`,
            },
          ],
          sourceImageHashes: [{ slot: 'front', sha256: 'abc123' }],
          geometryConfidencePct: 92,
          recommendedEngine: 'tripo3d-api',
          qcReport: { warnings: [] },
        },
        visionCheck: { ok: true },
        isSafeExternalUrl: isSafeExternalUrlSyntax,
        resolveAndValidateSafeUrl: async (rawUrl: string) => ({ ok: isSafeExternalUrlSyntax(rawUrl) }),
        assetsMap,
        dataDir: tempDir,
        ownerUserCode: 'SNP_P2_ROUTE_TEST',
      });

      expect(tripoResult.httpStatus).toBe(202);
      expect(tripoResult.payload.success).toBe(true);
      expect(tripoResult.payload.manifest?.remoteTaskId).toBe('tripo_task_p2_ok');
      expect(capturedCalls).toHaveLength(2);
      expect(capturedCalls[0].url).toBe('https://api.tripo3d.ai/v2/openapi/upload');
      expect(capturedCalls[1].url).toBe('https://api.tripo3d.ai/v2/openapi/task');
      const taskBody = JSON.parse(String(capturedCalls[1].body || '{}'));
      expect(taskBody.type).toBe('image_to_model');
      expect(taskBody.file).toEqual({ type: 'png', file_token: 'tripo_img_tok_front' });
    } finally {
      fetchSpy.mockRestore();
      lookupSpy.mockRestore();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
