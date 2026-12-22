import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pollVideoAiJobServer } from '../server/videoAiOrchestrator.mjs';
import {
  extractGoogleDriveFolderId,
  uploadJsonToGoogleDriveV3,
  resolveValidGoogleOAuthTokenForUser,
  processDueScheduledJobs,
} from '../server/routes/socialDriveRoutes.mjs';
import { applyCorsHeaders } from '../server/middleware/cors.mjs';
import { withFileLock, writeJsonAtomic } from '../server/atomicFileStore.mjs';

let handleStudioApiRequest: typeof import('../server/studioBackendEngine.mjs').handleStudioApiRequest;
let issueServerAuthToken: typeof import('../server/studioBackendEngine.mjs').issueServerAuthToken;
let encryptSecretAes256Gcm: typeof import('../server/studioBackendEngine.mjs').encryptSecretAes256Gcm;
let decryptSecretAes256Gcm: typeof import('../server/studioBackendEngine.mjs').decryptSecretAes256Gcm;

let server: http.Server;
let port = 0;
let dataDir = '';
const prevDataDirEnv = process.env.SYNAPES_DATA_DIR;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapes-wave12-'));
  process.env.SYNAPES_DATA_DIR = dataDir;
  const engine = await import('../server/studioBackendEngine.mjs');
  handleStudioApiRequest = engine.handleStudioApiRequest;
  issueServerAuthToken = engine.issueServerAuthToken;
  encryptSecretAes256Gcm = engine.encryptSecretAes256Gcm;
  decryptSecretAes256Gcm = engine.decryptSecretAes256Gcm;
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

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevDataDirEnv === undefined) {
    delete process.env.SYNAPES_DATA_DIR;
  } else {
    process.env.SYNAPES_DATA_DIR = prevDataDirEnv;
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup issues on Windows
  }
});

