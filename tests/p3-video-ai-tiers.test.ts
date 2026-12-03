import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  VIDEO_AI_PROVIDER_CATALOG,
  buildKlingJwtToken,
  normalizeMediaInputForProvider,
  renderPluginInputTemplate,
  extractByDotPath,
  resolveNormalizedVideoProvider,
  submitVideoAiJobServer,
  pollVideoAiJobServer,
  persistRenderedVideoServer,
  sanitizePublicRenderJobRecord,
} from '../server/videoAiOrchestrator.mjs';
import {
  handleStudioApiRequest,
  issueServerAuthToken,
  _seedTestAuthAccount,
} from '../server/studioBackendEngine.mjs';
import { isSafeExternalUrlSyntax } from '../server/safeHttpClient.mjs';
import {
  buildHybridMotionPrompt,
  buildHybridPromptPackText,
} from '../src/services/videoAiService';
import type { Project, StoryboardScene } from '../src/types';

interface MockFetchResponse {
  ok: boolean;
  status: number;
  headers?: { get: (name: string) => string | null };
  json: () => Promise<Record<string, unknown>>;
  text: () => Promise<string>;
}

function makeJsonResponse(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
): MockFetchResponse {
  const txt = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (n: string) => headers[n.toLowerCase()] ?? headers[n] ?? null,
    },
    json: async () => body,
    text: async () => txt,
  };
}

async function requestHttpJson(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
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
          let json: Record<string, unknown> = {};
          try {
            json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          } catch {
            /* ignore non-json */
          }
          resolve({ status: res.statusCode || 500, json, text });
        });
      }
    );
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

