import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const { isolatedDataDir, origDataDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require('node:path') as typeof import('node:path');
  const prev = process.env.SYNAPES_DATA_DIR;
  const tmpDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'synapes-oauth-resilience-'));
  process.env.SYNAPES_DATA_DIR = tmpDir;
  return { isolatedDataDir: tmpDir, origDataDir: prev };
});

import {
  handleStudioApiRequest,
  issueServerAuthToken,
} from '../server/studioBackendEngine.mjs';
import { safeOutboundFetch } from '../server/safeHttpClient.mjs';

describe('TikTok & Facebook OAuth Resilience + Anti-Regression Guardrails', () => {
  let server: http.Server;
  let port = 0;
  const userCode = 'TEST_OAUTH_RESILIENCE';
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
    authHeader = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${issueServerAuthToken(userCode)}`,
    };
  });

  afterAll(async () => {
    for (const pf of ['facebook', 'tiktok']) {
      await fetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({ userCode, platform: pf }),
      }).catch(() => {});
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (origDataDir === undefined) delete process.env.SYNAPES_DATA_DIR;
    else process.env.SYNAPES_DATA_DIR = origDataDir;
    fs.rmSync(isolatedDataDir, { recursive: true, force: true });
  });

  it('1. Compact OAuth state stays under 400 chars for TikTok & Facebook and survives stateless sealing', async () => {
    const fbStart = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
      method: 'POST',
      headers: {
        ...authHeader,
        Origin: 'https://synapes-auto-tool-web-service.onrender.com',
      },
      body: JSON.stringify({
        userCode,
        appId: '1234567890123456',
        appSecret: 'meta_secret_1234567890',
        scopeMode: 'standard',
      }),
    });
    expect(fbStart.status).toBe(200);
    const fbJson = await fbStart.json();
    expect(fbJson.success).toBe(true);
    expect(fbJson.flowId).toMatch(/^[a-f0-9]{32}$/);
    expect(fbJson.state).toMatch(/^st1\./);
    expect(fbJson.state.length).toBeLessThanOrEqual(400);
    expect(fbJson.scopes).toEqual(['public_profile']);

    const ttStartBasic = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode,
        clientKey: 'aw_tiktok_key_test_1',
        clientSecret: 'tt_secret_test_123456',
        scopeMode: 'basic',
      }),
    });
    expect(ttStartBasic.status).toBe(200);
    const ttJson = await ttStartBasic.json();
    expect(ttJson.success).toBe(true);
    expect(ttJson.flowId).toMatch(/^[a-f0-9]{32}$/);
    expect(ttJson.state.length).toBeLessThanOrEqual(400);
    expect(ttJson.scopes).toEqual(['user.info.basic']);
    const ttAuthUrl = new URL(ttJson.authUrl);
    expect(ttAuthUrl.searchParams.get('client_key')).toBe('aw_tiktok_key_test_1');
    expect(ttAuthUrl.searchParams.get('scope')).toBe('user.info.basic');

    // Initial flow-status must be pending for owning user and 403 for another user
    const flowRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(ttJson.flowId)}`,
      { headers: authHeader }
    );
    expect(flowRes.status).toBe(200);
    const flowJson = await flowRes.json();
    expect(flowJson.status).toBe('pending');

    const crossFlowRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(ttJson.flowId)}`,
      {
        headers: {
          Authorization: `Bearer ${issueServerAuthToken('OTHER_USER_FLOW_TEST')}`,
        },
      }
    );
    expect(crossFlowRes.status).toBe(403);
  });

  it('2. Full Facebook OAuth callback handles Fanpage sync, /me fallback validation, COOP headers & flow-status', async () => {
    const realFetch = globalThis.fetch.bind(globalThis);
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('code=fb_code_page_ok')) {
        return new Response(JSON.stringify({ access_token: 'EAA_short_user_tok_123456789012345', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('fb_exchange_token=')) {
        return new Response(JSON.stringify({ access_token: 'EAA_long_user_tok_123456789012345', expires_in: 5184000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me/permissions')) {
        return new Response(
          JSON.stringify({
            data: [
              { permission: 'public_profile', status: 'granted' },
              { permission: 'pages_show_list', status: 'granted' },
              { permission: 'pages_manage_posts', status: 'granted' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '9988776655',
                name: 'Synapes Official Fanpage',
                access_token: 'EAA_page_tok_9988776655_abcdefghij',
                fan_count: 15400,
                picture: { data: { url: 'https://cdn.example.com/fb-avatar.jpg' } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'Unexpected test fetch', code: 400 } }), { status: 400 });
    });

    try {
      const startRes = await realFetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          appId: '1234567890123456',
          appSecret: 'meta_secret_value_12345',
          scopeMode: 'pages',
        }),
      });
      const startJson = await startRes.json();
      expect(startRes.status).toBe(200);
      expect(startJson.authUrl).toContain('pages_manage_posts');

      const cbRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/facebook/callback?state=${encodeURIComponent(startJson.state)}&code=fb_code_page_ok`
      );
      expect(cbRes.status).toBe(200);
      expect(cbRes.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups');
      const cbHtml = await cbRes.text();
      expect(cbHtml).toContain("BroadcastChannel('synapes_oauth_channel')");
      expect(cbHtml).toContain('synapes_oauth_bridge');
      expect(cbHtml).toContain('Synapes Official Fanpage');

      // flow-status must now report success with sanitized channel payload
      const flowRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(startJson.flowId)}`,
        { headers: authHeader }
      );
      expect(flowRes.status).toBe(200);
      const flowJson = await flowRes.json();
      expect(flowJson.status).toBe('success');
      expect(flowJson.channel?.channelId).toBe('9988776655');
      expect(flowJson.channel?.isPageToken).toBe(true);
      expect(JSON.stringify(flowJson)).not.toContain('EAA_page_tok_9988776655');
    } finally {
      spy.mockRestore();
    }
  });

  it('3. TikTok OAuth callback handles data-wrapped tokens, error objects (no [object Object]), and flow-status errors', async () => {
    const realFetch = globalThis.fetch.bind(globalThis);
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('open.tiktokapis.com/v2/oauth/token/')) {
        const bodyStr = String(init?.body || '');
        if (bodyStr.includes('code=tt_bad_code')) {
          return new Response(
            JSON.stringify({
              error: { code: 'invalid_grant', message: 'Authorization code expired', log_id: 'tt_log_999' },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              access_token: 'act.tiktok_valid_token_1234567890abcdef',
              refresh_token: 'rft.tiktok_refresh_token_1234567890',
              expires_in: 86400,
              open_id: 'tt_open_id_777',
              scope: 'user.info.basic,video.upload,video.publish',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/user/info/')) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                open_id: 'tt_open_id_777',
                display_name: 'Synapes Creator',
                avatar_url: 'https://cdn.example.com/tt-avatar.jpg',
              },
            },
            error: { code: 'ok', message: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      // Case A: Failed token exchange surfaces real error message (not [object Object]) in both HTML & flow-status
      const errStart = await realFetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          clientKey: 'aw_tiktok_key_test_1',
          clientSecret: 'tt_secret_test_123456',
        }),
      });
      const errStartJson = await errStart.json();
      const errCb = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/tiktok/callback?state=${encodeURIComponent(errStartJson.state)}&code=tt_bad_code`
      );
      expect(errCb.status).toBe(400);
      const errHtml = await errCb.text();
      expect(errHtml).not.toContain('[object Object]');
      expect(errHtml).toContain('Authorization code expired');
      expect(errHtml).toContain('tt_log_999');

      const errFlowRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(errStartJson.flowId)}`,
        { headers: authHeader }
      );
      const errFlowJson = await errFlowRes.json();
      expect(errFlowJson.status).toBe('error');
      expect(errFlowJson.message).toContain('Authorization code expired');

      // Case B: Successful TikTok OAuth callback
      const okStart = await realFetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          clientKey: 'aw_tiktok_key_test_1',
          clientSecret: 'tt_secret_test_123456',
        }),
      });
      const okStartJson = await okStart.json();
      const okCb = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/tiktok/callback?state=${encodeURIComponent(okStartJson.state)}&code=tt_good_code`
      );
      expect(okCb.status).toBe(200);
      const okFlowRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(okStartJson.flowId)}`,
        { headers: authHeader }
      );
      const okFlowJson = await okFlowRes.json();
      expect(okFlowJson.status).toBe('success');
      expect(okFlowJson.channel?.channelId).toBe('tt_open_id_777');
      expect(okFlowJson.channel?.channelName).toBe('Synapes Creator');
      expect(okFlowJson.channel?.hasRefreshToken).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('4. safeOutboundFetch prefers IPv4 over IPv6 when both DNS records are returned (prevents ENETUNREACH)', async () => {
    let pinnedIpUsed = '';
    const res = await safeOutboundFetch('https://oauth-ipv4-check.example/test', {
      lookupFn: async () => [
        { address: '2606:4700:4700::1111', family: 6 },
        { address: '93.184.216.34', family: 4 },
      ],
      requestFn: async (_parsed, pinnedAddress, family) => {
        pinnedIpUsed = `${pinnedAddress}:${family}`;
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          bodyBuffer: Buffer.from('{"ok":true}'),
        };
      },
    });
    expect(res.ok).toBe(true);
    expect(pinnedIpUsed).toBe('93.184.216.34:4');
  });

  it('5. Frontend SocialChannelsView enforces COOP-resilient bridges & never aborts early on activePopup.closed', () => {
    const uiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'SocialChannelsView.tsx'),
      'utf8'
    );
    expect(uiSrc).toContain("new BroadcastChannel('synapes_oauth_channel')");
    expect(uiSrc).toContain('/api/oauth/flow-status?flowId=');
    expect(uiSrc).toContain("window.addEventListener('storage'");
    expect(uiSrc).not.toMatch(/if\s*\(\s*\(activePopup\s*&&\s*activePopup\.closed\)/);
  });

  it('6. Facebook OAuth supports Business Login config_id & retries /me/accounts without fan_count when pages_read_engagement is absent', async () => {
    const realFetch = globalThis.fetch.bind(globalThis);
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('code=fb_code_min_fields')) {
        return new Response(JSON.stringify({ access_token: 'EAA_short_min_tok_123456789012345', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('fb_exchange_token=')) {
        return new Response(JSON.stringify({ access_token: 'EAA_long_min_tok_123456789012345', expires_in: 5184000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me/permissions')) {
        return new Response(
          JSON.stringify({ data: [{ permission: 'pages_show_list', status: 'granted' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts') && url.includes('fan_count')) {
        return new Response(
          JSON.stringify({ error: { message: '(#100) Missing pages_read_engagement for fan_count', code: 100 } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts') && !url.includes('fan_count')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '5544332211',
                name: 'Synapes Minimal Fanpage',
                access_token: 'EAA_min_page_tok_5544332211_abcdef',
                picture: { data: { url: 'https://cdn.example.com/min-fb.jpg' } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const startRes = await realFetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          appId: '1234567890123456',
          appSecret: 'meta_secret_value_12345',
          scopeMode: 'pages',
          configId: '987654321098765',
        }),
      });
      const startJson = await startRes.json();
      expect(startRes.status).toBe(200);
      const authParsed = new URL(startJson.authUrl);
      expect(authParsed.searchParams.get('config_id')).toBe('987654321098765');
      expect(authParsed.searchParams.get('override_default_response_type')).toBe('true');

      const cbRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/facebook/callback?state=${encodeURIComponent(startJson.state)}&code=fb_code_min_fields`
      );
      expect(cbRes.status).toBe(200);
      const flowRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(startJson.flowId)}`,
        { headers: authHeader }
      );
      const flowJson = await flowRes.json();
      expect(flowJson.status).toBe('success');
      expect(flowJson.channel?.channelId).toBe('5544332211');
      expect(flowJson.channel?.channelName).toBe('Synapes Minimal Fanpage');
      expect(flowJson.channel?.isPageToken).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('7. safeOutboundFetch serializes FormData into real multipart/form-data Buffer instead of [object FormData]', async () => {
    const form = new FormData();
    form.append('title', 'Synapes Reel Test');
    form.append('source', new Blob([Buffer.from('FAKE_MP4_PAYLOAD')], { type: 'video/mp4' }), 'reel.mp4');

    let capturedContentType = '';
    let capturedBodyText = '';
    const res = await safeOutboundFetch('https://graph-video.facebook.com/v21.0/me/videos', {
      method: 'POST',
      body: form,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      requestFn: async (_parsed, _ip, _family, reqOpts) => {
        capturedContentType = String(reqOpts.headers?.['Content-Type'] || reqOpts.headers?.['content-type'] || '');
        capturedBodyText = Buffer.isBuffer(reqOpts.body) ? reqOpts.body.toString('utf8') : String(reqOpts.body || '');
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          bodyBuffer: Buffer.from('{"id":"fb_mp_1"}'),
        };
      },
    });
    expect(res.ok).toBe(true);
    expect(capturedContentType).toMatch(/^multipart\/form-data; boundary=/i);
    expect(capturedBodyText).not.toContain('[object FormData]');
    expect(capturedBodyText).toContain('Synapes Reel Test');
    expect(capturedBodyText).toContain('FAKE_MP4_PAYLOAD');
  });

  it('8. Flags abnormal TIKTOK_CLIENT_KEY length in config-status & allows explicit Dev/Sandbox credential override', async () => {
    const prevKey = process.env.TIKTOK_CLIENT_KEY;
    const prevSec = process.env.TIKTOK_CLIENT_SECRET;
    process.env.TIKTOK_CLIENT_KEY = 'awhx_invalid_25_char_key1';
    process.env.TIKTOK_CLIENT_SECRET = 'server_secret_placeholder';
    try {
      const cfgRes = await fetch(`http://127.0.0.1:${port}/api/oauth/providers/config-status`);
      expect(cfgRes.status).toBe(200);
      const cfgJson = await cfgRes.json();
      expect(cfgJson.tiktok.clientKeyLength).toBe(25);
      expect(cfgJson.tiktok.clientKeyWarning).toContain('25');

      const overrideRes = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          clientKey: 'sbaw_sandbox_18ch1',
          clientSecret: 'sandbox_secret_123456',
          scopeMode: 'basic',
        }),
      });
      expect(overrideRes.status).toBe(200);
      const overrideJson = await overrideRes.json();
      expect(overrideJson.usingServerCredentials).toBe(false);
      const authUrl = new URL(overrideJson.authUrl);
      expect(authUrl.searchParams.get('client_key')).toBe('sbaw_sandbox_18ch1');
    } finally {
      if (prevKey === undefined) delete process.env.TIKTOK_CLIENT_KEY;
      else process.env.TIKTOK_CLIENT_KEY = prevKey;
      if (prevSec === undefined) delete process.env.TIKTOK_CLIENT_SECRET;
      else process.env.TIKTOK_CLIENT_SECRET = prevSec;
    }
  });

  it('9. Facebook multi-page select-page + Page Token guard, and TikTok Inbox fallback + publish-status', async () => {
    const dns = await import('node:dns');
    const realFetch = globalThis.fetch.bind(globalThis);
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as unknown as Awaited<
        ReturnType<typeof dns.promises.lookup>
      >);

    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) return realFetch(input, init);

      if (url.includes('graph.facebook.com/v21.0/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'EAA_multi_user_tok_12345678901234', expires_in: 5184000 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me/permissions')) {
        return new Response(
          JSON.stringify({ data: [{ permission: 'pages_show_list', status: 'granted' }, { permission: 'pages_manage_posts', status: 'granted' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: '111000111', name: 'Fanpage Chính', access_token: 'EAA_page1_secret_tok_111000111_abc', fan_count: 1200 },
              { id: '222000222', name: 'Fanpage Phụ Studio', access_token: 'EAA_page2_secret_tok_222000222_xyz', fan_count: 5400 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/user/info')) {
        return new Response(
          JSON.stringify({ data: { user: { open_id: 'tt_sandbox_99', display_name: 'TikTok Sandbox User' } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/video/init/')) {
        return new Response(
          JSON.stringify({ error: { code: 'scope_not_authorized', message: 'video.publish scope not granted' } }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/inbox/video/init/')) {
        return new Response(
          JSON.stringify({ data: { publish_id: 'tt_inbox_pub_42', upload_url: 'https://open-upload.tiktokapis.com/inbox/42' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://open-upload.tiktokapis.com/inbox/42' && init?.method === 'PUT') {
        return new Response('', { status: 201 });
      }
      if (url.includes('open.tiktokapis.com/v2/post/publish/status/fetch/')) {
        return new Response(
          JSON.stringify({ data: { status: 'SEND_TO_USER_INBOX', publicaly_available_post_id: [] }, error: { code: 'ok' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    try {
      // 1) Facebook multi-page OAuth sync & switch page
      const startRes = await realFetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          appId: '1234567890123456',
          appSecret: 'meta_secret_value_12345',
          scopeMode: 'pages',
        }),
      });
      const startJson = await startRes.json();
      expect(startRes.status).toBe(200);

      const cbRes = await realFetch(
        `http://127.0.0.1:${port}/api/oauth/facebook/callback?state=${encodeURIComponent(startJson.state)}&code=fb_multi_code`
      );
      expect(cbRes.status).toBe(200);

      const statusRes = await realFetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: authHeader });
      const statusJson = await statusRes.json();
      expect(statusJson.channels?.facebook?.managedPages?.length).toBe(2);
      expect(JSON.stringify(statusJson)).not.toContain('encryptedManagedPageTokens');
      expect(JSON.stringify(statusJson)).not.toContain('EAA_page2_secret_tok');

      const switchRes = await realFetch(`http://127.0.0.1:${port}/api/channels/facebook/select-page`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({ userCode, pageId: '222000222' }),
      });
      expect(switchRes.status).toBe(200);
      const switchJson = await switchRes.json();
      expect(switchJson.channel?.channelId).toBe('222000222');
      expect(switchJson.channel?.channelName).toBe('Fanpage Phụ Studio');

      // 2) TikTok Inbox/Draft automatic fallback & publish-status query
      const ttConn = await realFetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          platform: 'tiktok',
          oauthToken: 'act.SandboxInboxFallbackToken1234567890',
        }),
      });
      expect(ttConn.status).toBe(200);

      const videoBase64 = `data:video/mp4;base64,${Buffer.alloc(1024, 0x55).toString('base64')}`;
      const pubRes = await realFetch(`http://127.0.0.1:${port}/api/channels/publish-tiktok`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          title: 'Sandbox Fallback Test Video',
          videoBase64,
        }),
      });
      expect(pubRes.status).toBe(200);
      const pubJson = await pubRes.json();
      expect(pubJson.publishMode).toBe('inbox');
      expect(pubJson.status).toBe('sent_to_tiktok_inbox');
      expect(pubJson.publishId).toBe('tt_inbox_pub_42');

      const pollRes = await realFetch(`http://127.0.0.1:${port}/api/channels/tiktok/publish-status`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({ userCode, publishId: 'tt_inbox_pub_42' }),
      });
      expect(pollRes.status).toBe(200);
      const pollJson = await pollRes.json();
      expect(pollJson.status).toBe('SEND_TO_USER_INBOX');
    } finally {
      spy.mockRestore();
      lookupSpy.mockRestore();
    }
  });

  it('10. Prevents Facebook non-admin config_id lockouts (defaults standard scope) & explains TikTok non_sandbox_target cleanly', async () => {
    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/oauth/providers/config-status`);
    expect(cfgRes.status).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(cfgJson.facebook?.recommendedDefaultScopeMode).toBe('standard');

    // Facebook standard scope omits config_id so non-admin users are never blocked by unapproved Business Configs
    const fbStart = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode,
        appId: '123456789012345',
        appSecret: 'fb_secret_test_123456',
        scopeMode: 'standard',
      }),
    });
    expect(fbStart.status).toBe(200);
    const fbStartJson = await fbStart.json();
    expect(String(fbStartJson.authUrl)).toContain('scope=public_profile');
    expect(String(fbStartJson.authUrl)).not.toContain('config_id=');

    const fbErrCb = await fetch(
      `http://127.0.0.1:${port}/api/oauth/facebook/callback?state=${encodeURIComponent(fbStartJson.state)}&error=invalid_scope&error_description=Feature+Unavailable`
    );
    expect(fbErrCb.status).toBe(400);
    const fbErrHtml = await fbErrCb.text();
    expect(fbErrHtml).toContain('public_profile');
    expect(fbErrHtml).toContain('Smart BYO Page Token');

    // TikTok non_sandbox_target callback returns clear Vietnamese guidance & TikTok Studio fallback
    const ttStart = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        userCode,
        clientKey: 'sbaw_sandbox_key_12',
        clientSecret: 'tt_secret_test_123456',
      }),
    });
    expect(ttStart.status).toBe(200);
    const ttStartJson = await ttStart.json();
    expect(ttStartJson.isSandboxKey).toBe(true);

    const ttErrCb = await fetch(
      `http://127.0.0.1:${port}/api/oauth/tiktok/callback?state=${encodeURIComponent(ttStartJson.state)}&error=non_sandbox_target`
    );
    expect(ttErrCb.status).toBe(400);
    const ttErrHtml = await ttErrCb.text();
    expect(ttErrHtml).toContain('non_sandbox_target');
    expect(ttErrHtml).toContain('Target Users');
    expect(ttErrHtml).toContain('TikTok Studio');
  });

  it('11. Keeps st1 state <= 256 chars, supports Business config_id default + /me minimal fallback, and TikTok upload scopeMode', async () => {
    const prevConfigId = process.env.META_LOGIN_CONFIG_ID;
    process.env.META_LOGIN_CONFIG_ID = '1122334455667788';
    try {
      const cfgRes = await fetch(`http://127.0.0.1:${port}/api/oauth/providers/config-status`);
      expect(cfgRes.status).toBe(200);
      const cfgJson = await cfgRes.json();
      expect(cfgJson.facebook?.hasBusinessConfigId).toBe(true);
      expect(cfgJson.facebook?.recommendedDefaultScopeMode).toBe('pages');

      // Standard-origin TikTok & Facebook states omit redundant redirectUri and stay compact (< 256 chars)
      const ttUploadStart = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
        method: 'POST',
        headers: authHeader,
        body: JSON.stringify({
          userCode,
          scopeMode: 'upload',
          clientKey: 'aw_tiktok_key_test_1',
          clientSecret: 'tt_secret_test_123456',
        }),
      });
      expect(ttUploadStart.status).toBe(200);
      const ttUploadJson = await ttUploadStart.json();
      expect(ttUploadJson.scopes).toEqual(['user.info.basic', 'video.upload']);
      expect(ttUploadJson.state.length).toBeLessThanOrEqual(256);

      // Missing state with provider error still surfaces provider error details cleanly
      const missingStateErr = await fetch(
        `http://127.0.0.1:${port}/api/oauth/tiktok/callback?error=non_sandbox_target&error_description=Tester+required`
      );
      expect(missingStateErr.status).toBe(400);
      const missingStateHtml = await missingStateErr.text();
      expect(missingStateHtml).toContain('non_sandbox_target');

      // Facebook Business Login start uses config_id without mixing return_scopes
      const fbBizStart = await fetch(`http://127.0.0.1:${port}/api/oauth/facebook/start`, {
        method: 'POST',
        headers: {
          ...authHeader,
          Origin: 'https://synapes-auto-tool-web-service.onrender.com',
          Host: 'synapes-auto-tool-web-service.onrender.com',
          'X-Forwarded-Proto': 'https',
        },
        body: JSON.stringify({
          userCode,
          appId: '123456789012345',
          appSecret: 'fb_secret_test_123456',
          scopeMode: 'pages',
        }),
      });
      expect(fbBizStart.status).toBe(200);
      const fbBizJson = await fbBizStart.json();
      expect(fbBizJson.usingBusinessConfig).toBe(true);
      expect(fbBizJson.authUrl).toContain('config_id=1122334455667788');
      expect(fbBizJson.authUrl).not.toContain('return_scopes=');

      // Facebook callback /me minimal-fields fallback + appsecret_proof support
      const realFetch = globalThis.fetch.bind(globalThis);
      const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.startsWith(`http://127.0.0.1:${port}`)) return realFetch(input, init);
        if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('code=fb_min_me_code')) {
          return new Response(JSON.stringify({ access_token: 'EAA_fb_min_me_token_1234567890123', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('graph.facebook.com/v21.0/oauth/access_token') && url.includes('fb_exchange_token=')) {
          return new Response(JSON.stringify({ access_token: 'EAA_fb_min_me_long_1234567890123', expires_in: 5184000 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('graph.facebook.com/v21.0/me/permissions')) {
          return new Response(JSON.stringify({ data: [{ permission: 'public_profile', status: 'granted' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('graph.facebook.com/v21.0/me/accounts')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('graph.facebook.com/v21.0/me') && url.includes('picture')) {
          return new Response(JSON.stringify({ error: { message: '(#100) picture field unavailable', code: 100 } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('graph.facebook.com/v21.0/me')) {
          expect(url).toContain('appsecret_proof=');
          return new Response(JSON.stringify({ id: 'fb_user_min_99', name: 'FB Minimal User' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      });

      try {
        const fbCb = await realFetch(
          `http://127.0.0.1:${port}/api/oauth/facebook/callback?state=${encodeURIComponent(fbBizJson.state)}&code=fb_min_me_code`
        );
        expect(fbCb.status).toBe(200);
        const flowRes = await realFetch(
          `http://127.0.0.1:${port}/api/oauth/flow-status?flowId=${encodeURIComponent(fbBizJson.flowId)}`,
          { headers: authHeader }
        );
        const flowData = await flowRes.json();
        expect(flowData.status).toBe('success');
        expect(flowData.channel?.channelId).toBe('fb_user_min_99');
        expect(flowData.channel?.channelName).toBe('FB Minimal User');
        expect(flowData.channel?.isPageToken).toBe(false);
      } finally {
        spy.mockRestore();
      }
    } finally {
      if (prevConfigId === undefined) delete process.env.META_LOGIN_CONFIG_ID;
      else process.env.META_LOGIN_CONFIG_ID = prevConfigId;
    }
  });

  it('9. Concurrent sealOAuthState calls preserve prior pending nonces on disk instead of wiping them', async () => {
    const startA = await fetch(`http://127.0.0.1:${port}/api/oauth/google/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        platform: 'youtube',
        userCode,
        clientId: 'client-a.apps.googleusercontent.com',
        clientSecret: 'secret-a-123456',
      }),
    });
    const jsonA = await startA.json();
    expect(startA.status).toBe(200);

    const startB = await fetch(`http://127.0.0.1:${port}/api/oauth/google/start`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        platform: 'youtube',
        userCode,
        clientId: 'client-b.apps.googleusercontent.com',
        clientSecret: 'secret-b-123456',
      }),
    });
    const jsonB = await startB.json();
    expect(startB.status).toBe(200);

    const pendingFile = path.join(isolatedDataDir, 'oauth_pending_states.json');
    expect(fs.existsSync(pendingFile)).toBe(true);
    const pendingMap = JSON.parse(fs.readFileSync(pendingFile, 'utf8')) as Record<string, { exp?: number; data?: string }>;
    const entries = Object.values(pendingMap);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(pendingMap[jsonA.flowId]).toBeTruthy();
    expect(pendingMap[jsonB.flowId]).toBeTruthy();
    expect(typeof pendingMap[jsonA.flowId]?.exp).toBe('number');
    expect(typeof pendingMap[jsonA.flowId]?.data).toBe('string');
  });
});
