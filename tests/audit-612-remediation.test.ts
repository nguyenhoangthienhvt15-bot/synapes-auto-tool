import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleStudioApiRequest, issueServerAuthToken } from '../server/studioBackendEngine.mjs';
import { hashPasswordScrypt, verifyServerPasswordHash } from '../server/middleware/authSession.mjs';
import { validateTopicResearchPayload } from '../server/middleware/researchValidator.mjs';
import { buildStructuredLogEntry } from '../server/middleware/logger.mjs';
import { pruneExpiredDataFiles } from '../server/middleware/logRetention.mjs';
import { sanitizePayloadValue } from '../server/middleware/sanitizer.mjs';
import { getBrowserExportCapabilities } from '../src/utils/webCodecsMp4Exporter';

const ROOT = process.cwd();
let testServer: http.Server | null = null;

async function startTestServer(): Promise<number> {
  testServer = http.createServer(async (req, res) => {
    const handled = await handleStudioApiRequest(req, res);
    if (!handled) {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise<void>((resolve) => testServer!.listen(0, '127.0.0.1', () => resolve()));
  const addr = testServer.address() as { port: number };
  return addr.port;
}

afterEach(async () => {
  if (testServer) {
    await new Promise<void>((resolve) => testServer!.close(() => resolve()));
    testServer = null;
  }
});

describe('Audit 612 Comprehensive Security & Stability Remediation (P0 -> P3)', () => {
  it('P0-1: Blocks cross-origin state-changing POST requests (CSRF Origin Guard) with HTTP 403', async () => {
    const port = await startTestServer();
    const token = issueServerAuthToken('AUDIT_CSRF_01');
    const res = await fetch(`http://127.0.0.1:${port}/api/render-jobs/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: 'https://attacker.evil.example',
      },
      body: JSON.stringify({ prompt: 'CSRF test' }),
    });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe('CSRF_ORIGIN_BLOCKED');
  });

  it('P0-2: Enforces pre-body auth & <=16MB cap on publish-youtube/facebook/tiktok (prevents 65MB OOM DoS)', async () => {
    const port = await startTestServer();
    for (const ep of ['/api/channels/publish-youtube', '/api/channels/publish-facebook', '/api/channels/publish-tiktok']) {
      const unauth = await fetch(`http://127.0.0.1:${port}${ep}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'No auth' }),
      });
      expect(unauth.status).toBe(401);
    }

    const socialSrc = fs.readFileSync(path.join(ROOT, 'server/routes/socialDriveRoutes.mjs'), 'utf8');
    expect(socialSrc).not.toContain('65 * 1024 * 1024');
    expect(socialSrc).toContain('MAX_MEDIA_JSON_BYTES');
    expect(socialSrc).toContain('MAX_CONCURRENT_MEDIA_UPLOADS');
  });

  it('P0-3: Moves plaintext Gemini key & signature cache out of localStorage and masks ID in local registrations', () => {
    const clonerSrc = fs.readFileSync(path.join(ROOT, 'src/components/VideoClonerView.tsx'), 'utf8');
    expect(clonerSrc).toContain("sessionStorage.getItem('synapes_custom_gemini_key')");
    expect(clonerSrc).not.toContain("localStorage.setItem('synapes_custom_gemini_key'");

    const regModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/RegisterModal.tsx'), 'utf8');
    expect(regModalSrc).toContain('sessionStorage.setItem(`synapes_user_signature_');
    expect(regModalSrc).not.toContain('localStorage.setItem(`synapes_user_signature_');

    const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/services/googleSheetService.ts'), 'utf8');
    expect(sheetSrc).toContain('sanitizedLocalRegistrations');
    expect(sheetSrc).toContain('signatureImage: undefined');
  });

  it('P0-4 & P1: Hardens server.js (64MB LRU cache, async IO, tightened CSP, graceful crash exit, no dev bypass) & MV3 600k PBKDF2', () => {
    const serverJs = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    expect(serverJs).toContain('MAX_FILE_CACHE_BYTES = 64 * 1024 * 1024');
    expect(serverJs).toContain('fs.promises.stat');
    expect(serverJs).toContain("handleGracefulShutdown('uncaughtException', 1)");
    expect(serverJs).not.toContain('synapes_dev_bypass');
    expect(serverJs).not.toContain('bypass_anti_tamper');
    expect(serverJs).not.toContain("connect-src 'self' blob: data: https: wss:");

    const mv3Crypto = fs.readFileSync(path.join(ROOT, 'extension-mv3/vault-crypto.js'), 'utf8');
    expect(mv3Crypto).toContain('PBKDF2_ITERATIONS = 600000');
    expect(mv3Crypto).toContain('MIN_PASSPHRASE_LENGTH = 12');

    const socialSrc = fs.readFileSync(path.join(ROOT, 'server/routes/socialDriveRoutes.mjs'), 'utf8');
    expect(socialSrc).not.toMatch(/catch\s*\([^)]*\)\s*\{\s*\}/);
  });

  it('P2: authSession scrypt + researchValidator blocks Unsplash/placeholder & requirements.txt is pinned', () => {
    const hash = hashPasswordScrypt('StrongPass!2026');
    expect(verifyServerPasswordHash('U1', 'StrongPass!2026', hash).valid).toBe(true);
    expect(verifyServerPasswordHash('U1', 'WrongPass', hash).valid).toBe(false);

    const validated = validateTopicResearchPayload({
      query: 'AI Robotics 2026',
      news: [{ title: 'AI News', url: 'https://news.google.com/1', source: 'Reuters' }],
      headlines: [],
      visuals: [
        { title: 'Bad', url: 'https://images.unsplash.com/photo-123' },
        { title: 'Good', url: 'https://upload.wikimedia.org/robot.jpg', provenance: 'wikimedia_commons' },
      ],
      videos: [],
    });
    expect(validated.provenanceVerified).toBe(true);
    expect(validated.visuals).toHaveLength(1);
    expect(validated.visuals[0].url).toContain('wikimedia.org');

    const reqs = fs.readFileSync(path.join(ROOT, 'services/swarm-agent/requirements.txt'), 'utf8');
    expect(reqs).not.toContain('>=');
    expect(reqs).toContain('fastapi==');
  });

  it('P3: Structured JSON logger & TTL logRetention prune expired and excess files safely', async () => {
    const entry = buildStructuredLogEntry('info', 'audit.check', { requestId: 'abc123', status: 200 });
    expect(entry.level).toBe('info');
    expect(entry.event).toBe('audit.check');
    expect(entry.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapes-retention-'));
    try {
      const oldFile = path.join(tmpDir, 'old.json');
      const new1 = path.join(tmpDir, 'new1.json');
      const new2 = path.join(tmpDir, 'new2.json');
      fs.writeFileSync(oldFile, '{}');
      fs.writeFileSync(new1, '{}');
      fs.writeFileSync(new2, '{}');
      const pastDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      fs.utimesSync(oldFile, pastDate, pastDate);

      const res = await pruneExpiredDataFiles(tmpDir, { maxAgeDays: 30, maxFiles: 1 });
      expect(res.scanned).toBe(3);
      expect(res.deleted).toBe(2);
      expect(fs.existsSync(oldFile)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('ID 08, 11, 19: Moves password cache out of localStorage, hardens XSS sanitizer & exposes WebCodecs diagnostics', () => {
    const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/services/googleSheetService.ts'), 'utf8');
    expect(sheetSrc).not.toContain('localStorage.setItem(CUSTOM_PASSWORDS_KEY');
    expect(sheetSrc).not.toContain('localStorage.setItem(TEMP_RESET_PASSWORDS_KEY');
    expect(sheetSrc).toContain('sessionStorage.setItem(CUSTOM_PASSWORDS_KEY');
    expect(sheetSrc).toContain('sessionStorage.setItem(TEMP_RESET_PASSWORDS_KEY');

    expect(sanitizePayloadValue('<svg onload="alert(1)"><circle/></svg>')).toBe('');
    expect(sanitizePayloadValue('<iframe srcdoc="<b>x</b>"></iframe>')).toBe('');
    expect(String(sanitizePayloadValue('java\tscript:alert(1)'))).not.toMatch(/javascript:/i);
    expect(String(sanitizePayloadValue('data:text/html,<script>1</script>'))).toContain('data:blocked');
    const validImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    expect(sanitizePayloadValue(validImg)).toBe(validImg);

    const caps = getBrowserExportCapabilities();
    expect(caps.webCodecs).toBe(false);
    expect(caps.recommendedMode).toBe('unsupported');
    expect(caps.warningMessage).toContain('WebCodecs');
  });
});
