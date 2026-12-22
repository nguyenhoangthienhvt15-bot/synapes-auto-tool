import './server/loadEnv.mjs';
import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { handleStudioApiRequest, IP_BLACKLIST, getTrustedClientIp, initPersistentVaultOnBoot, resolveDataDir, runDueScheduledPublishes } from './server/studioBackendEngine.mjs';
import { flushPgVaultMirrorQueue, getPgVaultStatus } from './server/dbVaultStore.mjs';
import { logStructured, createRequestId } from './server/middleware/logger.mjs';
import { pruneExpiredDataFiles } from './server/middleware/logRetention.mjs';

const gzipAsync = promisify(zlib.gzip);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.join(__dirname, 'dist');

const PORT = parseInt(process.env.PORT || '10000', 10);
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.txt',
  '.map',
]);

// High-speed in-memory buffer cache for static assets (< 5MB per file, bounded to 64MB total RAM)
const fileCache = new Map();
const MAX_FILE_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_FILE_CACHE_ENTRIES = 200;
let fileCacheTotalBytes = 0;

function evictFileCacheForBudget(incomingBytes) {
  while (
    fileCache.size >= MAX_FILE_CACHE_ENTRIES ||
    (fileCacheTotalBytes + incomingBytes > MAX_FILE_CACHE_BYTES && fileCache.size > 0)
  ) {
    const oldestKey = fileCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = fileCache.get(oldestKey);
    fileCache.delete(oldestKey);
    if (evicted?.totalBytes) {
      fileCacheTotalBytes = Math.max(0, fileCacheTotalBytes - evicted.totalBytes);
    }
  }
}

function storeInFileCache(cacheKey, item) {
  const existing = fileCache.get(cacheKey);
  if (existing?.totalBytes) {
    fileCacheTotalBytes = Math.max(0, fileCacheTotalBytes - existing.totalBytes);
    fileCache.delete(cacheKey);
  }
  evictFileCacheForBudget(item.totalBytes);
  if (fileCacheTotalBytes + item.totalBytes <= MAX_FILE_CACHE_BYTES) {
    fileCache.set(cacheKey, item);
    fileCacheTotalBytes += item.totalBytes;
  }
}

function getCachedFile(filePath, ext) {
  try {
    const stat = fs.statSync(filePath);
    const cacheKey = `${filePath}:${stat.mtimeMs}`;
    const cached = fileCache.get(cacheKey);
    if (cached) {
      fileCache.delete(cacheKey);
      fileCache.set(cacheKey, cached);
      return cached;
    }

    // Read and pre-compress if within 5MB
    if (stat.size <= 5 * 1024 * 1024) {
      const buffer = fs.readFileSync(filePath);
      const isCompressible = COMPRESSIBLE_EXTS.has(ext);
      const gzipBuffer = isCompressible ? zlib.gzipSync(buffer, { level: 6 }) : null;
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      const item = {
        buffer,
        gzipBuffer,
        size: stat.size,
        totalBytes: buffer.length + (gzipBuffer ? gzipBuffer.length : 0),
        etag,
        mtime: stat.mtimeMs,
      };
      storeInFileCache(cacheKey, item);
      return item;
    }
    return null;
  } catch {
    return null;
  }
}

