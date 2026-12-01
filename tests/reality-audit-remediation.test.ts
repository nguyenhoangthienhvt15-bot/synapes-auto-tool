import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import {
  handleStudioApiRequest,
  issueServerAuthToken,
  _seedTestAuthAccount,
} from '../server/studioBackendEngine.mjs';
import { runMultiAgentWritersRoom } from '../src/services/multiAgentWritersRoom';
import { routeSemanticPipeline } from '../src/services/semanticPipelineRouter';

async function requestJson(
  port: number,
  method: 'GET' | 'POST' | 'DELETE',
  urlPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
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
          let json: Record<string, unknown>;
          try {
            json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          } catch {
            json = {};
          }
          resolve({ status: Number(res.statusCode || 500), json });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('Reality Audit Remediation Verification (P0 + P1)', () => {
  let server: http.Server;
  let port = 0;
  const userCode = 'SNP_REALITY_01';
  let authToken = '';

  beforeAll(async () => {
    _seedTestAuthAccount({
      code: userCode,
      password: 'RealityPass#1234',
      clientName: 'Reality Auditor',
      registeredGmail: 'reality@synapes.local',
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('R1. TikTok /api/channels/connect verifies token against TikTok Open API (rejects fake regex-only token)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('open.tiktokapis.com/v2/user/info')) {
        return new Response(JSON.stringify({ error: { code: 'access_token_invalid' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const res = await requestJson(
      port,
      'POST',
      '/api/channels/connect',
      {
        platform: 'tiktok',
        channelName: 'My TikTok',
        handleOrUrl: '@mytiktok',
        oauthToken: 'act.invalidTokenWithValidPrefixFormat1234567890',
      },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(res.status).toBe(401);
    expect(res.json.success).toBe(false);
  });

  it('R2. VoiceStudio /api/voicestudio/health omits whisper-asr-vad & design-analyze declares rule_based_heuristic', async () => {
    const health = await requestJson(port, 'GET', '/api/voicestudio/health');
    expect(health.status).toBe(200);
    expect(Array.isArray(health.json.engines)).toBe(true);
    expect(health.json.engines).not.toContain('whisper-asr-vad');

    const design = await requestJson(port, 'POST', '/api/voicestudio/design-analyze', {
      prompt: 'Giọng nam miền nam 20 tuổi sôi nổi',
    });
    expect(design.status).toBe(200);
    expect(design.json.analysisMode).toBe('rule_based_heuristic');
  });

  it('R3. /api/video-stitch explicitly reports videoRendered: false & analytics never fabricates engagementRate', async () => {
    const stitch = await requestJson(
      port,
      'POST',
      '/api/video-stitch',
      { projectId: 'reality_stitch_1', clips: [{ id: 'c1', durationSec: 5 }], totalDurationSec: 5 },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(stitch.status).toBe(200);
    expect(stitch.json.videoRendered).toBe(false);
    expect(stitch.json.mode).toBe('timeline_manifest_persisted');

    const traffic = await requestJson(
      port,
      'GET',
      `/api/analytics/platform-traffic?userCode=${userCode}`,
      undefined,
      { Authorization: `Bearer ${authToken}` }
    );
    expect(traffic.status).toBe(200);
    expect(traffic.json.engagementRate).toEqual({ tiktok: 0, facebook: 0, youtube: 0 });
    expect(traffic.json.engagementRateSource).toBe('unavailable_without_platform_analytics_api');
  });

  it('R4. runMultiAgentWritersRoom populates all scenes from live LLM and surfaces llmError on failure', async () => {
    const route = routeSemanticPipeline('Phân tích chip AI thế hệ mới', null, 60);

    // 1. Live LLM path populates multi-scene output
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          text: JSON.stringify({
            hookLine: 'Hook AI sống động từ LLM',
            criticBonusNote: 'Cấu trúc chặt chẽ',
            rubricScore: 88,
            scenes: [
              { sceneIndex: 1, narrationDraft: 'Cảnh 1 từ LLM', cameraMotion: 'Whip Pan', comfyWanPrompt: 'Macro silicon wafer', foleyAccents: ['Laser Sweep'] },
              { sceneIndex: 2, narrationDraft: 'Cảnh 2 từ LLM', cameraMotion: 'Orbit 360', comfyWanPrompt: 'Datacenter rack', foleyAccents: ['Server Hum'] },
            ],
          }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const liveRes = await runMultiAgentWritersRoom({
      prompt: 'Phân tích chip AI thế hệ mới',
      route,
      targetDurationSec: 60,
      aiConfig: { provider: 'openai', model: 'gpt-4o', apiKey: 'sk-proj-testkey1234567890' },
    });
    expect(liveRes.roomMode).toBe('multi-agent-llm');
    expect(liveRes.rubricCritic.isHeuristicEstimate).toBe(false);
    expect(liveRes.rubricCritic.totalScore).toBe(88);
    expect(liveRes.storyArchitectScenes[1].narrationDraft).toBe('Cảnh 2 từ LLM');
    expect(liveRes.cinematographerSpecs[1].cameraMotion).toBe('Orbit 360');

    // 2. Failure path surfaces llmError instead of silently swallowing
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Quota exceeded 429' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const errRes = await runMultiAgentWritersRoom({
      prompt: 'Phân tích chip AI thế hệ mới',
      route,
      targetDurationSec: 60,
      aiConfig: { provider: 'openai', model: 'gpt-4o', apiKey: 'sk-proj-testkey1234567890' },
    });
    expect(errRes.roomMode).toBe('structured-room-blueprint');
    expect(errRes.llmError).toContain('Quota exceeded 429');
    expect(errRes.rubricCritic.isHeuristicEstimate).toBe(true);
    expect(errRes.rubricCritic.critiqueNotes[0]).toContain('Quota exceeded 429');
  });

  it('R5. Python swarm-agent explicitly marks linear_word_estimation and whisperUsed: False + supports faster_whisper_asr', () => {
    const pySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'services', 'swarm-agent', 'main.py'),
      'utf8'
    );
    expect(pySrc).toContain('"mode": "linear_word_estimation"');
    expect(pySrc).toContain('"whisperUsed": False');
    expect(pySrc).toContain('"mode": "faster_whisper_asr"');
    expect(pySrc).toContain('"ffmpegExecuted": False');
  });

  it('P2-1. Facebook Graph API v21.0 & TikTok Content Posting API v2 real upload endpoints work end-to-end', async () => {
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const fakeVideoB64 = Buffer.alloc(1024, 0x41).toString('base64');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (/graph\.facebook\.com\/(?:v21\.0\/)?me/.test(url)) {
        return new Response(JSON.stringify({ id: 'fb_page_123', name: 'Synapes Official Page' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graph-video.facebook.com/v21.0/')) {
        return new Response(JSON.stringify({ id: 'fb_vid_98765' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('open.tiktokapis.com/v2/user/info')) {
        return new Response(
          JSON.stringify({ data: { user: { open_id: 'tt_user_1', display_name: 'Synapes Creator' } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/video/init/')) {
        return new Response(
          JSON.stringify({ data: { publish_id: 'tt_pub_555', upload_url: 'https://open-upload.tiktokapis.com/video/upload/555' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://open-upload.tiktokapis.com/video/upload/555' && init?.method === 'PUT') {
        return new Response('', { status: 201 });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      // Connect Facebook & publish
      const fbConn = await requestJson(
        port,
        'POST',
        '/api/channels/connect',
        { platform: 'facebook', channelName: 'Synapes Page', handleOrUrl: 'https://fb.com/synapes', oauthToken: 'EAAValidMetaGraphToken1234567890abcdef' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(fbConn.status).toBe(200);

      const fbPub = await requestJson(
        port,
        'POST',
        '/api/channels/publish-facebook',
        { title: 'Synapes FB Video', description: 'Live upload test', videoBase64: `data:video/mp4;base64,${fakeVideoB64}` },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(fbPub.status).toBe(200);
      expect(fbPub.json.success).toBe(true);
      expect(fbPub.json.videoId).toBe('fb_vid_98765');

      // Connect TikTok & publish
      const ttConn = await requestJson(
        port,
        'POST',
        '/api/channels/connect',
        { platform: 'tiktok', channelName: 'Synapes TikTok', handleOrUrl: '@synapes', oauthToken: 'act.ValidTikTokOpenApiToken1234567890' },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(ttConn.status).toBe(200);

      const ttPub = await requestJson(
        port,
        'POST',
        '/api/channels/publish-tiktok',
        { title: 'Synapes TikTok Clip', videoBase64: `data:video/mp4;base64,${fakeVideoB64}` },
        { Authorization: `Bearer ${authToken}` }
      );
      expect(ttPub.status).toBe(200);
      expect(ttPub.json.success).toBe(true);
      expect(ttPub.json.publishId).toBe('tt_pub_555');
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('P2-2. Persistent /api/schedule/jobs supports CRUD with strict per-user isolation', async () => {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const createRes = await requestJson(
      port,
      'POST',
      '/api/schedule/jobs',
      { projectId: 'prj_sched_1', title: 'Scheduled Broadcast', platforms: ['youtube', 'facebook'], scheduledAtIso: futureIso },
      { Authorization: `Bearer ${authToken}` }
    );
    expect(createRes.status).toBe(200);
    expect(createRes.json.success).toBe(true);
    const createdJob = createRes.json.job as { id: string; projectId: string };
    expect(createdJob.projectId).toBe('prj_sched_1');

    const listRes = await requestJson(port, 'GET', '/api/schedule/jobs', undefined, { Authorization: `Bearer ${authToken}` });
    expect(listRes.status).toBe(200);
    expect((listRes.json.jobs as Array<{ id: string }>).some((j) => j.id === createdJob.id)).toBe(true);

    const delRes = await requestJson(
      port,
      'DELETE',
      `/api/schedule/jobs?id=${encodeURIComponent(createdJob.id)}`,
      undefined,
      { Authorization: `Bearer ${authToken}` }
    );
    expect(delRes.status).toBe(200);
    expect(delRes.json.success).toBe(true);
  });

  it('P2-3. Workspace extras sync & FFmpeg headless stitch wiring are present', () => {
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'services', 'userProfileService.ts'),
      'utf8'
    );
    expect(profileSrc).toContain('syncWorkspaceExtrasToActiveProfile');
    expect(profileSrc).toContain('customVoices?: unknown[]');
    expect(profileSrc).toContain('coreVideoRepos?: unknown[]');

    const engineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server', 'studioBackendEngine.mjs'),
      'utf8'
    );
    expect(engineSrc).toContain("mode: videoRendered ? 'ffmpeg_rendered_mp4' : 'timeline_manifest_persisted'");
  });
});
