import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http from 'node:http';
import dns from 'node:dns';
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
  const tmpDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'synapes-3slot-oauth-'));
  process.env.SYNAPES_DATA_DIR = tmpDir;
  return { isolatedDataDir: tmpDir, origDataDir: prev };
});

import {
  handleStudioApiRequest,
  issueServerAuthToken,
} from '../server/studioBackendEngine.mjs';

const SLOTS = {
  admin: { code: 'SNP_SLOT_ADMIN_01', ttHandle: '@admin_creator', fbPageId: 'pg_admin_1', fbPageName: 'Admin Studio Page' },
  client: { code: 'SNP_SLOT_CLIENT_02', ttHandle: '@client_brand', fbPageId: 'pg_client_2', fbPageName: 'Client Official Fanpage' },
  test: { code: 'SNP_SLOT_TEST_03', ttHandle: '@qa_test_slot', fbPageId: 'pg_test_3', fbPageName: 'QA Test Sandbox Page' },
};

describe('Multi-Account Social OAuth & 3-Slot Isolation (Admin + Client + Test Account)', () => {
  let server: http.Server;
  let port = 0;
  const origTtKey = process.env.TIKTOK_CLIENT_KEY;
  const origTtSecret = process.env.TIKTOK_CLIENT_SECRET;
  const origFbId = process.env.META_APP_ID;
  const origFbSecret = process.env.META_APP_SECRET;

  const authFor = (userCode: string) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${issueServerAuthToken(userCode)}`,
  });

  const cleanAllSlots = async () => {
    for (const slot of Object.values(SLOTS)) {
      const headers = authFor(slot.code);
      for (const pf of ['tiktok', 'facebook', 'youtube', 'drive']) {
        await fetch(`http://127.0.0.1:${port}/api/channels/disconnect`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ userCode: slot.code, platform: pf }),
        }).catch(() => {});
      }
    }
  };

  beforeAll(async () => {
    process.env.TIKTOK_CLIENT_KEY = 'sbaw_test_3slot_key_12345';
    process.env.TIKTOK_CLIENT_SECRET = 'test_3slot_tt_secret_987654321';
    process.env.META_APP_ID = '998877665544332';
    process.env.META_APP_SECRET = 'test_3slot_fb_secret_abcdef1234';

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
    await cleanAllSlots();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanAllSlots();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (origTtKey === undefined) delete process.env.TIKTOK_CLIENT_KEY;
    else process.env.TIKTOK_CLIENT_KEY = origTtKey;
    if (origTtSecret === undefined) delete process.env.TIKTOK_CLIENT_SECRET;
    else process.env.TIKTOK_CLIENT_SECRET = origTtSecret;
    if (origFbId === undefined) delete process.env.META_APP_ID;
    else process.env.META_APP_ID = origFbId;
    if (origFbSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = origFbSecret;
    if (origDataDir === undefined) delete process.env.SYNAPES_DATA_DIR;
    else process.env.SYNAPES_DATA_DIR = origDataDir;
    fs.rmSync(isolatedDataDir, { recursive: true, force: true });
  });

  it('1. TikTok OAuth 2.0 binds public @username + encrypted Access/Refresh tokens independently for Admin, Client & Test slots', async () => {
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('open.tiktokapis.com/v2/oauth/token/')) {
        const bodyStr = String(init?.body || '');
        const codeMatch = /code=([^&]+)/.exec(bodyStr);
        const tag = codeMatch ? decodeURIComponent(codeMatch[1]) : 'default';
        return new Response(
          JSON.stringify({
            access_token: `act.OAUTH_${tag}_ACCESS_TOKEN_1234567890`,
            refresh_token: `rft.OAUTH_${tag}_REFRESH_TOKEN_1234567890`,
            expires_in: 86400,
            open_id: `open_${tag}`,
            scope: 'user.info.basic,video.upload,video.publish',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('open.tiktokapis.com/v2/user/info/')) {
        const authHdr = String((init?.headers as Record<string, string>)?.Authorization || '');
        const tag = authHdr.includes('admin') ? 'Admin' : authHdr.includes('client') ? 'Client' : 'TestQA';
        return new Response(
          JSON.stringify({
            data: { user: { open_id: `open_${tag}`, display_name: `TikTok ${tag} Creator`, avatar_url: `https://example.com/${tag}.jpg` } },
            error: { code: 'ok', message: '' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    for (const [roleKey, slot] of Object.entries(SLOTS)) {
      const startRes = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
        method: 'POST',
        headers: authFor(slot.code),
        body: JSON.stringify({
          userCode: slot.code,
          tiktokUsername: slot.ttHandle,
          scopeMode: 'full',
        }),
      });
      expect(startRes.status).toBe(200);
      const startJson = await startRes.json();
      expect(startJson.success).toBe(true);
      expect(startJson.state).toBeTruthy();

      const cbRes = await fetch(
        `http://127.0.0.1:${port}/api/oauth/tiktok/callback?code=${encodeURIComponent(roleKey)}&state=${encodeURIComponent(startJson.state)}`
      );
      expect(cbRes.status).toBe(200);

      const statusRes = await fetch(`http://127.0.0.1:${port}/api/channels/status`, {
        headers: authFor(slot.code),
      });
      const statusJson = await statusRes.json();
      expect(statusJson.success).toBe(true);
      expect(statusJson.channels.tiktok.status).toBe('connected');
      expect(statusJson.channels.tiktok.handleOrUrl).toBe(slot.ttHandle);
      expect(statusJson.channels.tiktok.hasRefreshToken).toBe(true);
      expect(statusJson.channels.tiktok.encryptedAtRest).toBe(true);
    }
  });

  it('2. TikTok non_sandbox_target callback surfaces the exact @username for Target Users onboarding', async () => {
    const startRes = await fetch(`http://127.0.0.1:${port}/api/oauth/tiktok/start`, {
      method: 'POST',
      headers: authFor(SLOTS.test.code),
      body: JSON.stringify({
        userCode: SLOTS.test.code,
        tiktokUsername: '@unlisted_tester_99',
        scopeMode: 'full',
      }),
    });
    const startJson = await startRes.json();
    expect(startRes.status).toBe(200);

    const cbRes = await fetch(
      `http://127.0.0.1:${port}/api/oauth/tiktok/callback?error=non_sandbox_target&state=${encodeURIComponent(startJson.state)}`
    );
    expect(cbRes.status).toBe(400);
    const html = await cbRes.text();
    expect(html).toContain('@unlisted_tester_99');
    expect(html).toContain('Target Users');
  });

  it('3. Facebook Smart BYO Token binds isolated Fanpages per slot & explicitly marks isPageToken=false for basic user tokens', async () => {
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith(`http://127.0.0.1:${port}`)) {
        return realFetch(input, init);
      }
      if (url.includes('graph.facebook.com/v21.0/oauth/access_token')) {
        return new Response(JSON.stringify({ error: { message: 'Skip exchange for test token' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me?fields=id,name&access_token=')) {
        return new Response(JSON.stringify({ id: 'fb_user_basic', name: 'FB User Account' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com/v21.0/me/accounts')) {
        const tok = new URL(url).searchParams.get('access_token') || '';
        if (tok.includes('BASIC_ONLY')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const matchSlot = Object.values(SLOTS).find((s) => tok.includes(s.code)) || SLOTS.admin;
        return new Response(
          JSON.stringify({
            data: [
              { id: matchSlot.fbPageId, name: matchSlot.fbPageName, access_token: `EAAPageTok_${matchSlot.code}_1234567890`, fan_count: 1200 },
              { id: `${matchSlot.fbPageId}_alt`, name: `${matchSlot.fbPageName} Alt`, access_token: `EAAPageAlt_${matchSlot.code}_1234567890`, fan_count: 450 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('graph.facebook.com/v21.0/me?fields=id%2Cname%2Ccategory')) {
        return new Response(JSON.stringify({ id: 'fb_user_basic', name: 'FB User Account' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    // Connect Admin & Client Fanpages
    for (const slot of [SLOTS.admin, SLOTS.client]) {
      const connRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
        method: 'POST',
        headers: authFor(slot.code),
        body: JSON.stringify({
          userCode: slot.code,
          platform: 'facebook',
          oauthToken: `EAA_TOKEN_FOR_${slot.code}_1234567890`,
        }),
      });
      expect(connRes.status).toBe(200);
      const connJson = await connRes.json();
      expect(connJson.isPageToken).toBe(true);
      expect(connJson.channelId).toBe(slot.fbPageId);
      expect(connJson.managedPages).toHaveLength(2);
    }

    // Client switches to their Alt Fanpage without affecting Admin
    const switchRes = await fetch(`http://127.0.0.1:${port}/api/channels/facebook/select-page`, {
      method: 'POST',
      headers: authFor(SLOTS.client.code),
      body: JSON.stringify({ userCode: SLOTS.client.code, pageId: `${SLOTS.client.fbPageId}_alt` }),
    });
    expect(switchRes.status).toBe(200);

    const adminStatus = await (await fetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: authFor(SLOTS.admin.code) })).json();
    const clientStatus = await (await fetch(`http://127.0.0.1:${port}/api/channels/status`, { headers: authFor(SLOTS.client.code) })).json();
    expect(adminStatus.channels.facebook.channelId).toBe(SLOTS.admin.fbPageId);
    expect(clientStatus.channels.facebook.channelId).toBe(`${SLOTS.client.fbPageId}_alt`);

    // Test slot connects with a basic User Token (no pages) -> must explicitly set isPageToken: false
    const basicRes = await fetch(`http://127.0.0.1:${port}/api/channels/connect`, {
      method: 'POST',
      headers: authFor(SLOTS.test.code),
      body: JSON.stringify({
        userCode: SLOTS.test.code,
        platform: 'facebook',
        oauthToken: 'EAA_BASIC_ONLY_USER_TOKEN_1234567890',
      }),
    });
    expect(basicRes.status).toBe(200);
    const basicJson = await basicRes.json();
    expect(basicJson.isPageToken).toBe(false);
  });

  it('4. UserGuideView & SocialChannelsView include TikTok Sandbox, Facebook Admin/Live notes and @username input', () => {
    const guideSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/UserGuideView.tsx'), 'utf8');
    const channelsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SocialChannelsView.tsx'), 'utf8');

    expect(guideSrc).toContain('TikTok Sandbox');
    expect(guideSrc).toContain('Riêng tư (Private / Only Me)');
    expect(guideSrc).toContain('Hộp thư nháp (Inbox/Drafts)');
    expect(guideSrc).toContain('Quản trị viên (Admin)');
    expect(guideSrc).toContain('Meta Business Suite');

    expect(channelsSrc).toContain('data-testid="tiktok-oauth-username-input"');
    expect(channelsSrc).toContain('TikTok Sandbox');
    expect(channelsSrc).toContain('Quản trị viên (Admin)');
  });
});
