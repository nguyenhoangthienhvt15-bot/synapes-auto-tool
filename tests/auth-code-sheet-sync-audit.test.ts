import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import crypto from 'node:crypto';

const { isolatedDataDir, origDataDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require('node:path') as typeof import('node:path');
  const prev = process.env.SYNAPES_DATA_DIR;
  const tmpDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'synapes-auth-sync-audit-'));
  process.env.SYNAPES_DATA_DIR = tmpDir;
  return { isolatedDataDir: tmpDir, origDataDir: prev };
});

import {
  handleStudioApiRequest,
  computeServerPasswordHash,
  _getPendingForgotOtpForTest,
  _getSyncSecretForTest,
} from '../server/studioBackendEngine.mjs';
import {
  generateUserCode,
  generateUserPassword,
  approveStoredRegistration,
  parseUsersSheetGvizResponse,
  cacheSheetRows,
} from '../src/services/googleSheetService';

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

interface JsonResponsePayload {
  success?: boolean;
  valid?: boolean;
  matched?: boolean;
  verified?: boolean;
  upserted?: number;
  authToken?: string;
  user?: Record<string, unknown>;
  [key: string]: unknown;
}

async function requestJson(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: JsonResponsePayload; text: string }> {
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
          let json: JsonResponsePayload;
          try {
            json = text ? (JSON.parse(text) as JsonResponsePayload) : {};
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

describe('Auth, Code/Password Generation & Web-Sheet Bidirectional Sync Audit', () => {
  let server: http.Server;
  let port = 0;
  const origLocalStorage = globalThis.localStorage;
  const origSessionStorage = globalThis.sessionStorage;
  const origGasUrl = process.env.APPS_SCRIPT_WEBHOOK_URL;
  const syncSecret = _getSyncSecretForTest() || process.env.SYNAPES_SYNC_SECRET || process.env.WEBHOOK_SECRET || '';

  beforeAll(async () => {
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
    if (origGasUrl === undefined) {
      delete process.env.APPS_SCRIPT_WEBHOOK_URL;
    } else {
      process.env.APPS_SCRIPT_WEBHOOK_URL = origGasUrl;
    }
    if (origDataDir === undefined) {
      delete process.env.SYNAPES_DATA_DIR;
    } else {
      process.env.SYNAPES_DATA_DIR = origDataDir;
    }
    if (fs.existsSync(isolatedDataDir)) {
      fs.rmSync(isolatedDataDir, { recursive: true, force: true });
    }
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (origGasUrl === undefined) {
      delete process.env.APPS_SCRIPT_WEBHOOK_URL;
    } else {
      process.env.APPS_SCRIPT_WEBHOOK_URL = origGasUrl;
    }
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

  it('1. Code generation uses GMT+7 matching Google Apps Script & avoids Sheet collisions; Password uses strong length', () => {
    // 2026-12-01T18:30:00Z is 2026-12-02 01:30 in GMT+7 (Vietnam)
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T18:30:00.000Z'));

    // Mock timezone offset to UTC by stubbing a UTC clock check via explicit instant:
    // Even on a UTC host (00:00-06:59 UTC+0 -> already next day in GMT+7), code MUST be SNP_261202...
    const gmt7Code = generateUserCode('1995-05-15');
    expect(gmt7Code).toBe('SNP_2612021505');

    // Strong generated password: SNP_ + 4 digits + 4 letters (12 chars)
    const generatedPass = generateUserPassword();
    expect(generatedPass).toMatch(/^SNP_\d{4}[A-Z]{4}$/);

    // Collision check against cached Google Sheet rows (not only localStorage)
    cacheSheetRows([
      {
        code: 'SNP_2612021505',
        clientName: 'Existing Sheet User',
        registeredGmail: 'existing@example.com',
        currentTempPassword: 'SNP_1111AAAA',
        lastIssuedTime: '02/12/2026',
        accountStatus: 'never_changed',
        engineerNotes: 'On Sheet',
      },
    ]);

    localStorage.setItem(
      'synapes_user_registrations',
      JSON.stringify([
        {
          id: 'reg_collision_1',
          fullName: 'New User Same Birthday',
          dob: '15/05/1995',
          gender: 'Nam',
          email: 'newuser@example.com',
          phone: '0901234567',
          address: 'HCM',
          contractCategory: 'personal',
          totalAmount: 2550000,
          depositAmount: 0,
          isApproved: false,
          status: 'pending',
          registeredAt: '02/12/2026',
        },
      ])
    );

    const approval = approveStoredRegistration('reg_collision_1', 1);
    expect(approval.success).toBe(true);
    expect(approval.code).toBe('SNP_2612021505_2');
  });

  it('2. parseUsersSheetGvizResponse never treats placeholder "(Chờ bàn giao)" deposit rows as loggable accounts', () => {
    const mockGviz = {
      table: {
        rows: [
          {
            c: [
              { v: 1 },
              { v: '01/12/2026' },
              { v: 'Nguyễn Văn Đặt Cọc' },
              { v: '079099001122' },
              { v: '15/05/1995' },
              { v: 'Nam' },
              { v: 'deposit@example.com' },
              { v: '0901112233' },
              { v: 'HCM' },
              { v: 'Hợp đồng cá nhân hóa' },
              { v: 'Đặt cọc 1.250k' },
              { v: '1.250.000 VNĐ' },
              { v: '2.550.000 VNĐ' },
              { v: '5 ngày' },
              { v: true },
              { v: '(Chờ bàn giao)' },
              { v: '(Chờ bàn giao)' },
              { v: false },
              { v: '✅ ĐÃ GỬI MAIL ĐẶT CỌC' },
              { v: 'Chờ duyệt cột 18' },
            ],
          },
        ],
      },
    };

    const parsed = parseUsersSheetGvizResponse(mockGviz);
    expect(parsed.registrations).toHaveLength(1);
    expect(parsed.approvedRows).toHaveLength(0);
  });

  it('3. Server relays password changes & OTP resets to Apps Script with syncSecret and prevents stale Sheet downgrade after 24h', async () => {
    const syncCode = 'SNP_SYNC_AUDIT_01';
    const regFile = path.join(isolatedDataDir, 'registrations.json');
    const prevRegRaw = fs.existsSync(regFile) ? fs.readFileSync(regFile, 'utf8') : null;

    process.env.APPS_SCRIPT_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbTestAuditExec12345/exec';
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '142.250.190.14', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const gasPosts: Array<{ url: string; method: string; body: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      gasPosts.push({ url, method: String(init?.method || 'GET'), body: String(init?.body || '') });
      return new Response(JSON.stringify({ status: 'success', action: 'change_password' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      // Seed initial account via sheet-sync (never_changed with default pass)
      const defaultHash = computeServerPasswordHash(syncCode, 'SNP_9999ABCD');
      const syncSeedRes = await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        {
          syncSecret,
          accounts: [
            {
              code: syncCode,
              clientName: 'Sync Audit User',
              registeredGmail: 'syncaudit@example.com',
              passwordHash: defaultHash,
              accountStatus: 'never_changed',
              isDefaultPassword: true,
              phoneVerifyHash: '',
            },
          ],
        },
        { 'X-Synapes-Sync-Secret': syncSecret }
      );
      expect(syncSeedRes.status).toBe(200);
      expect(syncSeedRes.json.upserted).toBeGreaterThanOrEqual(1);

      // Seed matching registration entry on disk
      fs.mkdirSync(path.dirname(regFile), { recursive: true });
      fs.writeFileSync(
        regFile,
        JSON.stringify(
          [
            {
              fullName: 'Sync Audit User',
              email: 'syncaudit@example.com',
              phone: '0912345999',
              assignedCode: syncCode,
              assignedPassword: 'SNP_9999ABCD',
            },
          ],
          null,
          2
        ),
        'utf8'
      );

      // Change password via /api/auth/change-password
      const loginInitial = await requestJson(port, 'POST', '/api/auth/login', {
        code: syncCode,
        password: 'SNP_9999ABCD',
      });
      expect(loginInitial.status).toBe(200);
      expect(loginInitial.json.authToken).toBeTruthy();

      const changeRes = await requestJson(
        port,
        'POST',
        '/api/auth/change-password',
        {
          code: syncCode,
          newPassword: 'BrandNewCustomPass#2026',
          email: 'syncaudit@example.com',
          fullName: 'Sync Audit User',
        },
        { Authorization: `Bearer ${String(loginInitial.json.authToken)}` }
      );
      expect(changeRes.status).toBe(200);

      // Verify backend pushed change_password + syncSecret + BCRYPT$ to GAS webhook via POST (not plaintext!)
      await new Promise((r) => setTimeout(r, 40));
      const gasPush = gasPosts.find((p) => p.url.includes('script.google.com/macros/s/'));
      expect(gasPush).toBeDefined();
      expect(gasPush!.method).toBe('POST');
      expect(gasPush!.body).not.toContain('BrandNewCustomPass#2026');
      expect(gasPush!.body).toContain('BCRYPT$');
      const pushedObj = JSON.parse(gasPush!.body) as Record<string, unknown>;
      expect(pushedObj.action).toBe('change_password');
      expect(pushedObj.syncSecret).toBeTruthy();

      // Now reset via OTP and confirm registrations.json & GAS sync also update
      const otpReq = await requestJson(port, 'POST', '/api/auth/forgot-password', {
        step: 'request_otp',
        email: 'syncaudit@example.com',
        phone: '0912345999',
      });
      expect(otpReq.json.matched).toBe(true);
      const realOtp = _getPendingForgotOtpForTest('syncaudit@example.com');
      expect(realOtp).toMatch(/^\d{6}$/);

      const otpVerify = await requestJson(port, 'POST', '/api/auth/forgot-password', {
        step: 'verify_otp',
        email: 'syncaudit@example.com',
        phone: '0912345999',
        otp: realOtp,
        newPassword: 'OtpRecoveredPass#2026',
      });
      expect(otpVerify.status).toBe(200);
      expect(otpVerify.json.verified).toBe(true);

      const updatedRegs = JSON.parse(fs.readFileSync(regFile, 'utf8')) as Array<Record<string, unknown>>;
      expect(String(updatedRegs[0].assignedPassword)).toContain('Đã đổi mật khẩu [🔒 scrypt$v1$');

      // Simulate stale Sheet cron sync >24h later pushing old 'never_changed' default pass
      const staleDateHeader = new Date(Date.now() + 48 * 3600 * 1000).getTime();
      const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(staleDateHeader);
      await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        {
          syncSecret,
          accounts: [
            {
              code: syncCode,
              clientName: 'Sync Audit User',
              registeredGmail: 'syncaudit@example.com',
              passwordHash: defaultHash,
              accountStatus: 'never_changed',
              isDefaultPassword: true,
            },
          ],
        },
        { 'X-Synapes-Sync-Secret': syncSecret }
      );
      dateSpy.mockRestore();

      // New OTP password MUST STILL WORK and old default password MUST STILL FAIL
      const oldPassAfterSync = await requestJson(port, 'POST', '/api/auth/login', {
        code: syncCode,
        password: 'SNP_9999ABCD',
      });
      expect(oldPassAfterSync.status).toBe(401);

      const newPassAfterSync = await requestJson(port, 'POST', '/api/auth/login', {
        code: syncCode,
        password: 'OtpRecoveredPass#2026',
      });
      expect(newPassAfterSync.status).toBe(200);
    } finally {
      lookupSpy.mockRestore();
      if (prevRegRaw !== null) fs.writeFileSync(regFile, prevRegRaw, 'utf8');
      else if (fs.existsSync(regFile)) fs.rmSync(regFile, { force: true });
    }
  });

  it('4. GAS verify_login fallback uses POST (no syncSecret in URL) and syncs phoneVerifyHash for forgot-password OTP', async () => {
    const gasCode = 'SNP_GAS_USER_99';
    const gasEmail = 'gasuser99@example.com';
    const gasPhone = '0988776655';
    const cryptoMod = await import('node:crypto');
    const phoneHash = cryptoMod
      .createHash('sha256')
      .update(`SYNAPES_PHONE_V1::${gasEmail}::${gasPhone.slice(-9)}`)
      .digest('hex')
      .toUpperCase();

    process.env.APPS_SCRIPT_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbVerifyLoginExec99/exec';
    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '142.250.190.14', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const verifyCalls: Array<{ url: string; method: string; body: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      verifyCalls.push({ url, method: String(init?.method || 'GET'), body: String(init?.body || '') });
      return new Response(
        JSON.stringify({
          status: 'success',
          action: 'verify_login',
          valid: true,
          user: {
            code: gasCode,
            name: 'GAS Verified User',
            email: gasEmail,
            isDefaultPassword: true,
            planTier: 'enterprise',
            phoneVerifyHash: phoneHash,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const loginRes = await requestJson(port, 'POST', '/api/auth/login', {
        code: gasCode,
        password: 'SNP_5678WXYZ',
      });
      expect(loginRes.status).toBe(200);
      expect(verifyCalls.length).toBeGreaterThanOrEqual(1);
      expect(verifyCalls[0].method).toBe('POST');
      expect(verifyCalls[0].url).not.toContain('syncSecret=');

      // Must support phoneVerifyHash lookup in forgot-password right after GAS verify_login
      const forgotReq = await requestJson(port, 'POST', '/api/auth/forgot-password', {
        step: 'request_otp',
        email: gasEmail,
        phone: gasPhone,
      });
      expect(forgotReq.status).toBe(200);
      expect(forgotReq.json.matched).toBe(true);
    } finally {
      lookupSpy.mockRestore();
    }
  });

  it('5. App.tsx prevents Auth Split-Brain on HTTP 401/429 & Code.js includes phoneVerifyHash in verify_login and retry queue', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'App.tsx'), 'utf8');
    const codeJsSrc = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script', 'Code.js'), 'utf8');

    // App.tsx must return false on authoritative 400/401/403/429 rejection instead of falling through to local cache
    expect(appSrc).toMatch(/serverAuthRes\.status\s*===\s*401\s*\|\|\s*serverAuthRes\.status\s*===\s*403\s*\|\|\s*serverAuthRes\.status\s*===\s*429/);

    // Code.js handleVerifyLoginWebhook returns phoneVerifyHash & stronger default password length (4+4)
    expect(codeJsSrc).toMatch(/handleVerifyLoginWebhook[\s\S]*phoneVerifyHash:\s*acc\.phoneVerifyHash/);
    expect(codeJsSrc).toContain('PENDING_AUTH_SYNC');
    expect(codeJsSrc).toMatch(/for\s*\(\s*var c = 0;\s*c < 4;\s*c\+\+\s*\)/);
  });

  it('6. Accepts SYNAPES_SYNC_SECRET alongside WEBHOOK_SECRET, persists discovered gasWebhookUrl, and exposes non-PII /api/auth/sync-status', async () => {
    const prevSynSecret = process.env.SYNAPES_SYNC_SECRET;
    const prevWhSecret = process.env.WEBHOOK_SECRET;
    const prevGasUrl = process.env.APPS_SCRIPT_WEBHOOK_URL;
    const codeJsSrc = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script', 'Code.js'), 'utf8');

    const testSynSecret = 'RenderSynapesSyncSecret_9876543210_ABCDEF';
    const testWhSecret = 'RenderSeparateWebhookSecret_1234567890_XYZ';
    const discoveredGasUrl = 'https://script.google.com/macros/s/AKfycbAutoDiscoveredExec777/exec';
    const syncUserCode = 'SNP_DUAL_SECRET_77';

    process.env.SYNAPES_SYNC_SECRET = testSynSecret;
    process.env.WEBHOOK_SECRET = testWhSecret;
    delete process.env.APPS_SCRIPT_WEBHOOK_URL;

    const lookupSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '142.250.190.14', family: 4 }] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const gasFallbackCalls: Array<{ url: string; method: string; body: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      gasFallbackCalls.push({ url, method: String(init?.method || 'GET'), body: String(init?.body || '') });
      return new Response(
        JSON.stringify({
          status: 'success',
          action: 'verify_login',
          valid: true,
          user: {
            code: 'SNP_DISCOVERED_88',
            name: 'Discovered GAS User',
            email: 'discovered88@example.com',
            isDefaultPassword: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      // Simulate Render scenario where SYNAPES_SYNC_SECRET != WEBHOOK_SECRET
      const syncViaSynapesSecret = await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        {
          source: 'manual_menu_sync',
          gasWebhookUrl: discoveredGasUrl,
          accounts: [
            {
              code: syncUserCode,
              clientName: 'Dual Secret User',
              registeredGmail: 'dualsecret@example.com',
              passwordHash: computeServerPasswordHash(syncUserCode, 'SNP_4321WXYZ'),
              accountStatus: 'temp_password_active',
              isDefaultPassword: true,
            },
          ],
        },
        { 'X-Synapes-Sync-Secret': testSynSecret }
      );
      expect(syncViaSynapesSecret.status).toBe(200);
      expect(syncViaSynapesSecret.json.hasGasWebhookUrl).toBe(true);

      // Legacy WEBHOOK_SECRET must ALSO still work
      const syncViaWebhookSecret = await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        { source: 'webhook_legacy', accounts: [] },
        { 'X-Synapes-Sync-Secret': testWhSecret }
      );
      expect(syncViaWebhookSecret.status).toBe(200);

      // Invalid secret must still return 403
      const badSync = await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        { accounts: [] },
        { 'X-Synapes-Sync-Secret': 'wrong-secret-0000' }
      );
      expect(badSync.status).toBe(403);

      // /api/auth/sync-status must report operational metadata WITHOUT leaking secrets or PII
      const statusRes = await requestJson(port, 'GET', '/api/auth/sync-status');
      expect(statusRes.status).toBe(200);
      expect(statusRes.json.accountCount).toBeGreaterThanOrEqual(1);
      expect(statusRes.json.hasGasWebhookUrl).toBe(true);
      expect(statusRes.json.hasSynapesSyncSecretEnv).toBe(true);
      expect(statusRes.json.hasWebhookSecretEnv).toBe(true);
      expect(statusRes.text).not.toContain(testSynSecret);
      expect(statusRes.text).not.toContain('dualsecret@example.com');
      expect(statusRes.text).not.toContain(syncUserCode);

      // Even without APPS_SCRIPT_WEBHOOK_URL env var, login fallback must use auto-discovered gasWebhookUrl
      const discoveredLogin = await requestJson(port, 'POST', '/api/auth/login', {
        code: 'SNP_DISCOVERED_88',
        password: 'SNP_2468ABCD',
      });
      expect(discoveredLogin.status).toBe(200);
      expect(gasFallbackCalls.some((c) => c.url === discoveredGasUrl)).toBe(true);

      // Code.js must expose syncToWebApp in menu & pass isReset=true on plaintext edits
      expect(codeJsSrc).toContain('"syncToWebApp"');
      expect(codeJsSrc).toContain('syncAuthDirectoryWithDetails_');
      expect(codeJsSrc).toContain('CHƯA ĐỒNG BỘ ĐƯỢC TÀI KHOẢN LÊN WEBAPP');
      expect(codeJsSrc).toContain('isRegistrationFlow');

      // Legacy V1 phoneVerifyHash (unsalted SHA-256 from old Sheet sync) must work through both request_otp AND verify_otp
      const v1Email = 'legacy_v1_otp@example.com';
      const v1Phone = '0912345678';
      const v1Tail = v1Phone.slice(-9);
      const legacyPhoneHashV1 = crypto
        .createHash('sha256')
        .update(`SYNAPES_PHONE_V1::${v1Email}::${v1Tail}`)
        .digest('hex')
        .toUpperCase();

      const v1SyncRes = await requestJson(
        port,
        'POST',
        '/api/auth/sheet-sync',
        {
          source: 'legacy_v1_audit',
          accounts: [
            {
              code: 'SNP_V1_LEGACY',
              clientName: 'Legacy V1 User',
              registeredGmail: v1Email,
              phoneVerifyHash: legacyPhoneHashV1,
              passwordHash: computeServerPasswordHash('SNP_V1_LEGACY', 'LegacyInit!123'),
              accountStatus: 'approved',
            },
          ],
        },
        { 'X-Synapes-Sync-Secret': testSynSecret }
      );
      expect(v1SyncRes.status).toBe(200);

      const v1OtpReq = await requestJson(port, 'POST', '/api/auth/forgot-password', {
        step: 'request_otp',
        email: v1Email,
        phone: v1Phone,
      });
      expect(v1OtpReq.status).toBe(200);
      expect(v1OtpReq.json.matched).toBe(true);
      const v1Otp = _getPendingForgotOtpForTest(v1Email);
      expect(v1Otp).toMatch(/^\d{6}$/);

      const v1OtpVerify = await requestJson(port, 'POST', '/api/auth/forgot-password', {
        step: 'verify_otp',
        email: v1Email,
        phone: v1Phone,
        otp: v1Otp,
        newPassword: 'UpgradedV2Password!2026',
      });
      expect(v1OtpVerify.status).toBe(200);
      expect(v1OtpVerify.json.verified).toBe(true);
    } finally {
      lookupSpy.mockRestore();
      if (prevSynSecret === undefined) delete process.env.SYNAPES_SYNC_SECRET;
      else process.env.SYNAPES_SYNC_SECRET = prevSynSecret;
      if (prevWhSecret === undefined) delete process.env.WEBHOOK_SECRET;
      else process.env.WEBHOOK_SECRET = prevWhSecret;
      if (prevGasUrl === undefined) delete process.env.APPS_SCRIPT_WEBHOOK_URL;
      else process.env.APPS_SCRIPT_WEBHOOK_URL = prevGasUrl;
    }
  });
});