describe('Wave 1 & Wave 2 Remediation Verification', () => {
  it('1. POST /api/render-jobs/upload-local stores binary MP4 cleanly with per-user auth & validates MIME', async () => {
    const token = issueServerAuthToken('SNP_WAVE1_A', 'user');
    const fakeMp4 = Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypmp42'), Buffer.alloc(1024, 0x2a)]);

    const upRes = await fetch(`http://127.0.0.1:${port}/api/render-jobs/upload-local`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'video/mp4',
      },
      body: fakeMp4,
    });
    const upJson = (await upRes.json()) as { success?: boolean; jobId?: string; videoUrl?: string; savedBytes?: number };
    expect(upRes.status).toBe(201);
    expect(upJson.success).toBe(true);
    expect(upJson.jobId).toMatch(/^upload_/);
    expect(upJson.savedBytes).toBe(fakeMp4.length);
    expect(upJson.videoUrl).toContain(`/api/render-jobs/saved?jobId=${encodeURIComponent(upJson.jobId!)}`);

    const badRes = await fetch(`http://127.0.0.1:${port}/api/render-jobs/upload-local`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ hello: 'world' }),
    });
    expect(badRes.status).toBe(400);
  });

  it('2. pollVideoAiJobServer fails fast on restart-orphaned custom-plugin-url and sends Bearer token for ComfyUI', async () => {
    const orphanedCustom = {
      jobId: 'custom_restart_1',
      provider: 'custom-plugin-url',
      status: 'processing',
    };
    const resOrphan = await pollVideoAiJobServer({
      record: orphanedCustom,
      resolveAndValidateSafeUrl: async () => ({ ok: true }),
      safeOutboundFetch: async () => new Response('{}', { status: 200 }),
    });
    expect(resOrphan.status).toBe('failed');
    expect(resOrphan.error).toContain('khởi động lại');

    let seenAuth = '';
    const comfyRecord = {
      jobId: 'comfy_tok_1',
      provider: 'comfyui-kaggle-gpu',
      status: 'processing',
      workerUrl: 'https://worker.example.com',
      upstreamPromptId: 'prompt_abc',
      _internalAuth: { workerToken: 'comfy_secret_tok_999' },
    };
    const resComfy = await pollVideoAiJobServer({
      record: comfyRecord,
      resolveAndValidateSafeUrl: async () => ({ ok: true }),
      safeOutboundFetch: async (_url: string, init?: RequestInit) => {
        seenAuth = String((init?.headers as Record<string, string> | undefined)?.Authorization || '');
        return new Response(
          JSON.stringify({
            prompt_abc: { outputs: { n1: { videos: [{ filename: 'out.mp4', type: 'output' }] } } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });
    expect(seenAuth).toBe('Bearer comfy_secret_tok_999');
    expect(resComfy.status).toBe('completed');
    expect(resComfy.videoUrl).toContain('out.mp4');
  });

  it('3. POST /api/channels/publish-facebook rejects publishAt <= 10m with HTTP 400 (no silent immediate publish)', async () => {
    const userCode = 'SNP_FB_SCHED';
    const token = issueServerAuthToken(userCode, 'user');
    const regFile = path.join(dataDir, 'social_channels_registry.json');
    const existing = fs.existsSync(regFile) ? JSON.parse(fs.readFileSync(regFile, 'utf8')) : {};
    existing[userCode] = {
      facebook: {
        platform: 'facebook',
        status: 'connected',
        channelId: '1234567890',
        isPageToken: true,
        encryptedOAuthToken: encryptSecretAes256Gcm('EAAG_fake_page_token_abcdef1234567890'),
      },
    };
    fs.mkdirSync(path.dirname(regFile), { recursive: true });
    fs.writeFileSync(regFile, JSON.stringify(existing, null, 2), 'utf8');

    const fakeMp4 = Buffer.alloc(1024, 0x33).toString('base64');
    const tooSoonIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const res = await fetch(`http://127.0.0.1:${port}/api/channels/publish-facebook`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Test Schedule Validation',
        videoBase64: `data:video/mp4;base64,${fakeMp4}`,
        publishAt: tooSoonIso,
      }),
    });
    const json = (await res.json()) as { success?: boolean; code?: string };
    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.code).toBe('INVALID_PUBLISH_AT');
  });

  it('4. applyCorsHeaders allows DELETE method for schedule deletion preflights', () => {
    const headers: Record<string, string> = {};
    const mockReq = { headers: { origin: 'http://localhost:5173' }, method: 'GET' };
    const mockRes = {
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
    };
    applyCorsHeaders(mockReq, mockRes);
    expect(headers['Access-Control-Allow-Methods']).toContain('DELETE');
  });

  it('5. resolveValidGoogleOAuthTokenForUser preserves concurrent writes to other user records under lock', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapes-race-'));
    const chFile = path.join(tempDir, 'social_channels_registry.json');
    const drFile = path.join(tempDir, 'drive_connection_registry.json');
    const readReg = (fp: string, fb: Record<string, unknown>) =>
      fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf8')) : fb;
    const writeReg = (fp: string, d: unknown) => writeJsonAtomic(fp, d);

    writeReg(chFile, {
      USER_A: {
        youtube: {
          platform: 'youtube',
          status: 'connected',
          encryptedOAuthToken: encryptSecretAes256Gcm('expired_tok_A'),
          encryptedRefreshToken: encryptSecretAes256Gcm('refresh_tok_A'),
          oauthClientId: 'cid',
          encryptedClientSecret: encryptSecretAes256Gcm('csec'),
        },
      },
    });
    writeReg(drFile, {});

    let concurrentWriteDone = false;
    const mockFetch = async (url: string) => {
      if (url.includes('tokeninfo') && !concurrentWriteDone) {
        // Simulate USER_B connecting concurrently while USER_A awaits network tokeninfo/refresh
        concurrentWriteDone = true;
        const cur = readReg(chFile, {});
        cur.USER_B = { youtube: { platform: 'youtube', status: 'connected', channelId: 'UC_B_CONCURRENT' } };
        writeReg(chFile, cur);
        return new Response(JSON.stringify({ error_description: 'Invalid Value' }), { status: 400 });
      }
      if (url.endsWith('oauth2.googleapis.com/token')) {
        return new Response(
          JSON.stringify({ access_token: 'fresh_tok_A_123456', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('tokeninfo')) {
        return new Response(
          JSON.stringify({ scope: 'https://www.googleapis.com/auth/youtube.upload', expires_in: '3600' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('youtube/v3/channels')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'UC_A', snippet: { title: 'Chan A' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 200 });
    };

    const res = await resolveValidGoogleOAuthTokenForUser({
      userCode: 'USER_A',
      platform: 'youtube',
      CHANNELS_REGISTRY_FILE: chFile,
      DRIVE_REGISTRY_FILE: drFile,
      readJsonRegistry: readReg,
      writeJsonRegistry: writeReg,
      withFileLock,
      encryptSecretAes256Gcm,
      decryptSecretAes256Gcm,
      safeOutboundFetch: mockFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.accessToken).toBe('fresh_tok_A_123456');
    const afterReg = readReg(chFile, {}) as Record<string, { youtube?: { channelId?: string; encryptedOAuthToken?: string } }>;
    expect(afterReg.USER_B?.youtube?.channelId).toBe('UC_B_CONCURRENT');
    expect(decryptSecretAes256Gcm(afterReg.USER_A?.youtube?.encryptedOAuthToken)).toBe('fresh_tok_A_123456');
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('6. uploadJsonToGoogleDriveV3 attaches extracted folderId to parents array when folderUrl is configured', async () => {
    const folderId = extractGoogleDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr?usp=sharing');
    expect(folderId).toBe('1AbCdEfGhIjKlMnOpQr');

    let capturedBody = '';
    const uploadRes = await uploadJsonToGoogleDriveV3('ya29.test_token', 'backup.json', '{"hello":1}', {
      folderUrl: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr',
      safeOutboundFetch: (async (_u: string, init?: RequestInit) => {
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ id: 'file_99', name: 'backup.json' }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(uploadRes.ok).toBe(true);
    expect(capturedBody).toContain('"parents":["1AbCdEfGhIjKlMnOpQr"]');
  });

  it('7. processDueScheduledJobs publishes due TikTok job from savedVideoJobId and marks published', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapes-sched-'));
    const chFile = path.join(tempDir, 'social_channels_registry.json');
    const drFile = path.join(tempDir, 'drive_connection_registry.json');
    const schedFile = path.join(tempDir, 'scheduled_jobs.json');
    const renderJobsFile = path.join(tempDir, 'render_jobs.json');
    const userVidDir = path.join(tempDir, 'rendered_videos', 'USER_SCHED');
    fs.mkdirSync(userVidDir, { recursive: true });
    const mp4Path = path.join(userVidDir, 'job_due_1.mp4');
    fs.writeFileSync(mp4Path, Buffer.alloc(1024, 0x55));

    const readReg = (fp: string, fb: unknown) => (fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf8')) : fb);
    const writeReg = (fp: string, d: unknown) => writeJsonAtomic(fp, d);

    writeReg(renderJobsFile, [
      {
        jobId: 'job_due_1',
        ownerUserCode: 'USER_SCHED',
        savedFilePath: mp4Path,
        savedContentType: 'video/mp4',
      },
    ]);
    writeReg(chFile, {
      USER_SCHED: {
        tiktok: {
          platform: 'tiktok',
          status: 'connected',
          encryptedOAuthToken: encryptSecretAes256Gcm('act.tiktok_valid_token'),
        },
      },
    });
    writeReg(drFile, {});
    writeReg(schedFile, {
      USER_SCHED: [
        {
          id: 'sched_due_1',
          ownerUserCode: 'USER_SCHED',
          projectId: 'proj_1',
          title: 'Scheduled Video',
          platforms: ['tiktok'],
          scheduledAtIso: new Date(Date.now() - 5000).toISOString(),
          savedVideoJobId: 'job_due_1',
          status: 'scheduled',
        },
      ],
    });

    const mockFetch = async (url: string) => {
      if (url.includes('open.tiktokapis.com/v2/post/publish')) {
        return new Response(
          JSON.stringify({ data: { upload_url: 'https://upload.tiktokapis.com/chunk/1', publish_id: 'pub_sched_1' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('upload.tiktokapis.com')) {
        return new Response('', { status: 201 });
      }
      return new Response('{}', { status: 200 });
    };

    const runRes = await processDueScheduledJobs({
      dataDir: tempDir,
      CHANNELS_REGISTRY_FILE: chFile,
      DRIVE_REGISTRY_FILE: drFile,
      readJsonRegistry: readReg,
      writeJsonRegistry: writeReg,
      withFileLock,
      encryptSecretAes256Gcm,
      decryptSecretAes256Gcm,
      resolveAndValidateSafeUrl: async () => ({ ok: true }),
      safeOutboundFetch: mockFetch as unknown as typeof fetch,
    });

    expect(runRes.processedCount).toBe(1);
    const updatedSched = readReg(schedFile, {}) as Record<string, Array<{ status?: string; publishResults?: Array<{ publishId?: string }> }>>;
    expect(updatedSched.USER_SCHED[0].status).toBe('published');
    expect(updatedSched.USER_SCHED[0].publishResults?.[0]?.publishId).toBe('pub_sched_1');
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