describe('P3 — 3-Tier Real Video AI Architecture & Regression Guard Suite', () => {
  const userACode = 'SNP_P3_VIDEO_A';
  const userBCode = 'SNP_P3_VIDEO_B';
  const regFile = path.resolve(process.cwd(), 'data', 'registrations.json');
  let prevRegRaw: string | null = null;
  let server: http.Server;
  let port = 0;
  let tokenA = '';
  let tokenB = '';

  const allowSafeUrl = async (rawUrl: string) => {
    const ok = isSafeExternalUrlSyntax(rawUrl, { allowAnyPort: true });
    return ok ? { ok: true, addresses: ['93.184.216.34'] } : { ok: false, reason: 'blocked_host_or_ip' };
  };

  beforeAll(async () => {
    if (fs.existsSync(regFile)) {
      prevRegRaw = fs.readFileSync(regFile, 'utf8');
    }
    _seedTestAuthAccount({
      code: userACode,
      clientName: 'P3 Video User A',
      registeredGmail: 'p3-a@synapes.local',
      password: 'P3_UserA_Pass!2026',
      planTier: 'enterprise',
    });
    _seedTestAuthAccount({
      code: userBCode,
      clientName: 'P3 Video User B',
      registeredGmail: 'p3-b@synapes.local',
      password: 'P3_UserB_Pass!2026',
      planTier: 'personal',
    });
    tokenA = issueServerAuthToken(userACode);
    tokenB = issueServerAuthToken(userBCode);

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
    for (const c of [userACode, userBCode]) {
      const f = path.resolve(process.cwd(), 'data', 'user_profiles', `${c}.json`);
      if (fs.existsSync(f)) fs.unlinkSync(f);
      const vidDir = path.resolve(process.cwd(), 'data', 'rendered_videos', c);
      if (fs.existsSync(vidDir)) fs.rmSync(vidDir, { recursive: true, force: true });
    }
    if (prevRegRaw !== null) {
      fs.writeFileSync(regFile, prevRegRaw, 'utf8');
    } else if (fs.existsSync(regFile)) {
      fs.unlinkSync(regFile);
    }
  });

  it('1. Catalog exposes Tier 1 Free & Tier 3 BYOK providers and validates media inputs', () => {
    const ids = VIDEO_AI_PROVIDER_CATALOG.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'zhipu-cogvideox',
        'wavespeed',
        'siliconflow',
        'comfyui-kaggle-gpu',
        'fal-ai',
        'google-veo',
        'runway',
        'kling-official',
      ])
    );

    const zhipuMeta = VIDEO_AI_PROVIDER_CATALOG.find((p) => p.id === 'zhipu-cogvideox');
    expect(zhipuMeta?.tier).toBe(1);
    expect(zhipuMeta?.requiresCard).toBe(false);

    expect(normalizeMediaInputForProvider('https://cdn.example.com/frame.png')?.kind).toBe('url');
    expect(normalizeMediaInputForProvider('data:image/png;base64,iVBORw0KGgo=')?.kind).toBe('data');
    expect(normalizeMediaInputForProvider('/api/image-proxy?url=abc')).toBeNull();
  });

  it('2. Builds valid HS256 JWT tokens from Kling AccessKey:SecretKey pairs', () => {
    const token = buildKlingJwtToken('ak_synapes_123:sk_secret_xyz', 1700000000);
    const parts = token.split('.');
    expect(parts.length).toBe(3);

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg: string; typ: string };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss: string;
      exp: number;
      nbf: number;
    };
    expect(header.alg).toBe('HS256');
    expect(payload.iss).toBe('ak_synapes_123');
    expect(payload.exp).toBe(1700001800);
    expect(payload.nbf).toBe(1699999995);

    const expectedSig = crypto
      .createHmac('sha256', 'sk_secret_xyz')
      .update(`${parts[0]}.${parts[1]}`)
      .digest('base64url');
    expect(parts[2]).toBe(expectedSig);
  });

  it('3. Dispatches & polls Zhipu CogVideoX-Flash (including HTTP 429 retry metadata), WaveSpeedAI, and SiliconFlow', async () => {
    // 3A. Zhipu 429 rate-limit handling
    const zhipu429Fetch = vi.fn(async () => makeJsonResponse(429, { error: { message: 'Too many requests' } }, { 'retry-after': '15' }));
    const rlOutcome = await submitVideoAiJobServer({
      provider: 'zhipu-cogvideox',
      prompt: 'Little yellow duckling brushing teeth with mint bubbles',
      apiKey: 'zhipu_key_1234567890',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: zhipu429Fetch,
    });
    expect(rlOutcome.ok).toBe(true);
    expect(rlOutcome.httpStatus).toBe(202);
    expect(rlOutcome.jobRecord?.status).toBe('rate_limited');
    expect(rlOutcome.jobRecord?.retryAfterSec).toBe(15);

    // 3B. Zhipu normal submit + poll SUCCESS
    const zhipuFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { id: 'zhipu_task_99' }))
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          task_status: 'SUCCESS',
          video_result: [{ url: 'https://cdn.bigmodel.cn/zhipu_duck.mp4' }],
        })
      );
    const zSubmit = await submitVideoAiJobServer({
      provider: 'zhipu-cogvideox',
      prompt: 'Duckling brushing teeth 3D animation',
      imageUrl: 'https://cdn.example.com/duck_scene1.jpg',
      apiKey: 'zhipu_key_1234567890',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: zhipuFetch,
    });
    expect(zSubmit.ok).toBe(true);
    expect(zSubmit.jobRecord?.status).toBe('processing');
    await pollVideoAiJobServer({
      record: zSubmit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: zhipuFetch,
    });
    expect(zSubmit.jobRecord?.status).toBe('completed');
    expect(zSubmit.jobRecord?.videoUrl).toBe('https://cdn.bigmodel.cn/zhipu_duck.mp4');

    // 3C. WaveSpeedAI submit + poll
    const waveFetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          data: {
            id: 'ws_pred_1',
            urls: { get: 'https://api.wavespeed.ai/api/v3/predictions/ws_pred_1/result' },
          },
        })
      )
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          data: { status: 'completed', outputs: ['https://cdn.wavespeed.ai/ws_duck.mp4'] },
        })
      );
    const wSubmit = await submitVideoAiJobServer({
      provider: 'wavespeed',
      modelId: 'wavespeed-ai/wan-2.2/i2v-480p',
      prompt: 'Happy duckling smiling with clean teeth',
      imageUrl: 'https://cdn.example.com/duck_scene2.jpg',
      apiKey: 'ws_live_1234567890',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: waveFetch,
    });
    expect(wSubmit.ok).toBe(true);
    await pollVideoAiJobServer({
      record: wSubmit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: waveFetch,
    });
    expect(wSubmit.jobRecord?.status).toBe('completed');
    expect(wSubmit.jobRecord?.videoUrl).toBe('https://cdn.wavespeed.ai/ws_duck.mp4');

    // 3D. SiliconFlow submit + poll
    const sfFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { requestId: 'sf_req_77' }))
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          status: 'Succeed',
          results: { videos: [{ url: 'https://cdn.siliconflow.com/sf_duck.mp4' }] },
        })
      );
    const sfSubmit = await submitVideoAiJobServer({
      provider: 'siliconflow',
      prompt: 'Animated tooth germs fleeing foam',
      apiKey: 'sk-siliconflow-12345678',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: sfFetch,
    });
    expect(sfSubmit.ok).toBe(true);
    await pollVideoAiJobServer({
      record: sfSubmit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: sfFetch,
    });
    expect(sfSubmit.jobRecord?.status).toBe('completed');
    expect(sfSubmit.jobRecord?.videoUrl).toBe('https://cdn.siliconflow.com/sf_duck.mp4');
  });

  it('4. Dispatches & polls Tier 3 BYOK providers (fal.ai, Google Veo without leaking Key, RunwayML, Kling Official) + SSRF & Fail-Fast', async () => {
    // 4A. SSRF guard blocks loopback workerUrl & metadata endpointUrl
    const ssrfWorker = await submitVideoAiJobServer({
      provider: 'comfyui-kaggle-gpu',
      prompt: 'Test SSRF',
      workerUrl: 'http://127.0.0.1:8188',
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: vi.fn(),
    });
    expect(ssrfWorker.ok).toBe(false);
    expect(ssrfWorker.httpStatus).toBe(403);
    expect(ssrfWorker.code).toBe('SSRF_BLOCKED_WORKER_URL');

    const missingKey = await submitVideoAiJobServer({
      provider: 'fal-ai',
      prompt: 'Missing key check',
      apiKey: '',
      requireKey: true,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: vi.fn(),
    });
    expect(missingKey.ok).toBe(false);
    expect(missingKey.httpStatus).toBe(400);

    // 4B. Google Veo never exposes API key in public record or videoUrl
    const veoFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { name: 'models/veo-2.0-generate-001/operations/op123' }))
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          done: true,
          response: {
            generateVideoResponse: {
              generatedSamples: [
                { video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/vid123:download?alt=media' } },
              ],
            },
          },
        })
      );
    const veoSubmit = await submitVideoAiJobServer({
      provider: 'google-veo',
      prompt: 'Pixar 3D duckling dancing',
      imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      apiKey: 'AIzaSyTestSecretKey12345',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: veoFetch,
    });
    expect(veoSubmit.ok).toBe(true);
    await pollVideoAiJobServer({
      record: veoSubmit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: veoFetch,
    });
    expect(veoSubmit.jobRecord?.status).toBe('completed');
    expect(veoSubmit.jobRecord?.videoUrl).toBe(`/api/render-jobs/media?jobId=${encodeURIComponent(veoSubmit.jobRecord!.jobId)}`);
    const pubVeo = sanitizePublicRenderJobRecord(veoSubmit.jobRecord);
    const serializedPub = JSON.stringify(pubVeo);
    expect(serializedPub).not.toContain('AIzaSyTestSecretKey12345');
    expect(serializedPub).not.toContain('_internalAuth');
    expect(serializedPub).not.toContain('_internalVideoUri');

    // 4C. fal.ai submit -> status COMPLETED -> result URL
    const falFetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          request_id: 'fal_req_1',
          status_url: 'https://queue.fal.run/fal-ai/kling-video/requests/fal_req_1/status',
          response_url: 'https://queue.fal.run/fal-ai/kling-video/requests/fal_req_1',
        })
      )
      .mockResolvedValueOnce(makeJsonResponse(200, { status: 'COMPLETED' }))
      .mockResolvedValueOnce(makeJsonResponse(200, { video: { url: 'https://fal.media/files/duck_fal.mp4' } }));
    const falSubmit = await submitVideoAiJobServer({
      provider: 'fal-ai',
      prompt: 'Duckling foam bubbles',
      apiKey: 'fal_id:fal_secret_12345',
      requireKey: true,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: falFetch,
    });
    expect(falSubmit.ok).toBe(true);
    await pollVideoAiJobServer({
      record: falSubmit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: falFetch,
    });
    expect(falSubmit.jobRecord?.videoUrl).toBe('https://fal.media/files/duck_fal.mp4');

    // 4D. RunwayML & Kling Official
    const runwayFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { id: 'rw_task_1' }))
      .mockResolvedValueOnce(makeJsonResponse(200, { status: 'SUCCEEDED', output: ['https://cdn.runwayml.com/rw.mp4'] }));
    const rwSubmit = await submitVideoAiJobServer({
      provider: 'runway',
      prompt: 'Runway duckling',
      apiKey: 'key_runway_1234567890',
      requireKey: true,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: runwayFetch,
    });
    await pollVideoAiJobServer({ record: rwSubmit.jobRecord!, resolveAndValidateSafeUrl: allowSafeUrl, safeOutboundFetch: runwayFetch });
    expect(rwSubmit.jobRecord?.videoUrl).toBe('https://cdn.runwayml.com/rw.mp4');

    const klingFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { data: { task_id: 'kl_task_1' } }))
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          data: { task_status: 'succeed', task_result: { videos: [{ url: 'https://cdn.klingai.com/kl.mp4' }] } },
        })
      );
    const klSubmit = await submitVideoAiJobServer({
      provider: 'kling-official',
      prompt: 'Kling duckling',
      apiKey: 'ak_test:sk_test_123456',
      requireKey: true,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: klingFetch,
    });
    await pollVideoAiJobServer({ record: klSubmit.jobRecord!, resolveAndValidateSafeUrl: allowSafeUrl, safeOutboundFetch: klingFetch });
    expect(klSubmit.jobRecord?.videoUrl).toBe('https://cdn.klingai.com/kl.mp4');
  });

  it('5. Live HTTP routes /api/video-ai/providers & /api/render-jobs/media enforce auth and owner isolation', async () => {
    const provRes = await requestHttpJson(port, 'GET', '/api/video-ai/providers');
    expect(provRes.status).toBe(200);
    expect(provRes.json.success).toBe(true);
    expect(Array.isArray(provRes.json.providers)).toBe(true);
    expect((provRes.json.providers as unknown[]).length).toBeGreaterThanOrEqual(8);

    const unauthMedia = await requestHttpJson(port, 'GET', '/api/render-jobs/media?jobId=missing');
    expect(unauthMedia.status).toBe(401);

    const submitRes = await requestHttpJson(
      port,
      'POST',
      '/api/render-jobs/submit',
      { prompt: 'P3 media ownership check' },
      { Authorization: `Bearer ${tokenA}` }
    );
    expect(submitRes.status).toBe(202);
    const jobId = String(submitRes.json.jobId || '');
    expect(jobId).toBeTruthy();

    const jobsMap = (globalThis as unknown as { __SYNAPES_RENDER_JOBS?: Map<string, Record<string, unknown>> })
      .__SYNAPES_RENDER_JOBS;
    const rec = jobsMap?.get(jobId);
    expect(rec).toBeTruthy();
    if (rec) {
      rec._internalVideoUri = 'https://cdn.example.com/private-veo.mp4';
    }

    const crossUserMedia = await requestHttpJson(
      port,
      'GET',
      `/api/render-jobs/media?jobId=${encodeURIComponent(jobId)}`,
      undefined,
      { Authorization: `Bearer ${tokenB}` }
    );
    expect(crossUserMedia.status).toBe(403);
    expect(crossUserMedia.json.code).toBe('FORBIDDEN_CROSS_USER');

    jobsMap?.delete(jobId);
  });

  it('6. Hybrid Web AI prompt generator & AiCinemaPlayer static regression guards hold', () => {
    const mockScene: StoryboardScene = {
      id: 1,
      sceneNumber: 1,
      timeRange: '00:00 - 00:08',
      startSec: 0,
      endSec: 8,
      headline: '01. Vịt Con Cầm Bàn Chải',
      voiceover: 'Sáng sớm thức dậy vịt con tập đánh răng sạch sẽ.',
      visualPrompt: 'Cute yellow 3D Pixar duckling holding a pastel blue toothbrush in a sunny bathroom',
      cameraMotion: 'dolly-in',
      lightingStyle: 'studio-clean',
    };
    const mockProject: Project = {
      id: 'prj-p3-test',
      code: 'SYN-300',
      title: 'Bé Vịt Con Tập Đánh Răng 3D',
      status: 'pending_approval',
      aspectRatio: '16:9',
      videoGenre: '3d-animation',
      duration: 8,
      targetChannels: ['youtube'],
      musicTrack: { name: 'Kids Marimba', license: 'CC', volume: 24 },
      voiceoverTrack: { name: 'Kids Voice', voiceName: 'vi-kids', speed: 1, duration: 8 },
      metadata: { title: 'Bé Vịt Con', description: '', tags: [] },
      aiSource: { type: 'builtin-gemini', name: 'Gemini', model: 'gemini-2.5-flash' },
      createdAt: new Date().toISOString(),
      storyboard: [mockScene],
    };

    const motionPrompt = buildHybridMotionPrompt(mockScene, mockProject, 'kling-web');
    expect(motionPrompt).toContain('Cute yellow 3D Pixar duckling');
    expect(motionPrompt).toContain('16:9');
    expect(motionPrompt).toContain('animated moving character gestures');

    const pack = buildHybridPromptPackText(mockProject, 'pixverse-web');
    expect(pack).toContain('[PHÂN CẢNH #1]');
    expect(pack).toContain('https://app.pixverse.ai/');

    const playerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'AiCinemaPlayer.tsx'),
      'utf8'
    );
    expect(playerSrc).toContain('explicitVideoSrc');
    expect(playerSrc).toContain('tSceneHasRealVideo');
    expect(playerSrc).toContain('đánh\\s*răng|bàn\\s*chải');
    expect(playerSrc).toContain('buildOfflineExportAudioBuffer');
    expect(playerSrc).toContain('audioBuffer: mixedAudioBuffer');
  });

  it('7. Custom Plugin URL template interpolation, dot-path extraction, sync/async dispatch & SSRF protection', async () => {
    const payload = renderPluginInputTemplate(
      '{"prompt":"{{prompt}}","ratio":"{{aspect_ratio}}","duration":{{duration}},"img":"{{image_url}}"}',
      {
        prompt: 'Chú vịt "Pixar" 3D đang cười',
        aspect_ratio: '16:9',
        duration: 7,
        image_url: 'https://cdn.example.com/duck.png',
      }
    ) as Record<string, unknown>;
    expect(payload.prompt).toBe('Chú vịt "Pixar" 3D đang cười');
    expect(payload.ratio).toBe('16:9');
    expect(payload.duration).toBe(7);
    expect(payload.img).toBe('https://cdn.example.com/duck.png');

    expect(
      extractByDotPath({ data: { video_url: 'https://cdn.example.com/out.mp4' } }, 'response.data.video_url')
    ).toBe('https://cdn.example.com/out.mp4');
    expect(
      extractByDotPath({ output: ['https://cdn.example.com/out2.mp4'] }, 'output[0]')
    ).toBe('https://cdn.example.com/out2.mp4');
    expect(resolveNormalizedVideoProvider('custom', 'https://my-video-hook.example.com/gen')).toBe('custom-plugin-url');

    // Sync Custom Plugin URL returning video immediately
    const syncFetch = vi.fn(async () =>
      makeJsonResponse(200, {
        jobId: 'ext_sync_1',
        result: { clip: 'https://my-video-hook.example.com/renders/clip_1.mp4' },
      })
    );
    const syncOut = await submitVideoAiJobServer({
      provider: 'custom-plugin-url',
      prompt: 'Duckling waving toothbrush',
      endpointUrl: 'https://my-video-hook.example.com/v1/generate',
      inputMapping: '{"textPrompt":"{{prompt}}","sec":{{duration}}}',
      outputMapping: 'result.clip',
      apiKey: 'Bearer_optional_key_1234',
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: syncFetch,
    });
    expect(syncOut.ok).toBe(true);
    expect(syncOut.jobRecord?.status).toBe('completed');
    expect(syncOut.jobRecord?.videoUrl).toBe('https://my-video-hook.example.com/renders/clip_1.mp4');

    // Async Custom Plugin URL submit -> poll
    const asyncFetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(202, {
          task_id: 'ext_async_77',
          status_url: 'https://my-video-hook.example.com/v1/tasks/ext_async_77',
        })
      )
      .mockResolvedValueOnce(
        makeJsonResponse(200, {
          status: 'completed',
          assets: { video: 'https://my-video-hook.example.com/renders/clip_async.mp4' },
        })
      );
    const asyncOut = await submitVideoAiJobServer({
      provider: 'custom-plugin-url',
      prompt: 'Duckling rinsing mouth',
      endpointUrl: 'https://my-video-hook.example.com/v1/generate',
      outputMapping: 'assets.video',
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: asyncFetch,
    });
    expect(asyncOut.ok).toBe(true);
    expect(asyncOut.jobRecord?.status).toBe('processing');
    await pollVideoAiJobServer({
      record: asyncOut.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: asyncFetch,
    });
    expect(asyncOut.jobRecord?.status).toBe('completed');
    expect(asyncOut.jobRecord?.videoUrl).toBe('https://my-video-hook.example.com/renders/clip_async.mp4');
  });

  it('8. Auto-archives completed videos to SYNAPES disk and serves /api/render-jobs/saved with HTTP 206 Range & auth', async () => {
    const fakeMp4Bytes = Buffer.alloc(256, 0x41);
    fakeMp4Bytes.write('ftypisom', 4, 'ascii');
    const binaryFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? 'video/mp4' : null) },
      arrayBuffer: async () => fakeMp4Bytes.buffer.slice(fakeMp4Bytes.byteOffset, fakeMp4Bytes.byteOffset + fakeMp4Bytes.byteLength),
    }));

    const submitRes = await requestHttpJson(
      port,
      'POST',
      '/api/render-jobs/submit',
      { prompt: 'Archive saved MP4 test' },
      { Authorization: `Bearer ${tokenA}` }
    );
    expect(submitRes.status).toBe(202);
    const jobId = String(submitRes.json.jobId || '');
    const jobsMap = (globalThis as unknown as { __SYNAPES_RENDER_JOBS?: Map<string, Record<string, unknown>> })
      .__SYNAPES_RENDER_JOBS;
    const rec = jobsMap?.get(jobId);
    expect(rec).toBeTruthy();

    if (rec) {
      rec.status = 'completed';
      rec.videoUrl = 'https://cdn.example.com/upstream_rendered.mp4';
      await persistRenderedVideoServer({
        record: rec,
        dataDir: path.resolve(process.cwd(), 'data'),
        resolveAndValidateSafeUrl: allowSafeUrl,
        safeOutboundFetch: binaryFetch,
      });

      expect(rec.videoUrl).toBe(`/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`);
      expect(typeof rec.savedFilePath).toBe('string');
      expect(fs.existsSync(String(rec.savedFilePath))).toBe(true);

      const sanitized = sanitizePublicRenderJobRecord(rec);
      expect(sanitized.savedFilePath).toBeUndefined();
    }

    const unauthSaved = await requestHttpJson(port, 'GET', `/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`);
    expect(unauthSaved.status).toBe(401);

    const crossUserSaved = await requestHttpJson(
      port,
      'GET',
      `/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`,
      undefined,
      { Authorization: `Bearer ${tokenB}` }
    );
    expect(crossUserSaved.status).toBe(403);
    expect(crossUserSaved.json.code).toBe('FORBIDDEN_CROSS_USER');

    const fullSaved = await requestHttpJson(
      port,
      'GET',
      `/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`,
      undefined,
      { Authorization: `Bearer ${tokenA}` }
    );
    expect(fullSaved.status).toBe(200);
    expect(fullSaved.text.length).toBe(256);

    const partialSaved = await requestHttpJson(
      port,
      'GET',
      `/api/render-jobs/saved?jobId=${encodeURIComponent(jobId)}`,
      undefined,
      { Authorization: `Bearer ${tokenA}`, Range: 'bytes=0-15' }
    );
    expect(partialSaved.status).toBe(206);
    expect(partialSaved.text.length).toBe(16);
    expect(partialSaved.text.slice(4, 12)).toBe('ftypisom');

    jobsMap?.delete(jobId);
  });

  it('9. Auto-routes custom-plugin-url for Kling host to JWT HS256, fails fast on 401 poll & handles post-restart lost auth', async () => {
    const klingAutoFetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { data: { task_id: 'kling_auto_1' } }))
      .mockResolvedValueOnce(makeJsonResponse(401, { message: 'Invalid JWT token' }));

    const submit = await submitVideoAiJobServer({
      provider: 'custom-plugin-url',
      endpointUrl: 'https://api.klingai.com/v1/videos/text2video',
      prompt: 'Cinematic sunrise over Saigon river',
      apiKey: 'ak_test_123456:sk_test_654321',
      requireKey: true,
      ownerUserCode: userACode,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: klingAutoFetch,
    });

    expect(submit.ok).toBe(true);
    expect(submit.jobRecord?.provider).toBe('kling-official');
    const authHdr = String((klingAutoFetch.mock.calls[0]?.[1] as { headers?: Record<string, string> })?.headers?.Authorization || '');
    expect(authHdr.startsWith('Bearer ')).toBe(true);
    expect(authHdr.split('.').length).toBe(3);

    // Fail-fast on HTTP 401 during poll instead of hanging for 5 minutes
    await pollVideoAiJobServer({
      record: submit.jobRecord!,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: klingAutoFetch,
    });
    expect(submit.jobRecord?.status).toBe('failed');
    expect(String(submit.jobRecord?.error || '')).toContain('HTTP 401');

    // Post-restart job without _internalAuth fails gracefully instead of infinite processing
    const orphanedJob: Record<string, unknown> = {
      jobId: 'job_orphaned_restart',
      ownerUserCode: userACode,
      status: 'processing',
      provider: 'kling-official',
      videoUrl: '',
    };
    await pollVideoAiJobServer({
      record: orphanedJob,
      resolveAndValidateSafeUrl: allowSafeUrl,
      safeOutboundFetch: klingAutoFetch,
    });
    expect(orphanedJob.status).toBe('failed');
    expect(String(orphanedJob.error || '')).toContain('khởi động lại');
  });
});