async function getCachedFileAsync(filePath, ext, stat) {
  try {
    const fileStat = stat || (await fs.promises.stat(filePath));
    const cacheKey = `${filePath}:${fileStat.mtimeMs}`;
    const cached = fileCache.get(cacheKey);
    if (cached) {
      fileCache.delete(cacheKey);
      fileCache.set(cacheKey, cached);
      return cached;
    }

    if (fileStat.size <= 5 * 1024 * 1024) {
      const buffer = await fs.promises.readFile(filePath);
      const isCompressible = COMPRESSIBLE_EXTS.has(ext);
      const gzipBuffer = isCompressible ? await gzipAsync(buffer, { level: 6 }) : null;
      const etag = `"${fileStat.size.toString(16)}-${Math.floor(fileStat.mtimeMs).toString(16)}"`;
      const item = {
        buffer,
        gzipBuffer,
        size: fileStat.size,
        totalBytes: buffer.length + (gzipBuffer ? gzipBuffer.length : 0),
        etag,
        mtime: fileStat.mtimeMs,
      };
      storeInFileCache(cacheKey, item);
      return item;
    }
    return null;
  } catch {
    return null;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLockoutHtml(clientIp, bannedUntilIso, cspNonce = '') {
  const safeIp = escapeHtml(clientIp);
  const safeUntil = escapeHtml(bannedUntilIso);
  const safeNonce = escapeHtml(cspNonce);
  const incidentCode = `SEC-SRV-${Date.now().toString(36).toUpperCase()}`;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>403 Forbidden - Giới Hạn Truy Cập An Ninh | SYNAPES STUDIO</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #09090b;
      color: #f4f4f5;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      text-align: center;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9999px;
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #a1a1aa;
      margin-bottom: 20px;
      letter-spacing: 0.04em;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #ef4444;
      display: inline-block;
    }
    h1 {
      font-size: 20px;
      font-weight: 600;
      margin-bottom: 10px;
      color: #f4f4f5;
      letter-spacing: -0.01em;
    }
    p.desc {
      color: #a1a1aa;
      max-width: 480px;
      font-size: 13px;
      line-height: 1.6;
      margin-bottom: 24px;
    }
    .card {
      background: #121214;
      border: 1px solid #27272a;
      border-radius: 10px;
      padding: 18px 20px;
      max-width: 390px;
      width: 100%;
      text-align: left;
    }
    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .card-title {
      font-size: 11px;
      font-weight: 600;
      color: #d4d4d8;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-family: ui-monospace, monospace;
    }
    .card-tag {
      font-size: 10px;
      color: #71717a;
      font-family: ui-monospace, monospace;
    }
    .card-desc {
      font-size: 12px;
      color: #71717a;
      line-height: 1.4;
      margin-bottom: 12px;
    }
    .form-row {
      display: flex;
      gap: 8px;
    }
    input[type="password"] {
      flex: 1;
      background: #09090b;
      border: 1px solid #3f3f46;
      color: #f4f4f5;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 13px;
      font-family: ui-monospace, monospace;
      outline: none;
    }
    button {
      background: #f4f4f5;
      color: #09090b;
      border: none;
      padding: 8px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s ease;
    }
    button:hover {
      background: #e4e4e7;
    }
    .feedback {
      display: none;
      font-size: 12px;
      margin-top: 10px;
      line-height: 1.4;
    }
    .footer {
      margin-top: 24px;
      font-size: 11px;
      color: #71717a;
      font-family: ui-monospace, monospace;
      line-height: 1.6;
    }
    .footer a {
      color: #a1a1aa;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="badge">
    <span class="dot"></span>
    AN NINH MÁY CHỦ • TRUY CẬP BỊ HẠN CHẾ (403)
  </div>

  <h1>GIỚI HẠN TRUY CẬP HỆ THỐNG</h1>
  <p class="desc">
    Địa chỉ IP của bạn (<code style="color:#e4e4e7;">${safeIp}</code>) đã được ghi nhận vào danh sách kiểm soát tạm thời do có thao tác can thiệp an ninh hoặc Developer Tools.
  </p>

  <div class="card">
    <div class="card-head">
      <span class="card-title">Xác Thực Kỹ Sư Trưởng</span>
      <span class="card-tag">Master Override</span>
    </div>
    <p class="card-desc">
      Nhập mã Master Key để giải phóng địa chỉ IP và khôi phục quyền truy cập:
    </p>
    <div class="form-row">
      <input
        id="synapes-master-pass"
        type="password"
        placeholder="Nhập mã Master Key..."
        autocomplete="off"
      />
      <button id="synapes-master-unlock-btn">Mở Khóa</button>
    </div>
    <div id="synapes-unlock-feedback" class="feedback"></div>
  </div>

  <div class="footer">
    Mã sự cố: <span style="color:#a1a1aa;">${incidentCode}</span> • Bị khóa đến: <span style="color:#a1a1aa;">${safeUntil}</span>
    <br />
    Liên hệ hỗ trợ kỹ thuật để cấp quyền truy cập hợp lệ.
  </div>

  <script nonce="${safeNonce}">
    const passInput = document.getElementById('synapes-master-pass');
    const unlockBtn = document.getElementById('synapes-master-unlock-btn');
    const feedback = document.getElementById('synapes-unlock-feedback');

    async function handleUnlock() {
      const code = passInput.value.trim();
      if (!code) {
        feedback.style.display = 'block';
        feedback.style.color = '#f87171';
        feedback.innerText = '✕ Vui lòng nhập mã Master Key.';
        return;
      }

      try {
        const resp = await fetch('/api/security/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: code })
        });
        const data = await resp.json();

        if (resp.ok && data.success) {
          feedback.style.display = 'block';
          feedback.style.color = '#4ade80';
          feedback.innerText = '✓ Xác thực thành công! Đang giải phóng IP và tải lại hệ thống...';

          setTimeout(() => {
            window.location.href = window.location.origin + window.location.pathname;
          }, 600);
        } else {
          feedback.style.display = 'block';
          feedback.style.color = '#f87171';
          feedback.innerText = '✕ ' + (data.error || 'Mật mã Master không chính xác.');
        }
      } catch (err) {
        feedback.style.display = 'block';
        feedback.style.color = '#f87171';
        feedback.innerText = '✕ Không thể kết nối tới máy chủ giải phóng IP.';
      }
    }

    unlockBtn.addEventListener('click', handleUnlock);
    passInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleUnlock();
      }
    });
    passInput.focus();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || '/';
  const cleanUrl = rawUrl.split('?')[0].split('#')[0];

  // Bổ sung HTTP Security Headers chuẩn an ninh mạng cho toàn bộ phản hồi
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  // Kiểm tra danh sách đen IP (Anti-DevTools & Threat Enforcer)
  // Ngoại lệ duy nhất: Cho phép gọi /api/security/unlock khi SYNAPES_MASTER_KEY được cấu hình trên máy chủ
  const clientIp = getTrustedClientIp(req);
  const isUnlockEndpoint = cleanUrl === '/api/security/unlock';

  if (IP_BLACKLIST.has(clientIp) && !isUnlockEndpoint) {
    const banInfo = IP_BLACKLIST.get(clientIp);
    if (Date.now() < banInfo.bannedUntil) {
      const acceptsHtml = req.headers.accept?.includes('text/html') || cleanUrl === '/' || cleanUrl.endsWith('.html');
      if (acceptsHtml) {
        const lockNonce = crypto.randomBytes(16).toString('base64');
        const html = getLockoutHtml(clientIp, new Date(banInfo.bannedUntil).toISOString(), lockNonce);
        res.writeHead(403, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${lockNonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self';`,
        });
        res.end(html);
        return;
      }

      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: '403 Forbidden: Địa chỉ IP của bạn đã bị khóa tạm thời do vi phạm chính sách bảo mật.',
          bannedUntil: new Date(banInfo.bannedUntil).toISOString(),
          unlockUrl: '/api/security/unlock',
          masterKeySupported: true,
        })
      );
      return;
    } else {
      IP_BLACKLIST.delete(clientIp);
    }
  }

  // Ultra-fast Health check & Ping response (< 1ms, zero overhead)
  if (cleanUrl === '/healthz' || cleanUrl === '/ping') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Connection': 'keep-alive',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const vaultStatus = getPgVaultStatus();
    res.end(
      JSON.stringify({
        status: 'ok',
        service: 'synapes-auto-tool',
        type: 'web-service',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        persistence: {
          storageMode: vaultStatus.storageMode,
          pgConfigured: vaultStatus.configured,
          pgInitialized: vaultStatus.initialized,
          hydratedCount: vaultStatus.hydratedCount,
          pendingWrites: vaultStatus.pendingWrites,
          hasPersistentDisk: vaultStatus.hasPersistentDisk,
          safeAcrossRedeploy: vaultStatus.safeAcrossRedeploy,
        },
      })
    );
    return;
  }

  // Security & Performance Headers
  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
  const forwardedProto = trustProxy ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() : '';
  const isHttps = Boolean(req.socket?.encrypted) || forwardedProto === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://docs.google.com https://*.googleusercontent.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: data: https://synapes-auto-tool-web-service.onrender.com https://generativelanguage.googleapis.com https://api.openai.com https://api.groq.com https://api.anthropic.com https://api.deepseek.com https://api.x.ai https://api.elevenlabs.io https://www.googleapis.com https://graph.facebook.com https://open.tiktokapis.com https://docs.google.com https://script.google.com https://script.googleusercontent.com https://fonts.googleapis.com https://fonts.gstatic.com https://*.trycloudflare.com; object-src 'self' blob: data:; frame-src 'self' blob: data: https://www.youtube.com https://www.youtube-nocookie.com https://www.tiktok.com https://www.instagram.com https://www.facebook.com https://player.vimeo.com; frame-ancestors 'self';"
  );
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Keep-Alive', 'timeout=65, max=1000');

  // Public Legal & OAuth Compliance Pages (Server-Rendered HTML for Google, Meta & TikTok crawlers)
  if (req.method === 'GET' && (cleanUrl === '/privacy' || cleanUrl === '/privacy-policy' || cleanUrl === '/terms' || cleanUrl === '/terms-of-service' || cleanUrl === '/data-deletion')) {
    const isTerms = cleanUrl === '/terms' || cleanUrl === '/terms-of-service';
    const isDeletion = cleanUrl === '/data-deletion';
    const pageTitle = isTerms
      ? 'Điều Khoản Sử Dụng (Terms of Service) — SYNAPES Studio'
      : isDeletion
        ? 'Hướng Dẫn Xóa Dữ Liệu Người Dùng (User Data Deletion) — SYNAPES Studio'
        : 'Chính Sách Bảo Mật (Privacy Policy) — SYNAPES Studio';
    const bodyHtml = isTerms
      ? `<h1>Điều Khoản Sử Dụng — SYNAPES Studio (Terms of Service)</h1>
        <p class="meta">Cập nhật: 2026 | Đơn vị vận hành: SYNAPES AutoVideo WebApp (https://synapes-auto-tool-web-service.onrender.com)</p>
        <h2>1. Phạm vi dịch vụ / Scope of Service</h2>
        <p>SYNAPES Studio cung cấp nền tảng biên tập kịch bản, tạo video và xuất bản nội dung lên các kênh mạng xã hội do chính người dùng sở hữu hoặc quản trị (YouTube, Google Drive, Facebook Fanpage, TikTok) thông qua giao thức ủy quyền chính thức OAuth 2.0.</p>
        <h2>2. Trách nhiệm người dùng / User Responsibilities</h2>
        <ul>
          <li>Mỗi tài khoản đã đăng ký trên hệ thống chỉ được liên kết và xuất bản nội dung lên các kênh mạng xã hội mà mình có quyền quản trị hợp pháp.</li>
          <li>Người dùng chịu trách nhiệm hoàn toàn về bản quyền và nội dung video đăng tải theo chính sách của YouTube, Google, Meta (Facebook) và TikTok.</li>
          <li>Nghiêm cấm chia sẻ tài khoản hoặc sử dụng hệ thống cho nội dung vi phạm pháp luật.</li>
        </ul>
        <h2>3. Quyền ngắt kết nối / Revocation &amp; Termination</h2>
        <p>Người dùng có toàn quyền ngắt kết nối bất kỳ nền tảng mạng xã hội nào ngay trong mục <strong>Liên Kết Kênh (OAuth 2.0)</strong> trên giao diện web hoặc trực tiếp từ trang quản lý bảo mật của Google, Facebook và TikTok.</p>
        <h2>4. Liên hệ / Contact</h2>
        <p>Email hỗ trợ &amp; quản trị: <a href="mailto:nguyenhoangthien.hvt.15@gmail.com">nguyenhoangthien.hvt.15@gmail.com</a></p>`
      : isDeletion
        ? `<h1>Hướng Dẫn Xóa Dữ Liệu Người Dùng (User Data Deletion)</h1>
        <p class="meta">SYNAPES Studio — Tự chủ dữ liệu 100% cho người dùng YouTube, Google Drive, Facebook &amp; TikTok</p>
        <h2>Cách 1: Xóa tức thì trong 1 giây ngay trên SYNAPES Studio</h2>
        <ol>
          <li>Đăng nhập vào tài khoản của bạn tại <a href="https://synapes-auto-tool-web-service.onrender.com">SYNAPES Studio</a>.</li>
          <li>Mở mục <strong>Liên Kết Kênh (OAuth 2.0)</strong>.</li>
          <li>Nhấn biểu tượng <strong>Ngắt kết nối (Đăng xuất)</strong> trên thẻ YouTube, Google Drive, Facebook hoặc TikTok. Hệ thống sẽ xóa vĩnh viễn toàn bộ OAuth Access Token, Refresh Token và hồ sơ kênh liên quan khỏi máy chủ ngay lập tức.</li>
        </ol>
        <h2>Cách 2: Thu hồi trực tiếp từ nhà cung cấp &amp; yêu cầu xóa toàn bộ tài khoản</h2>
        <ul>
          <li><strong>Google / YouTube / Drive:</strong> Thu hồi tại <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</li>
          <li><strong>Facebook / Meta:</strong> Vào <em>Cài đặt &amp; quyền riêng tư → Cài đặt → Ứng dụng và trang web</em> và gỡ bỏ <strong>SYNAPES Studio</strong>.</li>
          <li><strong>TikTok:</strong> Vào <em>Cài đặt → Bảo mật và quyền → Quản lý quyền ứng dụng</em> và gỡ bỏ <strong>SYNAPES Studio</strong>.</li>
          <li>Để yêu cầu xóa vĩnh viễn toàn bộ hồ sơ tài khoản, gửi email tới <a href="mailto:nguyenhoangthien.hvt.15@gmail.com">nguyenhoangthien.hvt.15@gmail.com</a> kèm mã tài khoản (<code>SNP_...</code>); yêu cầu được xử lý trong vòng 24 giờ.</li>
        </ul>`
        : `<h1>Chính Sách Bảo Mật — SYNAPES Studio (Privacy Policy)</h1>
        <p class="meta">Hiệu lực: 2026 | Website: https://synapes-auto-tool-web-service.onrender.com</p>
        <h2>1. Dữ liệu chúng tôi thu thập / Data We Collect</h2>
        <p>Khi người dùng chủ động liên kết tài khoản mạng xã hội qua OAuth 2.0, SYNAPES Studio chỉ truy cập các phạm vi quyền tối thiểu được người dùng chấp thuận:</p>
        <ul>
          <li><strong>Google / YouTube Data API v3:</strong> Thông tin kênh cơ bản (<code>youtube.readonly</code>), đăng tải video theo lệnh người dùng (<code>youtube.upload</code>), và email định danh (<code>userinfo.email</code>).</li>
          <li><strong>Google Drive API v3:</strong> Chỉ sao lưu các tệp dự án do ứng dụng tạo (<code>drive.file</code>). Ứng dụng không đọc hay sửa các tệp cá nhân khác trên Google Drive của bạn.</li>
          <li><strong>Meta / Facebook Graph API:</strong> Danh sách Fanpage quản trị (<code>pages_show_list</code>, <code>pages_read_engagement</code>) và đăng video lên Fanpage theo yêu cầu (<code>pages_manage_posts</code>).</li>
          <li><strong>TikTok Open API v2:</strong> Hồ sơ cơ bản (<code>user.info.basic</code>) và tải/xuất bản video (<code>video.upload</code>, <code>video.publish</code>).</li>
        </ul>
        <h2>2. Bảo mật &amp; Cô lập dữ liệu đa người dùng / Security &amp; Per-User Isolation</h2>
        <ul>
          <li><strong>Không bao giờ lưu mật khẩu mạng xã hội:</strong> Quá trình đăng nhập diễn ra trực tiếp trên cổng chính thức của Google, Meta và TikTok.</li>
          <li><strong>Mã hóa AES-256-GCM:</strong> Toàn bộ OAuth Access Token và Refresh Token được mã hóa AES-256-GCM ở trạng thái nghỉ trên máy chủ và cô lập tuyệt đối theo từng mã tài khoản người dùng (<code>userCode</code>). Người dùng này không thể truy cập hoặc xem dữ liệu kênh của người dùng khác.</li>
          <li><strong>Tuân thủ Google API Services User Data Policy:</strong> Việc sử dụng và truyền tải thông tin nhận được từ Google APIs tuân thủ nghiêm ngặt <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, bao gồm các yêu cầu về Limited Use. Chúng tôi không bán, không chia sẻ dữ liệu người dùng cho bên thứ ba và không dùng dữ liệu Google Workspace/YouTube để huấn luyện mô hình AI tổng quát.</li>
        </ul>
        <h2>3. Quyền xóa dữ liệu &amp; Liên hệ / Data Deletion &amp; Contact</h2>
        <p>Xem hướng dẫn xóa dữ liệu tức thì tại <a href="/data-deletion">/data-deletion</a> hoặc liên hệ <a href="mailto:nguyenhoangthien.hvt.15@gmail.com">nguyenhoangthien.hvt.15@gmail.com</a>.</p>`;

    const legalHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(pageTitle)}</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#faf8f4;color:#18181b;margin:0;padding:32px 16px;line-height:1.65}
    main{max-width:780px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:32px 28px;box-shadow:0 4px 20px rgba(0,0,0,.04)}
    h1{font-size:22px;margin:0 0 8px;color:#09090b}
    h2{font-size:15px;margin:22px 0 8px;color:#18181b;border-bottom:1px solid #f4f4f5;padding-bottom:4px}
    .meta{font-size:12px;color:#71717a;margin:0 0 18px}
    p,li{font-size:14px;color:#3f3f46}
    ul,ol{padding-left:20px}
    a{color:#0f172a;font-weight:600}
    nav{margin-top:24px;padding-top:14px;border-top:1px solid #e4e4e7;display:flex;gap:14px;flex-wrap:wrap;font-size:13px}
  </style>
</head>
<body>
  <main>
    ${bodyHtml}
    <nav>
      <a href="/">← Quay lại SYNAPES Studio</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/data-deletion">Data Deletion</a>
    </nav>
  </main>
</body>
</html>`;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    });
    res.end(legalHtml);
    return;
  }

  // Unified Studio Backend API (/api/topic-research, /api/image-search, /api/image-proxy, /api/llm-generate, /api/tts)
  if (cleanUrl.startsWith('/api/')) {
    const reqId = createRequestId();
    const startedAt = Date.now();
    res.setHeader('X-Request-Id', reqId);
    res.on('finish', () => {
      logStructured(res.statusCode >= 500 ? 'error' : 'info', 'api.request', {
        requestId: reqId,
        method: req.method,
        path: cleanUrl,
        status: res.statusCode,
        latencyMs: Date.now() - startedAt,
      });
    });
  }
  if (await handleStudioApiRequest(req, res)) {
    return;
  }

  // Safe file path resolution
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(cleanUrl);
  } catch {
    decodedPath = cleanUrl;
  }

  let filePath = path.resolve(DIST_DIR, decodedPath.replace(/^[/\\]+/, ''));

  // Security: prevent path traversal attacks
  if (filePath !== path.resolve(DIST_DIR) && !filePath.startsWith(path.resolve(DIST_DIR) + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  // Check if file exists, with strict static-asset 404 vs SPA index.html fallback
  const reqExt = path.extname(cleanUrl).toLowerCase();
  const isStaticAssetRequest =
    cleanUrl.startsWith('/assets/') ||
    (reqExt !== '' && reqExt !== '.html' && reqExt !== '.htm');

  let stat;
  try {
    stat = await fs.promises.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      stat = await fs.promises.stat(filePath);
    }
  } catch {
    // Never mask a missing JS/CSS/image/asset behind index.html (causes MIME module crash)
    if (isStaticAssetRequest) {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      res.end('404 Asset Not Found');
      return;
    }

    filePath = path.join(DIST_DIR, 'index.html');
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 Build Not Found: Please run `npm run build` before starting web service.');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  // Cache-Control Policy
  const isNoStoreShell = filePath.endsWith('index.html') || cleanUrl === '/sw.js';
  if (isNoStoreShell) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  } else if (cleanUrl.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }

  if (COMPRESSIBLE_EXTS.has(ext)) {
    res.setHeader('Vary', 'Accept-Encoding');
  }

  res.setHeader('Content-Type', contentType);
  if (ext === '.pdf') {
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }

  // High-performance cached serving (async non-blocking)
  const cached = await getCachedFileAsync(filePath, ext, stat);
  const etag = cached ? cached.etag : `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  res.setHeader('ETag', etag);

  // 304 Not Modified validation
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    res.end();
    return;
  }

  const acceptEncoding = req.headers['accept-encoding'] || '';
  const canGzip = COMPRESSIBLE_EXTS.has(ext) && acceptEncoding.includes('gzip');

  if (cached) {
    if (canGzip && cached.gzipBuffer) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', cached.gzipBuffer.length);
      res.writeHead(200);
      res.end(cached.gzipBuffer);
    } else {
      res.setHeader('Content-Length', cached.buffer.length);
      res.writeHead(200);
      res.end(cached.buffer);
    }
    return;
  }

  // Stream fallback for large media files (> 5MB) or HTTP Range requests (206 Partial Content for MP4/WAV/WebM)
  const rangeHeader = req.headers.range;
  if (rangeHeader && (ext === '.mp4' || ext === '.webm' || ext === '.wav' || ext === '.mp3')) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (!isNaN(start) && !isNaN(end) && start >= 0 && end < stat.size && start <= end) {
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  if (canGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    res.writeHead(200);
    const rawStream = fs.createReadStream(filePath);
    const gzip = zlib.createGzip({ level: 4 });
    rawStream.pipe(gzip).pipe(res);
  } else {
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', stat.size);
    res.writeHead(200);
    fs.createReadStream(filePath).pipe(res);
  }
});

function warmStaticCache() {
  if (!fs.existsSync(DIST_DIR)) return;
  const targets = [path.join(DIST_DIR, 'index.html'), path.join(DIST_DIR, 'sw.js')];
  const assetsDir = path.join(DIST_DIR, 'assets');
  if (fs.existsSync(assetsDir)) {
    try {
      for (const file of fs.readdirSync(assetsDir)) {
        targets.push(path.join(assetsDir, file));
      }
    } catch {
      // Ignore directory read failure during warm-up
    }
  }
  let warmedCount = 0;
  for (const target of targets) {
    if (fs.existsSync(target)) {
      const ext = path.extname(target).toLowerCase();
      if (getCachedFile(target, ext)) warmedCount++;
    }
  }
  console.log(`[SYNAPES Cache] Pre-warmed ${warmedCount} static/gzipped assets in memory.`);
}

warmStaticCache();

await initPersistentVaultOnBoot().catch((err) => {
  console.warn('[SYNAPES Boot Vault] Continuing with local filesystem:', err?.message || err);
});

async function runStartupLogRetention() {
  const dataRoot = resolveDataDir();
  const [incRes, mailRes] = await Promise.all([
    pruneExpiredDataFiles(path.join(dataRoot, 'incidents'), { maxAgeDays: 30, maxFiles: 150 }),
    pruneExpiredDataFiles(path.join(dataRoot, 'mail_outbox'), { maxAgeDays: 30, maxFiles: 200 }),
  ]);
  if (incRes.deleted > 0 || mailRes.deleted > 0) {
    logStructured('info', 'log_retention.pruned', {
      incidentsDeleted: incRes.deleted,
      mailOutboxDeleted: mailRes.deleted,
    });
  }
}

void runStartupLogRetention();
setInterval(() => {
  void runStartupLogRetention();
}, 6 * 60 * 60 * 1000).unref();

if (process.env.VITEST !== 'true') {
  setInterval(() => {
    void runDueScheduledPublishes().catch((err) => {
      logStructured('warn', 'scheduler.sweep_failed', { error: String(err?.message || err) });
    });
  }, 60 * 1000).unref();
}

server.listen(PORT, HOST, () => {
  logStructured('info', 'server.listening', {
    host: HOST,
    port: PORT,
    distDir: DIST_DIR,
    env: process.env.NODE_ENV || 'production',
  });
});

process.on('uncaughtException', (err) => {
  logStructured('error', 'server.uncaught_exception', {
    message: String(err?.message || err),
    stack: String(err?.stack || ''),
  });
  if (process.env.VITEST !== 'true') {
    void handleGracefulShutdown('uncaughtException', 1);
  }
});

process.on('unhandledRejection', (reason) => {
  console.error('[SYNAPES Server UnhandledRejection]', reason);
});

let isShuttingDown = false;
async function handleGracefulShutdown(signalName, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`Received ${signalName}, flushing persistent vault writes & closing Web Service server (code=${exitCode})...`);
  try {
    const flushRes = await flushPgVaultMirrorQueue(4500);
    if (flushRes.flushed > 0) {
      console.log(`[SYNAPES PG Vault] Flushed ${flushRes.flushed} pending writes (timedOut=${flushRes.timedOut}).`);
    }
  } catch (err) {
    console.warn('[SYNAPES PG Vault] Shutdown flush warning:', err?.message || err);
  }
  server.close(() => process.exit(exitCode));
  setTimeout(() => process.exit(exitCode), 5000).unref();
}

process.on('SIGTERM', () => {
  void handleGracefulShutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void handleGracefulShutdown('SIGINT');
});
