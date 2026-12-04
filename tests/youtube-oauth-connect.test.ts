import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';

const { isolatedDataDir, origDataDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require('node:path') as typeof import('node:path');
  const prev = process.env.SYNAPES_DATA_DIR;
  const tmpDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'synapes-yt-oauth-'));
  process.env.SYNAPES_DATA_DIR = tmpDir;
  return { isolatedDataDir: tmpDir, origDataDir: prev };
});

import {
  handleStudioApiRequest,
  issueServerAuthToken,
} from '../server/studioBackendEngine.mjs';

describe('Google OAuth 2.0 PKCE & YouTube Channel Connection Audit Suite', () => {
  let server: http.Server;
  let port = 0;
  const testUserCode = 'TEST_YT_OAUTH_AUDIT';
  let authHeader: Record<string, string>;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      handleStudioApiRequest(req, res).catch((err) => {
        res.statusCode = 500;
        res.end(String(err));
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
    const bearer = issueServerAuthToken(testUserCode);
    authHeader = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
    };
    for (const u of [testUserCode, 'TEST_SOCIAL_USER_A', 'TEST_SOCIAL_USER_B']) {
      const hdr = { 'Content-Type': 'application/json', Authorization: `Bearer ${issueServerAuthToken(u)}` };
      for (const pf of ['youtube', 'facebook', 'tiktok', 'drive']) {
        await fetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
          method: 'POST',
          headers: hdr,
          body: JSON.stringify({ userCode: u, platform: pf }),
        }).catch(() => {});
      }
    }
  });

  afterAll(async () => {
    await fetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({ userCode: testUserCode, platform: 'youtube' }),
    }).catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (origDataDir === undefined) delete process.env.SYNAPES_DATA_DIR;
    else process.env.SYNAPES_DATA_DIR = origDataDir;
    fs.rmSync(isolatedDataDir, { recursive: true, force: true });
  });

  it('1. GET /api/oauth/google/config-status returns honest OAuth setup state & callback Redirect URI', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/oauth/google/config-status`, {
      headers: { Host: 'synapes-auto-tool-web-service.onrender.com', 'X-Forwarded-Proto': 'https' },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(typeof data.serverConfigured).toBe('boolean');
    expect(data.redirectUri).toContain('/api/oauth/google/callback');
    expect(Array.isArray(data.scopes?.youtube)).toBe(true);
    expect(data.scopes.youtube).toContain('https://www.googleapis.com/auth/youtube.upload');
  });

  it('2. POST /api/oauth/google/start blocks missing clientId with redirectUri guidance and builds valid PKCE S256 URL when provided', async () => {
    // Missing clientId when env GOOGLE_CLIENT_ID is unset
    if (!process.env.GOOGLE_CLIENT_ID) {
      const missingRes = await fetch(`http://127.0.0.1:${port}/api/oauth/google/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'youtube',
          loginHint: 'nguyenhoangthien.hvt.15@gmail.com',
        }),
      });
      expect(missingRes.status).toBe(400);
      const missingJson = await missingRes.json();
      expect(missingJson.code).toBe('GOOGLE_OAUTH_CLIENT_REQUIRED');
      expect(missingJson.redirectUri).toContain('/api/oauth/google/callback');
    }

    const startRes = await fetch(`http://127.0.0.1:${port}/api/oauth/google/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'youtube',
        loginHint: 'nguyenhoangthien.hvt.15@gmail.com',
        clientId: '9876543210-unittest.apps.googleusercontent.com',
      }),
    });
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.success).toBe(true);
    expect(startJson.state).toMatch(/^st1\.[A-Za-z0-9_-]{40,}$/);

    const authUrl = new URL(startJson.authUrl);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.pathname).toBe('/o/oauth2/v2/auth');
    expect(authUrl.searchParams.get('response_type')).toBe('code');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('code_challenge')).toBeTruthy();
    expect(authUrl.searchParams.get('login_hint')).toBe('nguyenhoangthien.hvt.15@gmail.com');
    expect(authUrl.searchParams.get('scope')).toContain('youtube.readonly');
    expect(authUrl.searchParams.get('scope')).toContain('youtube.upload');
    expect(authUrl.searchParams.get('state')).toBe(startJson.state);

    // Trigger callback with error=access_denied using the valid single-use state
    const denyRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/google/callback?state=${encodeURIComponent(startJson.state)}&error=access_denied`
    );
    expect(denyRes.status).toBe(400);
    const denyHtml = await denyRes.text();
    expect(denyHtml).toContain('SYNAPES_GOOGLE_OAUTH_RESULT');
    expect(denyHtml).toContain('access_denied');

    // Replaying same state must be rejected cleanly
    const replayRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/google/callback?state=${encodeURIComponent(startJson.state)}&code=fake_code`
    );
    expect(replayRes.status).toBe(400);
  });

  it('3. GET /api/oauth/google/callback rejects forged/unknown CSRF state with HTTP 400 HTML', async () => {
    const res = await fetch(
      `http://127.0.0.1:${port}/api/oauth/google/callback?state=forged_invalid_state&code=abc`
    );
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('CSRF state mismatch');
    expect(html).toContain('SYNAPES_GOOGLE_OAUTH_RESULT');
  });

  it('4. POST /api/channels/connect rejects fake tokens and unverified raw 1// refresh tokens with HTTP 401', async () => {
    const fakeRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'youtube',
        oauthToken: 'ya29.fake_demo_token_should_never_pass',
      }),
    });
    expect(fakeRes.status).toBe(401);

    const refreshBypassRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'youtube',
        oauthToken: '1//0g_synthetic_unverified_refresh_token_12345',
      }),
    });
    expect(refreshBypassRes.status).toBe(401);
    const refreshJson = await refreshBypassRes.json();
    expect(refreshJson.error).toContain('Refresh Token');
  });

  it('5. GET /api/channels/status and POST /api/channels/verify-publish accurately reflect unconnected state and never leak secrets', async () => {
    const statusRes = await fetch(`http://127.0.0.1:${port}/api/channels/status`, {
      headers: authHeader,
    });
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.success).toBe(true);
    expect(JSON.stringify(statusJson)).not.toContain('encryptedOAuthToken');

    const verifyRes = await fetch(`http://127.0.0.1:${port}/api/channels/verify-publish`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'youtube',
      }),
    });
    expect(verifyRes.status).toBe(400);
    const verifyJson = await verifyRes.json();
    expect(verifyJson.success).toBe(false);
  });

  it('6. Facebook & TikTok reject malformed tokens (401), callback sends CSP nonce header, and UI handles disconnected status', async () => {
    const fbRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'facebook',
        channelName: 'Test Page',
        handleOrUrl: '@testpage',
        emailOrId: '123456',
        oauthToken: 'invalid_prefix_token_1234567890',
      }),
    });
    expect(fbRes.status).toBe(401);

    const ttRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'tiktok',
        channelName: 'Test TikTok',
        handleOrUrl: '@testtt',
        emailOrId: 'tt_123456',
        oauthToken: 'invalid_tiktok_token_1234567890',
      }),
    });
    expect(ttRes.status).toBe(401);

    const cbRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/google/callback?state=invalid_state_csp_check`
    );
    expect(cbRes.status).toBe(400);
    expect(cbRes.headers.get('content-security-policy') || '').toContain("script-src 'nonce-");

    const fs = await import('node:fs');
    const path = await import('node:path');
    const uiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'SocialChannelsView.tsx'),
      'utf8'
    );
    const profileServiceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'services', 'userProfileService.ts'),
      'utf8'
    );
    expect(profileServiceSrc).toContain("if (rec.status === 'disconnected')");
    expect(uiSrc).toContain('mergeServerChannelRecord');
    expect(uiSrc).toContain("setActiveFilter('drive')");
  });

  it('7. Multi-provider OAuth config-status, Facebook & TikTok 1-click OAuth start/callback & DriveBackupView sync check', async () => {
    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/oauth/providers/config-status`);
    expect(cfgRes.status).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(cfgJson.success).toBe(true);
    expect(cfgJson.google.redirectUri).toContain('/api/oauth/google/callback');
    expect(cfgJson.facebook.redirectUri).toContain('/api/oauth/facebook/callback');
    expect(cfgJson.tiktok.redirectUri).toContain('/api/oauth/tiktok/callback');

    const fbStartRes = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        appId: '123456789012345',
        appSecret: 'meta_secret_test_value_1234',
      }),
    });
    expect(fbStartRes.status).toBe(200);
    const fbStartJson = await fbStartRes.json();
    expect(fbStartJson.success).toBe(true);
    expect(fbStartJson.authUrl).toContain('https://www.facebook.com/v21.0/dialog/oauth?');
    expect(fbStartJson.authUrl).toContain('public_profile');
    expect(fbStartJson.state).toMatch(/^st1\./);

    const ytStartCheck = await fetch(`http://127.0.0.1:${port}/api/oauth/google/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        platform: 'youtube',
        clientId: '1234567890-testclient.apps.googleusercontent.com',
      }),
    });
    expect(ytStartCheck.status).toBe(200);
    const ytStartJson = await ytStartCheck.json();
    expect(ytStartJson.authUrl).toContain('include_granted_scopes=false');
    expect(ytStartJson.state).toMatch(/^st1\./);

    const fbCbInvalid = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/callback?state=invalid_fb_state`);
    expect(fbCbInvalid.status).toBe(400);
    expect(fbCbInvalid.headers.get('content-security-policy') || '').toContain("script-src 'nonce-");

    const ttStartRes = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        clientKey: 'aw_test_tiktok_key_1234',
        clientSecret: 'tt_secret_test_value_1234',
      }),
    });
    expect(ttStartRes.status).toBe(200);
    const ttStartJson = await ttStartRes.json();
    expect(ttStartJson.success).toBe(true);
    expect(ttStartJson.authUrl).toContain('https://www.tiktok.com/v2/auth/authorize/?');
    expect(ttStartJson.authUrl).toContain('video.publish');

    const ttCbInvalid = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/callback?state=invalid_tt_state`);
    expect(ttCbInvalid.status).toBe(400);
    expect(ttCbInvalid.headers.get('content-security-policy') || '').toContain("script-src 'nonce-");

    // Explicit Meta Business config_id must be honored even when scopeMode is 'standard'
    const fbBizStartRes = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode: testUserCode,
        appId: '123456789012345',
        appSecret: 'meta_secret_test_value_1234',
        configId: '9988776655443322',
        scopeMode: 'standard',
      }),
    });
    expect(fbBizStartRes.status).toBe(200);
    const fbBizStartJson = await fbBizStartRes.json();
    expect(fbBizStartJson.authUrl).toContain('config_id=9988776655443322');
    expect(fbBizStartJson.authUrl).toContain('override_default_response_type=true');
    expect(fbBizStartJson.authUrl).not.toContain('scope=');

    // TikTok error_type + err_msg callback handling with valid state
    const ttErrCbRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/tiktok/callback?state=${encodeURIComponent(ttStartJson.state)}&error_type=invalid_scope&err_msg=Content+Posting+API+not+enabled`
    );
    expect(ttErrCbRes.status).toBe(400);
    const ttErrHtml = await ttErrCbRes.text();
    expect(ttErrHtml).toContain('invalid_scope');
    expect(ttErrHtml).toContain('Content Posting API not enabled');

    const fs = await import('node:fs');
    const path = await import('node:path');
    const driveUiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'DriveBackupView.tsx'),
      'utf8'
    );
    expect(driveUiSrc).toContain("data.storageMode === 'google_drive_api_v3'");
  });

  it('8. Strict per-user multi-tenant isolation: User A and User B connect independent social accounts with zero cross-leakage', async () => {
    const userA = 'TEST_SOCIAL_USER_A';
    const userB = 'TEST_SOCIAL_USER_B';
    const hdrA = { 'Content-Type': 'application/json', Authorization: `Bearer ${issueServerAuthToken(userA)}` };
    const hdrB = { 'Content-Type': 'application/json', Authorization: `Bearer ${issueServerAuthToken(userB)}` };

    // Dùng vi.spyOn(globalThis, 'fetch') chỉ cho API mạng xã hội ngoài, giữ nguyên localhost test server
    const { vi } = await import('vitest');
    const realFetch = globalThis.fetch.bind(globalThis);
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('graph.facebook.com/v21.0/me') && url.includes('EAAUserAToken')) {
        return new Response(JSON.stringify({ id: 'fb_page_user_a', name: 'Fanpage Của User A' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me') && url.includes('EAAUserBToken')) {
        return new Response(JSON.stringify({ id: 'fb_page_user_b', name: 'Fanpage Của User B' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      // User A kết nối Fanpage riêng của A
      const connA = await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: hdrA,
        body: JSON.stringify({
          userCode: userA,
          platform: 'facebook',
          oauthToken: 'EAAUserAToken1234567890abcdefghijklmnop',
        }),
      });
      expect(connA.status).toBe(200);
      const connAJson = await connA.json();
      expect(connAJson.channelName).toBe('Fanpage Của User A');

      // User B kiểm tra trạng thái -> PHẢI rỗng (không thấy Fanpage của User A)
      const statusBEmpty = await realFetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: hdrB });
      expect(statusBEmpty.status).toBe(200);
      const statusBEmptyJson = await statusBEmpty.json();
      expect(statusBEmptyJson.channels?.facebook).toBeUndefined();

      // User B cố tình gửi userCode của User A để ngắt kết nối -> BỊ CHẶN 403
      const crossDisconnect = await realFetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
        method: 'POST',
        headers: hdrB,
        body: JSON.stringify({ userCode: userA, platform: 'facebook' }),
      });
      expect(crossDisconnect.status).toBe(403);

      // User B kết nối Fanpage riêng của B
      const connB = await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: hdrB,
        body: JSON.stringify({
          userCode: userB,
          platform: 'facebook',
          oauthToken: 'EAAUserBToken1234567890abcdefghijklmnop',
        }),
      });
      expect(connB.status).toBe(200);

      // Kiểm tra song song: User A chỉ thấy Fanpage A, User B chỉ thấy Fanpage B
      const [stA, stB] = await Promise.all([
        realFetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: hdrA }).then((r) => r.json()),
        realFetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: hdrB }).then((r) => r.json()),
      ]);
      expect(stA.channels?.facebook?.channelId).toBe('fb_page_user_a');
      expect(stA.channels?.facebook?.channelName).toBe('Fanpage Của User A');
      expect(stB.channels?.facebook?.channelId).toBe('fb_page_user_b');
      expect(stB.channels?.facebook?.channelName).toBe('Fanpage Của User B');
    } finally {
      spy.mockRestore();
      await realFetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
        method: 'POST',
        headers: hdrA,
        body: JSON.stringify({ userCode: userA, platform: 'facebook' }),
      }).catch(() => {});
      await realFetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
        method: 'POST',
        headers: hdrB,
        body: JSON.stringify({ userCode: userB, platform: 'facebook' }),
      }).catch(() => {});
    }
  });

  it('9. Meta POST /data-deletion signed_request callback, SYNAPES_DATA_DIR unification & App.tsx live login sync', async () => {
    const cryptoMod = await import('node:crypto');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { resolveDataDir } = await import('../server/studioBackendEngine.mjs');

    expect(typeof resolveDataDir).toBe('function');
    const prevDataDir = process.env.SYNAPES_DATA_DIR;
    process.env.SYNAPES_DATA_DIR = './tmp_custom_data_dir';
    expect(resolveDataDir()).toBe(path.resolve('./tmp_custom_data_dir'));
    if (prevDataDir === undefined) delete process.env.SYNAPES_DATA_DIR;
    else process.env.SYNAPES_DATA_DIR = prevDataDir;

    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/oauth/providers/config-status`);
    expect(cfgRes.status).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(typeof cfgJson.facebook?.hasPagePublishScopes).toBe('boolean');
    expect(Array.isArray(cfgJson.facebook?.recommendedPageScopes)).toBe(true);

    const prevMetaSecret = process.env.META_APP_SECRET;
    process.env.META_APP_SECRET = 'unit_test_meta_app_secret_123456';
    try {
      const badDelRes = await fetch(`http://127.0.0.1:${port}/data-deletion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'signed_request=invalid_sig.eyJ1c2VyX2lkIjoiZmJfMTIzIn0',
      });
      expect(badDelRes.status).toBe(400);

      const payloadB64 = Buffer.from(JSON.stringify({ user_id: 'fb_del_user_99', issued_at: 1700000000 }), 'utf8').toString('base64url');
      const sigB64 = cryptoMod
        .createHmac('sha256', process.env.META_APP_SECRET)
        .update(payloadB64)
        .digest('base64url');
      const okDelRes = await fetch(`http://127.0.0.1:${port}/data-deletion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `signed_request=${encodeURIComponent(`${sigB64}.${payloadB64}`)}`,
      });
      expect(okDelRes.status).toBe(200);
      const okDelJson = await okDelRes.json();
      expect(okDelJson.confirmation_code).toMatch(/^del_[a-f0-9]+$/);
      expect(okDelJson.url).toContain('/data-deletion?code=');
    } finally {
      if (prevMetaSecret === undefined) delete process.env.META_APP_SECRET;
      else process.env.META_APP_SECRET = prevMetaSecret;
    }

    const backendSrc = fs.readFileSync(path.resolve(process.cwd(), 'server', 'studioBackendEngine.mjs'), 'utf8');
    expect(backendSrc).toContain("path.join(resolveDataDir(), 'social_channels_registry.json')");
    expect(backendSrc).toContain("path.join(resolveDataDir(), 'drive_connection_registry.json')");

    const socialRoutesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server', 'routes', 'socialDriveRoutes.mjs'), 'utf8');
    expect(socialRoutesSrc).toContain('oauthClientId: resolvedGoogleClientId');
    expect(socialRoutesSrc).not.toContain('oauthClientId: pending.clientId');

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'App.tsx'), 'utf8');
    expect(appSrc).toContain('fetchLiveChannelsAndDriveForUser');
    expect(appSrc).toContain('onUpdateDrive={handleUpdateDrive}');
  });

  it('10. Saved project video (/api/render-jobs/saved & https URL) uploads across YouTube, Facebook & TikTok with SSRF/IDOR protection', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dns = await import('node:dns');
    const { vi } = await import('vitest');
    const { resolveDataDir } = await import('../server/studioBackendEngine.mjs');

    const realFetch = globalThis.fetch.bind(globalThis);
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<
        ReturnType<typeof dns.promises.lookup>
      >);

    const savedJobId = `job_social_pub_${Date.now()}`;
    const userDir = path.join(resolveDataDir(), 'rendered_videos', testUserCode);
    fs.mkdirSync(userDir, { recursive: true });
    const savedMp4Path = path.join(userDir, `${savedJobId}.mp4`);
    fs.writeFileSync(savedMp4Path, Buffer.alloc(1024, 0x42));

    const prevMap = (globalThis as Record<string, unknown>).__SYNAPES_RENDER_JOBS;
    const jobMap = prevMap instanceof Map ? prevMap : new Map();
    (globalThis as Record<string, unknown>).__SYNAPES_RENDER_JOBS = jobMap;
    jobMap.set(savedJobId, {
      jobId: savedJobId,
      ownerUserCode: testUserCode,
      status: 'completed',
      savedFilePath: savedMp4Path,
      savedContentType: 'video/mp4',
      savedBytes: 1024,
      videoUrl: `/api/render-jobs/saved?jobId=${savedJobId}`,
    });

    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('oauth2.googleapis.com/tokeninfo')) {
        return new Response(
          JSON.stringify({
            email: 'creator@example.com',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('googleapis.com/youtube/v3/channels')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'UC_SAVED_VID_1', snippet: { title: 'Saved Video YT', customUrl: '@savedvid' }, statistics: {} }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('googleapis.com/upload/youtube/v3/videos') && init?.method === 'POST') {
        return new Response('', {
          status: 200,
          headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=saved_job_yt_1' },
        });
      }
      if (url === 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=saved_job_yt_1' && init?.method === 'PUT') {
        return new Response(JSON.stringify({ id: 'yt_saved_vid_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (/graph\.facebook\.com\/(?:v21\.0\/)?me/.test(url)) {
        return new Response(JSON.stringify({ id: 'fb_page_saved', name: 'Saved Video FB' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph-video.facebook.com/v21.0/')) {
        return new Response(JSON.stringify({ id: 'fb_saved_vid_456' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('open.tiktokapis.com/v2/user/info')) {
        return new Response(
          JSON.stringify({ data: { user: { open_id: 'tt_saved_1', display_name: 'Saved Video TT' } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/video/init/')) {
        return new Response(
          JSON.stringify({ data: { publish_id: 'tt_saved_pub_789', upload_url: 'https://open-upload.tiktokapis.com/video/upload/789' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://open-upload.tiktokapis.com/video/upload/789' && init?.method === 'PUT') {
        return new Response('', { status: 201 });
      }
      if (url === 'https://cdn.example.com/project_video.mp4') {
        return new Response(Buffer.alloc(1024, 0x43), {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'youtube',
          oauthToken: 'ya29.a0ValidSavedVideoYoutubeToken123456',
        }),
      });
      await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'facebook',
          oauthToken: 'EAAValidSavedVideoFacebookToken1234567890',
        }),
      });
      await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'tiktok',
          oauthToken: 'act.ValidSavedVideoTikTokToken1234567890',
        }),
      });

      const savedUrl = `/api/render-jobs/saved?jobId=${savedJobId}`;
      const [ytPub, fbPub, ttPub] = await Promise.all([
        realFetch(`http://127.0.0.1:${port}/api/channels/publish-youtube`, {
          method: 'POST',
          headers: authHeader,
          body: JSON.stringify({ title: 'Project Saved YT', videoUrl: savedUrl }),
        }).then(async (r) => ({ status: r.status, json: await r.json() })),
        realFetch(`http://127.0.0.1:${port}/api/channels/publish-facebook`, {
          method: 'POST',
          headers: authHeader,
          body: JSON.stringify({ title: 'Project Saved FB', videoUrl: 'https://cdn.example.com/project_video.mp4' }),
        }).then(async (r) => ({ status: r.status, json: await r.json() })),
        realFetch(`http://127.0.0.1:${port}/api/channels/publish-tiktok`, {
          method: 'POST',
          headers: authHeader,
          body: JSON.stringify({ title: 'Project Saved TT', videoUrl: savedUrl }),
        }).then(async (r) => ({ status: r.status, json: await r.json() })),
      ]);

      expect(ytPub.status).toBe(200);
      expect(ytPub.json.videoId).toBe('yt_saved_vid_123');
      expect(fbPub.status).toBe(200);
      expect(fbPub.json.videoId).toBe('fb_saved_vid_456');
      expect(ttPub.status).toBe(200);
      expect(ttPub.json.publishId).toBe('tt_saved_pub_789');

      // Cross-user savedJobId must be blocked 403
      const otherHdr = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${issueServerAuthToken('OTHER_USER_IDOR')}`,
      };
      const idorRes = await realFetch(`http://127.0.0.1:${port}/api/channels/publish-youtube`, {
        method: 'POST',
        headers: otherHdr,
        body: JSON.stringify({ title: 'IDOR Attempt', videoUrl: savedUrl }),
      });
      expect(idorRes.status).toBe(403);

      // SSRF private IP videoUrl must be blocked 403
      const ssrfRes = await realFetch(`http://127.0.0.1:${port}/api/channels/publish-youtube`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({ title: 'SSRF Attempt', videoUrl: 'https://127.0.0.1/secret.mp4' }),
      });
      expect(ssrfRes.status).toBe(403);
    } finally {
      spy.mockRestore();
      lookupSpy.mockRestore();
      jobMap.delete(savedJobId);
      try {
        if (fs.existsSync(savedMp4Path)) fs.unlinkSync(savedMp4Path);
      } catch {
        // ignore cleanup
      }
      for (const pf of ['youtube', 'facebook', 'tiktok']) {
        await realFetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
          method: 'POST',
          headers: authHeader,
          body: JSON.stringify({ userCode: testUserCode, platform: pf }),
        }).catch(() => {});
      }
    }
  });

  it('11. Free per-account local vault (IndexedDB/JSON backup) & PostgreSQL mirror stay safe and accurate', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const {
      resolveVaultKeyForFile,
      initPgVaultAndHydrateDataDir,
    } = await import('../server/dbVaultStore.mjs');
    const { importUserProfileBackupFile, getUserProfile } = await import(
      '../src/services/userProfileService'
    );

    const sampleDataDir = path.resolve(process.cwd(), 'data');
    expect(resolveVaultKeyForFile(path.join(sampleDataDir, 'auth_directory.json'), sampleDataDir)).toBe(
      'auth_directory.json'
    );
    expect(
      resolveVaultKeyForFile(path.join(sampleDataDir, 'social_channels_registry.json'), sampleDataDir)
    ).toBe('social_channels_registry.json');
    expect(
      resolveVaultKeyForFile(path.join(sampleDataDir, 'user_profiles', 'VIP-001.json'), sampleDataDir)
    ).toBe('user_profiles/VIP-001.json');
    expect(resolveVaultKeyForFile(path.resolve(sampleDataDir, '..', '.env'), sampleDataDir)).toBeNull();
    expect(resolveVaultKeyForFile(path.join(sampleDataDir, 'arbitrary.json'), sampleDataDir)).toBeNull();

    const pgInit = await initPgVaultAndHydrateDataDir(sampleDataDir);
    expect(pgInit.enabled).toBe(false);

    const syncRes = await fetch(`http://127.0.0.1:${port}/api/auth/sync-status`);
    expect(syncRes.status).toBe(200);
    const syncData = (await syncRes.json()) as {
      pgVault?: { configured?: boolean; initialized?: boolean };
    };
    expect(syncData.pgVault).toBeDefined();
    expect(syncData.pgVault?.configured).toBe(false);

    const lsStore = new Map<string, string>();
    const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = {
      get length() {
        return lsStore.size;
      },
      clear() {
        lsStore.clear();
      },
      getItem(k: string) {
        return lsStore.has(k) ? lsStore.get(k)! : null;
      },
      key(i: number) {
        return Array.from(lsStore.keys())[i] ?? null;
      },
      removeItem(k: string) {
        lsStore.delete(k);
      },
      setItem(k: string, v: string) {
        lsStore.set(k, String(v));
      },
    };

    try {
      const mismatched = await importUserProfileBackupFile(
        'USER_A',
        JSON.stringify({
          schema: 'SYNAPES_STUDIO_BACKUP_V2',
          userCode: 'USER_B',
          profile: { code: 'USER_B', projects: [] },
        })
      );
      expect(mismatched.success).toBe(false);

      const restored = await importUserProfileBackupFile(
        'USER_A',
        JSON.stringify({
          schema: 'SYNAPES_STUDIO_BACKUP_V2',
          userCode: 'USER_A',
          profile: {
            code: 'USER_A',
            projects: [
              {
                id: 'proj_restore_1',
                title: 'Restored Project',
                status: 'pending_approval',
              },
            ],
          },
        })
      );
      expect(restored.success).toBe(true);
      expect(restored.profile?.projects?.[0]?.id).toBe('proj_restore_1');
      const persisted = getUserProfile('USER_A');
      expect(persisted.projects.some((p) => p.id === 'proj_restore_1')).toBe(true);
    } finally {
      if (prevLs === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        (globalThis as { localStorage?: Storage }).localStorage = prevLs;
      }
    }

    const driveBackupSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/DriveBackupView.tsx'),
      'utf8'
    );
    expect(driveBackupSrc).toContain('getAccountLocalVaultStats');
    expect(driveBackupSrc).toContain('importUserProfileBackupFile');
  });

  it('14. Facebook Smart BYO Token (/api/channels/connect) auto-discovers managed Fanpages & upgrades to Page Access Token', async () => {
    const dnsMod = await import('node:dns');
    const lookupSpy = vi
      .spyOn(dnsMod.default.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dnsMod.default.promises.lookup>>);

    const origFetch = globalThis.fetch.bind(globalThis);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return origFetch(input, init);
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'pg_byo_1', name: 'SYNAPES Smart Page 1', access_token: 'EAAPageTokenOne1234567890abcdef', fan_count: 1500 },
              { id: 'pg_byo_2', name: 'SYNAPES Smart Page 2', access_token: 'EAAPageTokenTwo1234567890abcdef', fan_count: 420 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (/graph\.facebook\.com\/(?:v21\.0\/)?me/.test(url)) {
        return new Response(
          JSON.stringify({ id: 'fb_user_byo_1', name: 'External FB User' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'facebook',
          oauthToken: 'EAAExternalUserToken1234567890abcdef',
        }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.isPageToken).toBe(true);
      expect(data.channelId).toBe('pg_byo_1');
      expect(data.channelName).toBe('SYNAPES Smart Page 1');
      expect(Array.isArray(data.managedPages)).toBe(true);
      expect(data.managedPages).toHaveLength(2);

      // Verify switching to second auto-discovered Fanpage works seamlessly
      const switchRes = await fetch(`http://127.0.0.1:${port}/api/channels/facebook/select-page`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({ userCode: testUserCode, pageId: 'pg_byo_2' }),
      });
      expect(switchRes.status).toBe(200);
      const switchData = await switchRes.json();
      expect(switchData.success).toBe(true);
      expect(switchData.channel?.channelId).toBe('pg_byo_2');
      expect(switchData.channel?.channelName).toBe('SYNAPES Smart Page 2');
    } finally {
      fetchSpy.mockRestore();
      lookupSpy.mockRestore();
    }
  });

  it('15. YouTube & TikTok publish endpoints detect unverified private lock, strip codec MIME params, and fail honestly when TikTok async status is FAILED', async () => {
    const dnsMod = await import('node:dns');
    const lookupSpy = vi
      .spyOn(dnsMod.default.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<ReturnType<typeof dnsMod.default.promises.lookup>>);

    let capturedYtPutContentType = '';
    let capturedTtPutContentType = '';
    let ttStatusToReturn: 'FAILED' | 'SEND_TO_USER_INBOX' = 'FAILED';

    const origFetch = globalThis.fetch.bind(globalThis);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return origFetch(input, init);
      }
      if (url.includes('oauth2.googleapis.com/tokeninfo')) {
        return new Response(
          JSON.stringify({
            email: 'creator@example.com',
            scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload',
            expires_in: 3500,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('googleapis.com/youtube/v3/channels')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'UC_TEST_PUB_15',
                snippet: { title: 'Test Creator YT', customUrl: '@testcreatoryt' },
                statistics: { subscriberCount: '120', videoCount: '3', viewCount: '500' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('upload_id=unit_test_15')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedYtPutContentType = String(hdrs['Content-Type'] || hdrs['content-type'] || '');
        return new Response(
          JSON.stringify({
            id: 'yt_vid_locked_15',
            status: { uploadStatus: 'uploaded', privacyStatus: 'private' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('googleapis.com/upload/youtube/v3/videos')) {
        return new Response('', {
          status: 200,
          headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=unit_test_15' },
        });
      }
      if (url.includes('open.tiktokapis.com/v2/user/info')) {
        return new Response(
          JSON.stringify({
            data: { user: { open_id: 'tt_open_15', display_name: 'TikTok Test 15', avatar_url: '' } },
            error: { code: 'ok', message: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/video/init/')) {
        return new Response(
          JSON.stringify({
            data: {
              publish_id: 'tt_pub_15',
              upload_url: 'https://open-upload.tiktokapis.com/video/?upload_id=tt_up_15',
            },
            error: { code: 'ok', message: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open-upload.tiktokapis.com/video/?upload_id=tt_up_15')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedTtPutContentType = String(hdrs['Content-Type'] || hdrs['content-type'] || '');
        return new Response('', { status: 201 });
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/status/fetch/')) {
        return new Response(
          JSON.stringify({
            data:
              ttStatusToReturn === 'FAILED'
                ? { status: 'FAILED', fail_reason: 'file_format_check_failed' }
                : { status: 'SEND_TO_USER_INBOX' },
            error: { code: 'ok', message: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const fakeMp4Base64 = Buffer.alloc(2048, 0x41).toString('base64');

      // 1. Connect YouTube & publish with codec-suffixed MIME -> must strip codecs and detect private lock
      const ytConn = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'youtube',
          oauthToken: 'ya29.a0UnitTestValidYoutubeToken1234567890',
        }),
      });
      expect(ytConn.status).toBe(200);

      const ytPub = await fetch(`http://127.0.0.1:${port}/api/channels/publish-youtube`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          title: 'Test YouTube Locked Private',
          privacyStatus: 'public',
          mimeType: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
          videoBase64: fakeMp4Base64,
        }),
      });
      expect(ytPub.status).toBe(200);
      const ytPubJson = await ytPub.json();
      expect(ytPubJson.success).toBe(true);
      expect(ytPubJson.privacyStatus).toBe('private');
      expect(ytPubJson.lockedPrivateByUnverifiedApp).toBe(true);
      expect(ytPubJson.studioUrl).toContain('studio.youtube.com/video/yt_vid_locked_15/edit');
      expect(ytPubJson.appLocationHint).toContain('YouTube Studio');
      expect(capturedYtPutContentType).toBe('video/mp4');

      // 2. Connect TikTok & publish when TikTok async status returns FAILED -> must return HTTP 422
      const ttConn = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          platform: 'tiktok',
          oauthToken: 'act.UnitTestValidTikTokToken1234567890abcdef',
        }),
      });
      expect(ttConn.status).toBe(200);

      ttStatusToReturn = 'FAILED';
      const ttFailRes = await fetch(`http://127.0.0.1:${port}/api/channels/publish-tiktok`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          title: 'Test TikTok Async Fail',
          mimeType: 'video/mp4; codecs="avc1.42E01E"',
          videoBase64: fakeMp4Base64,
        }),
      });
      expect(ttFailRes.status).toBe(422);
      const ttFailJson = await ttFailRes.json();
      expect(ttFailJson.success).toBe(false);
      expect(ttFailJson.code).toBe('TIKTOK_PUBLISH_FAILED');
      expect(ttFailJson.failReason).toBe('file_format_check_failed');
      expect(capturedTtPutContentType).toBe('video/mp4');

      // 3. TikTok publish when status is SEND_TO_USER_INBOX -> returns 200 with clear appLocationHint
      ttStatusToReturn = 'SEND_TO_USER_INBOX';
      const ttOkRes = await fetch(`http://127.0.0.1:${port}/api/channels/publish-tiktok`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode: testUserCode,
          title: 'Test TikTok Inbox Success',
          mimeType: 'video/mp4',
          videoBase64: fakeMp4Base64,
        }),
      });
      expect(ttOkRes.status).toBe(200);
      const ttOkJson = await ttOkRes.json();
      expect(ttOkJson.success).toBe(true);
      expect(ttOkJson.tiktokPublishStatus).toBe('SEND_TO_USER_INBOX');
      expect(ttOkJson.appLocationHint).toContain('Hộp thư (Inbox)');
    } finally {
      fetchSpy.mockRestore();
      lookupSpy.mockRestore();
    }
  });
});
