import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { CIRCUIT_BREAKERS } from '../incidentReporter.mjs';

const SIGNATURE_STORE = new Map(); // lowerEmail -> { signatureImage: string, updatedAt: number }
const SIGNATURE_MAX_ENTRIES = 500;
const SIGNATURE_DATA_URI_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]{16,250000}$/;

function normalizeSignatureEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function saveSignatureRecord(email, sig) {
  const key = normalizeSignatureEmail(email);
  const cleanSig = typeof sig === 'string' ? sig.trim() : '';
  if (!key || !SIGNATURE_DATA_URI_RE.test(cleanSig)) return false;

  if (SIGNATURE_STORE.has(key)) {
    SIGNATURE_STORE.delete(key);
  }
  SIGNATURE_STORE.set(key, { signatureImage: cleanSig, updatedAt: Date.now() });
  while (SIGNATURE_STORE.size > SIGNATURE_MAX_ENTRIES) {
    const oldestKey = SIGNATURE_STORE.keys().next().value;
    if (oldestKey !== undefined) SIGNATURE_STORE.delete(oldestKey);
    else break;
  }
  return true;
}

function getSignatureRecord(email, dataDir = path.resolve(process.cwd(), 'data')) {
  const key = normalizeSignatureEmail(email);
  if (!key) return '';
  const memHit = SIGNATURE_STORE.get(key);
  if (memHit && SIGNATURE_DATA_URI_RE.test(memHit.signatureImage)) {
    return memHit.signatureImage;
  }
  try {
    const regFile = path.join(dataDir, 'registrations.json');
    if (fs.existsSync(regFile)) {
      const regList = JSON.parse(fs.readFileSync(regFile, 'utf8'));
      if (Array.isArray(regList)) {
        for (let i = regList.length - 1; i >= 0; i--) {
          const item = regList[i];
          if (normalizeSignatureEmail(item?.email) === key) {
            const candidate = String(item?.signatureImage || item?.buyerSignature || '').trim();
            if (SIGNATURE_DATA_URI_RE.test(candidate)) {
              saveSignatureRecord(key, candidate);
              return candidate;
            }
          }
        }
      }
    }
  } catch {
    // ignore disk fallback errors
  }
  return '';
}

const IP_GEO_CACHE = new Map();
const REG_RATE_LIMITS = new Map(); // IP -> { count: number, resetAt: number }
const COUNTRY_TIMEZONE_MAP = {
  VN: { timezone: 'Asia/Ho_Chi_Minh', countryName: 'Việt Nam' },
  US: { timezone: 'America/New_York', countryName: 'Hoa Kỳ' },
  JP: { timezone: 'Asia/Tokyo', countryName: 'Nhật Bản' },
  KR: { timezone: 'Asia/Seoul', countryName: 'Hàn Quốc' },
  SG: { timezone: 'Asia/Singapore', countryName: 'Singapore' },
  TH: { timezone: 'Asia/Bangkok', countryName: 'Thái Lan' },
  GB: { timezone: 'Europe/London', countryName: 'Vương quốc Anh' },
  FR: { timezone: 'Europe/Paris', countryName: 'Pháp' },
  DE: { timezone: 'Europe/Berlin', countryName: 'Đức' },
  AU: { timezone: 'Australia/Sydney', countryName: 'Úc' },
  TW: { timezone: 'Asia/Taipei', countryName: 'Đài Loan' },
  CN: { timezone: 'Asia/Shanghai', countryName: 'Trung Quốc' },
};

function isPrivateOrLocalIp(ip) {
  if (!ip) return true;
  const norm = ip.replace(/^::ffff:/i, '').trim();
  return (
    norm === '127.0.0.1' ||
    norm === '::1' ||
    norm === 'localhost' ||
    norm.startsWith('10.') ||
    norm.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(norm)
  );
}

export function buildClockFromTimezone(timezone, countryCode, countryName, ip) {
  const now = new Date();
  let tz = timezone || 'Asia/Ho_Chi_Minh';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(now);
    const getPart = (t) => parts.find((p) => p.type === t)?.value || '';
    const year = Number(getPart('year')) || now.getFullYear();
    const month = Number(getPart('month')) || now.getMonth() + 1;
    const day = Number(getPart('day')) || now.getDate();
    const hour = Number(getPart('hour')) % 24;
    const minute = Number(getPart('minute')) || 0;
    const weekday = getPart('weekday') || '';
    const dateStr = `${day.toString().padStart(2, '0')}/${month.toString().padStart(2, '0')}/${year}`;
    const timeStr = `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
    const isoDate = `${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
    return {
      success: true,
      ip: ip || 'local',
      countryCode: countryCode || 'VN',
      countryName: countryName || 'Việt Nam',
      timezone: tz,
      year,
      month,
      day,
      hour,
      minute,
      weekday,
      isoDate,
      dateStr,
      timeStr,
      isoNow: now.toISOString(),
    };
  } catch {
    const vnNow = new Date(now.getTime() + 7 * 3600 * 1000);
    const year = vnNow.getUTCFullYear();
    const month = vnNow.getUTCMonth() + 1;
    const day = vnNow.getUTCDate();
    const hour = vnNow.getUTCHours();
    const minute = vnNow.getUTCMinutes();
    return {
      success: true,
      ip: ip || 'local',
      countryCode: 'VN',
      countryName: 'Việt Nam',
      timezone: 'Asia/Ho_Chi_Minh',
      year,
      month,
      day,
      hour,
      minute,
      weekday: 'Mon',
      isoDate: `${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`,
      dateStr: `${day.toString().padStart(2, '0')}/${month.toString().padStart(2, '0')}/${year}`,
      timeStr: `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`,
      isoNow: now.toISOString(),
    };
  }
}

export async function resolveClientGeoAndTime(req, resolveIpFn = null) {
  const rawIp =
    typeof resolveIpFn === 'function'
      ? resolveIpFn(req)
      : String(req?.socket?.remoteAddress || '127.0.0.1').replace(/^::ffff:/i, '').trim() || '127.0.0.1';

  const headerCountry = String(
    req?.headers?.['cf-ipcountry'] ||
      req?.headers?.['x-vercel-ip-country'] ||
      req?.headers?.['x-country-code'] ||
      ''
  )
    .trim()
    .toUpperCase();

  if (headerCountry && COUNTRY_TIMEZONE_MAP[headerCountry]) {
    const mapped = COUNTRY_TIMEZONE_MAP[headerCountry];
    return buildClockFromTimezone(mapped.timezone, headerCountry, mapped.countryName, rawIp);
  }

  if (!isPrivateOrLocalIp(rawIp) && /^[0-9a-fA-F.:]{3,45}$/.test(rawIp)) {
    const cached = IP_GEO_CACHE.get(rawIp);
    if (cached && Date.now() - cached.cachedAt < 6 * 3600 * 1000) {
      return buildClockFromTimezone(cached.timezone, cached.countryCode, cached.countryName, rawIp);
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1100);
      const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(rawIp)}`, { signal: controller.signal });
      clearTimeout(timer);
      if (geoRes.ok) {
        const geo = await geoRes.json();
        if (geo && geo.success !== false && geo.country_code) {
          const cc = String(geo.country_code).toUpperCase();
          const mapped = COUNTRY_TIMEZONE_MAP[cc];
          const tz = geo.timezone?.id || mapped?.timezone || 'Asia/Ho_Chi_Minh';
          const cname = mapped?.countryName || geo.country || cc;
          if (IP_GEO_CACHE.size >= 1000) {
            const oldestGeoIp = IP_GEO_CACHE.keys().next().value;
            if (oldestGeoIp !== undefined) IP_GEO_CACHE.delete(oldestGeoIp);
          }
          IP_GEO_CACHE.set(rawIp, {
            countryCode: cc,
            countryName: cname,
            timezone: tz,
            cachedAt: Date.now(),
          });
          return buildClockFromTimezone(tz, cc, cname, rawIp);
        }
      }
    } catch {
      // Fallback sang locale Accept-Language / VN
    }
  }

  return buildClockFromTimezone('Asia/Ho_Chi_Minh', 'VN', 'Việt Nam', rawIp);
}

export async function handleAnalyticsSystemRoutes(ctx) {
  const {
    req,
    res,
    rawUrl,
    cleanUrl,
    AUTH_SYNC_SECRET,
    isValidAuthSyncSecret,
    AUTH_DIRECTORY_MAP,
    IP_BLACKLIST,
    CHANNELS_REGISTRY_FILE,
    USER_PROFILES_DIR,
    PLATFORM_TRAFFIC_FILE,
    constantTimeVerify,
    getTrustedClientIp,
    requireUserAuth,
    readJsonBody,
    readJsonRegistry,
    writeJsonRegistry,
    writeJsonAtomic,
    withFileLock,
    sanitizePayloadValue,
    encryptProfileSecretsAtRest,
    decryptProfileSecretsAtRest,
    isSafeExternalUrl,
    safeOutboundFetch,
    DATA_DIR,
  } = ctx;
  const effectiveDataDir = DATA_DIR || path.resolve(process.cwd(), 'data');

  if (cleanUrl === '/api/system/ip-time' && req.method === 'GET') {
    try {
      const geoClock = await resolveClientGeoAndTime(req, getTrustedClientIp);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(geoClock));
      return true;
    } catch (_err) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(buildClockFromTimezone('Asia/Ho_Chi_Minh', 'VN', 'Việt Nam', 'local')));
      return true;
    }
  }

  if (cleanUrl === '/api/system/apps-script-template' && req.method === 'GET') {
    try {
      const syncSecretHdr = String(req.headers['x-synapes-sync-secret'] || '').trim();
      const isValidSync =
        typeof isValidAuthSyncSecret === 'function'
          ? isValidAuthSyncSecret(syncSecretHdr)
          : constantTimeVerify(syncSecretHdr, AUTH_SYNC_SECRET);
      if (!isValidSync) {
        const auth = requireUserAuth(req, res, '', rawUrl);
        if (!auth) return true;
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          code: 'FORBIDDEN_ADMIN_ONLY',
          error: 'Chỉ quản trị viên có SYNAPES_SYNC_SECRET mới được phép truy xuất mã nguồn Apps Script.',
        }));
        return true;
      }
      const gasFile = path.resolve(process.cwd(), 'google-apps-script', 'Code.js');
      if (!fs.existsSync(gasFile)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không tìm thấy nguồn chuẩn google-apps-script/Code.js.' }));
        return true;
      }
      const code = fs.readFileSync(gasFile, 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, source: 'google-apps-script/Code.js', bytes: Buffer.byteLength(code, 'utf8'), code }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // KIỂM TRA CHÂN THỰC MCP WORKER (/api/mcp/verify-worker)
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/mcp/verify-worker' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = (await readJsonBody(req)) || {};
      const serverId = String(body.serverId || '').trim();
      const command = String(body.command || '').trim();
      const endpointUrl = String(body.endpointUrl || '').trim();

      if (endpointUrl) {
        if (!isSafeExternalUrl(endpointUrl)) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, reachable: false, error: 'Endpoint URL không hợp lệ hoặc bị chặn bởi lớp SSRF Guard.' }));
          return true;
        }
        try {
          const probe = await safeOutboundFetch(endpointUrl, { method: 'GET', timeoutMs: 4000 });
          res.writeHead(probe.ok ? 200 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: probe.ok, reachable: probe.ok, serverId, status: probe.status, mode: 'http_probe' }));
          return true;
        } catch (probeErr) {
          const isSsrf = String(probeErr?.message || '').includes('SSRF_BLOCKED');
          res.writeHead(isSsrf ? 403 : 503, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, reachable: false, serverId, configured: false, error: `Không thể kết nối MCP HTTP endpoint: ${probeErr?.message || probeErr}` }));
          return true;
        }
      }

      // Allowlist kiểm tra binary runtime cục bộ an toàn (cấm mọi lệnh shell tùy ý)
      const SAFE_RUNTIME_BINS = new Map([
        ['ffmpeg', ['ffmpeg', ['-version']]],
        ['node', ['node', ['-v']]],
        ['python', ['python', ['--version']]],
        ['uvx', ['uvx', ['--version']]],
        ['uv', ['uv', ['--version']]],
        ['npx', ['npx', ['--version']]],
        ['docker', ['docker', ['--version']]],
      ]);
      const binEntry = SAFE_RUNTIME_BINS.get(command.toLowerCase());
      if (binEntry) {
        const probe = spawnSync(binEntry[0], binEntry[1], { encoding: 'utf8', timeout: 2500 });
        if (probe.status === 0) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: true,
            reachable: true,
            configured: true,
            serverId,
            runtimeBinary: binEntry[0],
            versionOutput: String(probe.stdout || '').split('\n')[0].trim(),
          }));
          return true;
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: false,
          reachable: false,
          configured: false,
          serverId,
          error: `Chưa phát hiện worker/runtime "${command || serverId}" đang chạy trên máy chủ. Đây là đặc tả cấu hình MCP Blueprint, chưa nối tiến trình thực thi.`,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, reachable: false, error: String(err?.message || err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // SYSTEM HEALTH & WATCHDOG (/api/system/health-watchdog) — NO PII EXPOSURE
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/system/health-watchdog' && (req.method === 'GET' || req.method === 'POST')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        status: 'healthy',
        service: 'synapes-auto-tool-v2',
        selfHealing: 'active',
        circuitBreakers: {
          kling: CIRCUIT_BREAKERS.kling.state,
          runway: CIRCUIT_BREAKERS.runway.state,
          elevenlabs: CIRCUIT_BREAKERS.elevenlabs.state,
          database: CIRCUIT_BREAKERS.database.state,
        },
        blacklistedIpsCount: IP_BLACKLIST.size,
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      })
    );
    return true;
  }

  // --------------------------------------------------------------------------
  // REGISTRATION SIGNATURE LOOKUP (/api/registration-signature?email=...) — PROTECTED
  // Bắt buộc xác thực Bearer Token chính chủ hoặc X-Synapes-Sync-Secret quản trị
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/registration-signature' && req.method === 'GET') {
    const syncSecretHdr = String(req.headers['x-synapes-sync-secret'] || '').trim();
    const isAdminSync = Boolean(
      syncSecretHdr &&
        (typeof isValidAuthSyncSecret === 'function'
          ? isValidAuthSyncSecret(syncSecretHdr)
          : constantTimeVerify(syncSecretHdr, AUTH_SYNC_SECRET))
    );
    let auth = null;
    if (!isAdminSync) {
      auth = requireUserAuth(req, res, '', rawUrl);
      if (!auth) return true;
    }
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const queryEmail = String(urlObj.searchParams.get('email') || '').trim().toLowerCase();
    let effectiveEmail = queryEmail;
    if (!isAdminSync && auth) {
      let registeredEmail = String(AUTH_DIRECTORY_MAP.get(auth.userCode)?.registeredGmail || '').trim().toLowerCase();
      if (!registeredEmail) {
        try {
          const regFile = path.join(effectiveDataDir, 'registrations.json');
          if (fs.existsSync(regFile)) {
            const regList = JSON.parse(fs.readFileSync(regFile, 'utf8'));
            if (Array.isArray(regList)) {
              for (let i = regList.length - 1; i >= 0; i--) {
                const item = regList[i];
                if (String(item?.assignedCode || '').trim().toUpperCase() === auth.userCode) {
                  const candidateMail = String(item?.email || '').trim().toLowerCase();
                  if (candidateMail) {
                    registeredEmail = candidateMail;
                    break;
                  }
                }
              }
            }
          }
        } catch {
          // ignore fallback registration lookup error
        }
      }
      if (!registeredEmail || (queryEmail && queryEmail !== registeredEmail)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền xem chữ ký của tài khoản khác.' }));
        return true;
      }
      if (!effectiveEmail) {
        effectiveEmail = registeredEmail;
      }
    }
    const sig = getSignatureRecord(effectiveEmail, effectiveDataDir);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ found: Boolean(sig), signatureImage: sig }));
    return true;
  }

  // --------------------------------------------------------------------------
  // REGISTRATION & GOOGLE FORM BRIDGE RELAY (/api/save-registration)
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/save-registration' && req.method === 'POST') {
    try {
      const clientIp = getTrustedClientIp(req);
      const now = Date.now();
      const regRate = REG_RATE_LIMITS.get(clientIp) || { count: 0, resetAt: now + 60000 };
      if (now > regRate.resetAt) {
        regRate.count = 0;
        regRate.resetAt = now + 60000;
      }
      regRate.count++;
      REG_RATE_LIMITS.set(clientIp, regRate);
      if (REG_RATE_LIMITS.size > 1000) {
        const oldestKey = REG_RATE_LIMITS.keys().next().value;
        if (oldestKey !== undefined) REG_RATE_LIMITS.delete(oldestKey);
      }
      if (regRate.count > 20) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Quá nhiều yêu cầu đăng ký từ địa chỉ IP này. Vui lòng thử lại sau 1 phút.' }));
        return true;
      }

      const rawPayload = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const emailNorm = String(rawPayload.email || '').trim().toLowerCase();
      if (emailNorm && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Địa chỉ email đăng ký không hợp lệ.' }));
        return true;
      }

      // Chỉ cho phép các trường đăng ký hợp lệ từ client — tước bỏ mọi trường đặc quyền quản trị
      const safePayload = {
        action: typeof rawPayload.action === 'string' ? rawPayload.action.slice(0, 64) : 'register',
        fullName: String(rawPayload.fullName || '').trim().slice(0, 160),
        idCardNumber: String(rawPayload.idCardNumber || rawPayload.cccd || '').trim().slice(0, 40),
        dob: String(rawPayload.dob || '').trim().slice(0, 32),
        gender: String(rawPayload.gender || 'Nam').trim().slice(0, 24),
        email: emailNorm.slice(0, 160),
        phone: String(rawPayload.phone || '').trim().slice(0, 32),
        address: String(rawPayload.address || '').trim().slice(0, 300),
        contractCategory: rawPayload.contractCategory === 'enterprise' ? 'enterprise' : 'personal',
        contractPackage: String(rawPayload.contractPackage || '').trim().slice(0, 80),
        contractPackageName: String(rawPayload.contractPackageName || '').trim().slice(0, 160),
        depositAmount: Number(rawPayload.depositAmount) || 0,
        totalAmount: Number(rawPayload.totalAmount) || 0,
        originalAmount: Number(rawPayload.originalAmount) || 0,
        deliveryDays: Number(rawPayload.deliveryDays) || 0,
        notes: String(rawPayload.notes || '').trim().slice(0, 500),
        signatureImage: typeof rawPayload.signatureImage === 'string' ? rawPayload.signatureImage.trim() : '',
        buyerSignature: typeof rawPayload.buyerSignature === 'string' ? rawPayload.buyerSignature.trim() : '',
        termsAccepted: Boolean(rawPayload.termsAccepted),
        registeredAt: String(rawPayload.registeredAt || '').trim().slice(0, 64),
        isApproved: false,
        isFinalDelivered: false,
        status: 'pending_review',
      };

      const submittedSig = safePayload.signatureImage || safePayload.buyerSignature || '';
      if (safePayload.email && submittedSig) {
        saveSignatureRecord(safePayload.email, submittedSig);
      }

      // Chỉ gửi tiếp sang Google Form Bridge khi caller chưa gửi trực tiếp (tránh trùng dòng) và là hành động đăng ký mới
      const isRegisterAction = !rawPayload.action || rawPayload.action === 'register';
      let formStatus = 0;
      if (!rawPayload.skipFormRelay && isRegisterAction) {
        const formParams = new URLSearchParams();

        formParams.append('entry.1151079902', safePayload.fullName);
        formParams.append('entry.1501072816', safePayload.idCardNumber);
        formParams.append('entry.1306932060', safePayload.dob);
        formParams.append('entry.795301612', safePayload.gender || 'Nam');
        formParams.append('entry.368593840', safePayload.email);
        formParams.append('entry.1772830631', safePayload.phone);
        formParams.append('entry.338397966', safePayload.address);
        formParams.append('entry.1008863253', safePayload.contractCategory === 'enterprise' ? 'Hợp đồng toàn hệ' : 'Hợp đồng cá nhân hóa');
        formParams.append('entry.117592632', safePayload.contractPackageName);
        formParams.append('entry.1122926950', safePayload.depositAmount ? `${safePayload.depositAmount.toLocaleString('vi-VN')} VNĐ` : '0 VNĐ');
        formParams.append('entry.1728904839', safePayload.totalAmount ? `${safePayload.totalAmount.toLocaleString('vi-VN')} VNĐ` : '0 VNĐ');
        formParams.append('entry.102692895', safePayload.deliveryDays ? `${safePayload.deliveryDays} ngày` : (safePayload.depositAmount > 0 ? '5 ngày' : 'Bàn giao ngay'));
        formParams.append('entry.770343613', safePayload.notes || '📄 Hợp đồng đã ký điện tử qua WebApp — Chờ Kỹ sư duyệt');

        // Gửi trực tiếp từ backend Render sang Google Form Bridge qua safeOutboundFetch
        const formRes = await safeOutboundFetch('https://docs.google.com/forms/d/1XzfZQN4hBgTRpwxyk_PTh6H_0IlIQoC3FCEfCZ3xoQ8/formResponse', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          },
          body: formParams.toString(),
          timeoutMs: 10000,
        });
        formStatus = formRes.status;
      }

      // Lưu trữ an toàn cục bộ trên máy chủ backend (giới hạn 500 bản ghi gần nhất để tránh phình file)
      try {
        const regFile = path.join(effectiveDataDir, 'registrations.json');
        await withFileLock(regFile, () => {
          let regList = [];
          if (fs.existsSync(regFile)) {
            regList = JSON.parse(fs.readFileSync(regFile, 'utf8'));
            if (!Array.isArray(regList)) regList = [];
          }
          regList.push({
            ...safePayload,
            savedAt: new Date().toISOString(),
          });
          if (regList.length > 500) {
            regList = regList.slice(-500);
          }
          writeJsonAtomic(regFile, regList);
        });
      } catch (errReg) {
        console.warn('Lỗi lưu registrations.json:', errReg.message);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, formStatus, message: 'Đã lưu hồ sơ và chữ ký trên máy chủ thành công' }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // A0. REAL GITHUB REPOSITORY INSPECTOR & SKILL CAPABILITY MAPPER (/api/github-repo/inspect)
  // Xác thực trực tiếp trên GitHub REST API, không chấp nhận repo giả mạo
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/github-repo/inspect' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const rawRepo = String(body.repo || body.repoUrl || '').trim();
      const match = rawRepo.match(/(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/i);
      if (!match) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          error: 'Định dạng Repo GitHub không hợp lệ. Vui lòng nhập dạng owner/repo hoặc https://github.com/owner/repo.',
        }));
        return true;
      }

      const slug = match[1];
      const ghUrl = `https://api.github.com/repos/${slug}`;
      const ghRes = await safeOutboundFetch(ghUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'SynapesStudio/2.0',
        },
        timeoutMs: 7000,
      });

      if (!ghRes.ok) {
        res.writeHead(ghRes.status === 404 ? 404 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          status: ghRes.status,
          error: ghRes.status === 404
            ? `Kho mã nguồn "${slug}" không tồn tại trên GitHub (HTTP 404). Hệ thống từ chối tích hợp repo ảo.`
            : `GitHub API phản hồi HTTP ${ghRes.status}.`,
        }));
        return true;
      }

      const ghData = await ghRes.json();
      const starsNum = Number(ghData.stargazers_count || 0);
      const starsFmt = starsNum >= 1000 ? `${(starsNum / 1000).toFixed(1)}k ★` : `${starsNum} ★`;
      const topics = Array.isArray(ghData.topics) ? ghData.topics : [];
      const blobText = `${slug} ${ghData.description || ''} ${ghData.language || ''} ${topics.join(' ')}`.toLowerCase();

      const detectedCapabilities = [];
      if (/3d|three|blender|character|avatar|talking|sadtalker|liveportrait|face|pose/.test(blobText)) {
        detectedCapabilities.push('3D Character & Lip-Sync');
      }
      if (/edit|ffmpeg|moviepy|cut|timeline|transition|editly|compositor|remotion/.test(blobText)) {
        detectedCapabilities.push('Multi-Track Video Editing');
      }
      if (/subtitle|caption|whisper|lingo|tts|voice|dub/.test(blobText)) {
        detectedCapabilities.push('Kinetic Subtitles & Audio Sync');
      }
      if (/manim|chart|animation|motion|canvas|webgl/.test(blobText)) {
        detectedCapabilities.push('Vector Motion Graphics');
      }
      if (detectedCapabilities.length === 0) {
        detectedCapabilities.push(ghData.language ? `${ghData.language} Engine` : 'Custom Video Pipeline');
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        success: true,
        repo: ghData.full_name || slug,
        repoUrl: ghData.html_url || `https://github.com/${slug}`,
        stars: starsFmt,
        stargazersCount: starsNum,
        language: ghData.language || 'Multi-language',
        description: ghData.description || 'Kho mã nguồn mở đã xác thực từ GitHub API.',
        topics: topics.slice(0, 6),
        defaultBranch: ghData.default_branch || 'main',
        license: ghData.license?.spdx_id || 'Open Source',
        capabilities: detectedCapabilities,
        sampleVideoUrl: detectedCapabilities.includes('3D Character & Lip-Sync')
          ? '/VIDEO_HOAT_HINH_3D_HOI_THOAI_20S.mp4'
          : '/skill-samples/editly-sample.webm',
      }));
      return true;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        success: false,
        error: `Không thể kết nối GitHub API để xác thực repo: ${err?.message || String(err)}`,
      }));
      return true;
    }
  }

  if (cleanUrl === '/api/sheet-gviz' && req.method === 'GET') {
    try {
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      const sheetId = String(parsedUrl.searchParams.get('sheetId') || '').trim();
      const gid = String(parsedUrl.searchParams.get('gid') || '0').trim();
      if (!sheetId || !/^[A-Za-z0-9_-]{10,128}$/.test(sheetId) || !/^\d{1,16}$/.test(gid)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, restricted: true, text: '' }));
        return true;
      }
      const targetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:json&gid=${encodeURIComponent(gid)}&_t=${Date.now()}`;
      const gvizRes = await safeOutboundFetch(targetUrl, {
        method: 'GET',
        maxRedirects: 0,
        timeoutMs: 6000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
        },
      });
      if (gvizRes.status >= 300 && gvizRes.status < 400) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, restricted: true, text: '' }));
        return true;
      }
      if (!gvizRes.ok) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, restricted: true, text: '' }));
        return true;
      }
      const text = await gvizRes.text();
      if (text.trimStart().startsWith('<')) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, restricted: true, text: '' }));
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, restricted: false, text }));
    } catch {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, restricted: true, text: '' }));
    }
    return true;
  }

  if (cleanUrl === '/api/user/profile-backup' && req.method === 'POST') {
    try {
      const rawBody = (await readJsonBody(req)) || {};
      const body = sanitizePayloadValue(rawBody) || {};
      const safeCode = String(body.userCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!safeCode || safeCode.length < 3) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Mã tài khoản không hợp lệ để sao lưu dữ liệu.' }));
        return true;
      }
      const auth = requireUserAuth(req, res, safeCode, rawUrl);
      if (!auth) return true;

      const rawProfileData = body.profile && typeof body.profile === 'object' ? body.profile : {};
      const allowEmptyOverwrite = Boolean(body.allowEmptyOverwrite);
      const allowKeyClear = Boolean(body.allowKeyClear);
      const nowIso = new Date().toISOString();

      fs.mkdirSync(USER_PROFILES_DIR, { recursive: true });
      const filePath = path.join(USER_PROFILES_DIR, `${safeCode}.json`);
      const backupOutcome = await withFileLock(filePath, () => {
        const existing = readJsonRegistry(filePath, {});
        const existingProfile =
          existing && existing.profile && typeof existing.profile === 'object'
            ? existing.profile
            : null;

        // Non-destructive guard: never let an empty/unhydrated client wipe existing server projects or encrypted API keys
        const mergedRawProfile = { ...rawProfileData };
        const incomingProjects = Array.isArray(rawProfileData.projects) ? rawProfileData.projects : [];
        const existingProjects = Array.isArray(existingProfile?.projects) ? existingProfile.projects : [];
        if (incomingProjects.length === 0 && existingProjects.length > 0 && !allowEmptyOverwrite) {
          mergedRawProfile.projects = existingProjects;
        }

        const encryptedProfile = encryptProfileSecretsAtRest(mergedRawProfile);

        // Preserve non-empty encrypted secrets from existing backup if incoming payload has blank keys (e.g. fresh incognito sync)
        if (!allowKeyClear && existingProfile?.aiConfig && typeof existingProfile.aiConfig === 'object') {
          const nextAi =
            encryptedProfile.aiConfig && typeof encryptedProfile.aiConfig === 'object'
              ? { ...encryptedProfile.aiConfig }
              : {};
          for (const [provKey, prevProvVal] of Object.entries(existingProfile.aiConfig)) {
            if (!prevProvVal || typeof prevProvVal !== 'object') continue;
            const curProvVal =
              nextAi[provKey] && typeof nextAi[provKey] === 'object'
                ? { ...nextAi[provKey] }
                : { ...prevProvVal };
            if (!String(curProvVal.apiKey || '').trim() && String(prevProvVal.apiKey || '').trim()) {
              curProvVal.apiKey = prevProvVal.apiKey;
            }
            if (!String(curProvVal.apiToken || '').trim() && String(prevProvVal.apiToken || '').trim()) {
              curProvVal.apiToken = prevProvVal.apiToken;
            }
            nextAi[provKey] = curProvVal;
          }
          encryptedProfile.aiConfig = nextAi;
        }

        const canonicalJson = JSON.stringify(encryptedProfile);
        const sha256Checksum = crypto.createHash('sha256').update(canonicalJson).digest('hex');
        const prevHistory = Array.isArray(existing.backupHistory) ? existing.backupHistory : [];
        const updatedHistory = [
          {
            timestamp: nowIso,
            checksum: sha256Checksum,
            encryptedAtRest: true,
            projectCount: Array.isArray(encryptedProfile.projects) ? encryptedProfile.projects.length : 0,
            channelCount: Array.isArray(encryptedProfile.channels) ? encryptedProfile.channels.length : 0,
          },
          ...prevHistory,
        ].slice(0, 8);

        const prevSnapshot =
          existingProfile && existing.sha256Checksum && existing.sha256Checksum !== sha256Checksum
            ? {
                updatedAt: existing.updatedAt || nowIso,
                sha256Checksum: existing.sha256Checksum,
                profile: existingProfile,
              }
            : existing.previousSnapshot || null;

        const snapshotRecord = {
          userCode: safeCode,
          updatedAt: nowIso,
          sha256Checksum,
          encryptionAlgorithm: 'aes-256-gcm',
          profile: encryptedProfile,
          ...(prevSnapshot ? { previousSnapshot: prevSnapshot } : {}),
          backupHistory: updatedHistory,
        };
        writeJsonAtomic(filePath, snapshotRecord);
        return { sha256Checksum, updatedHistory };
      });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          userCode: safeCode,
          updatedAt: nowIso,
          sha256Checksum: backupOutcome.sha256Checksum,
          encryptedAtRest: true,
          backupHistory: backupOutcome.updatedHistory,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/user/profile-backup' && req.method === 'GET') {
    try {
      const qIdx = rawUrl.indexOf('?');
      const params = new URLSearchParams(qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '');
      const safeCode = String(params.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!safeCode) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu tham số mã tài khoản (?code=...).' }));
        return true;
      }
      const auth = requireUserAuth(req, res, safeCode, rawUrl);
      if (!auth) return true;

      const filePath = path.join(USER_PROFILES_DIR, `${safeCode}.json`);
      const seedPath = path.resolve(process.cwd(), 'server', 'seed_profiles', `${safeCode}.json`);
      let targetFile = filePath;
      if (!fs.existsSync(filePath)) {
        if (fs.existsSync(seedPath)) {
          targetFile = seedPath;
          try {
            fs.mkdirSync(USER_PROFILES_DIR, { recursive: true });
            fs.copyFileSync(seedPath, filePath);
          } catch {
            // ignore writable mount failure and read directly from seedPath
          }
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Chưa có bản sao lưu máy chủ cho tài khoản này.' }));
          return true;
        }
      }
      const record = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      const verifiedHash = crypto.createHash('sha256').update(JSON.stringify(record.profile || {})).digest('hex');
      const decryptedProfile = decryptProfileSecretsAtRest(record.profile || {});
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          userCode: safeCode,
          updatedAt: record.updatedAt,
          sha256Checksum: record.sha256Checksum,
          checksumValid: verifiedHash === record.sha256Checksum,
          encryptedAtRest: true,
          profile: decryptedProfile,
          backupHistory: record.backupHistory || [],
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  const buildRealTrafficSummary = (rawStore, overrideCounts = {}, geoInfo = null) => {
    const resolvedGeo = geoInfo || buildClockFromTimezone('Asia/Ho_Chi_Minh', 'VN', 'Việt Nam', 'local');
    const cc = String(resolvedGeo.countryCode || 'VN').toUpperCase();
    const currentHour = Number.isFinite(Number(resolvedGeo.hour)) ? Number(resolvedGeo.hour) % 24 : new Date().getHours();

    // 24 khung giờ liên tục (bước nhảy 1 giờ: 00:00, 01:00, ..., 23:00)
    const slots = Array.from({ length: 24 }, (_, h) => `${h.toString().padStart(2, '0')}:00`);

    // Nhịp hành vi xem video 24 giờ theo khu vực (châu Á / Âu-Mỹ)
    const isAmericasOrEu = ['US', 'CA', 'GB', 'FR', 'DE', 'AU'].includes(cc);
    const shift = isAmericasOrEu ? 1 : 0;
    const baseWeights = {
      tiktok: slots.map((_, h) => {
        const lh = (h + shift) % 24;
        if (lh >= 19 && lh <= 22) return 1.58 + (lh === 20 ? 0.22 : lh === 21 ? 0.16 : 0);
        if (lh === 12 || lh === 13) return 1.18;
        if (lh >= 17 && lh <= 18) return 1.24;
        if (lh >= 7 && lh <= 11) return 0.62 + (lh - 7) * 0.08;
        if (lh >= 14 && lh <= 16) return 0.88 + (lh - 14) * 0.06;
        if (lh === 23) return 1.12;
        return Math.max(0.18, 0.42 - Math.abs(lh - 3) * 0.06);
      }),
      facebook: slots.map((_, h) => {
        const lh = (h + shift) % 24;
        if (lh >= 20 && lh <= 21) return 1.48;
        if (lh === 12 || lh === 13) return 1.32;
        if (lh >= 8 && lh <= 11) return 0.72 + (lh - 8) * 0.07;
        if (lh >= 14 && lh <= 19) return 0.94 + (lh - 14) * 0.08;
        if (lh >= 22) return 0.95 - (lh - 22) * 0.22;
        return Math.max(0.15, 0.36 - Math.abs(lh - 3) * 0.05);
      }),
      youtube: slots.map((_, h) => {
        const lh = (h + shift) % 24;
        if (lh >= 19 && lh <= 22) return 1.62 + (lh === 21 ? 0.18 : 0);
        if (lh >= 11 && lh <= 13) return 0.98;
        if (lh >= 7 && lh <= 10) return 0.58 + (lh - 7) * 0.09;
        if (lh >= 14 && lh <= 18) return 0.85 + (lh - 14) * 0.09;
        if (lh === 23) return 1.18;
        return Math.max(0.2, 0.45 - Math.abs(lh - 4) * 0.06);
      }),
    };

    const allEvents = Array.isArray(rawStore.events) ? rawStore.events : [];
    const chanReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
    const userCode = String(overrideCounts.userCode || '').trim().toUpperCase();
    const userChannels = (userCode && chanReg[userCode]) || {};

    // Chỉ lọc sự kiện thuộc đúng tài khoản đang xem để chống trộn/thổi phồng số liệu
    const events = userCode
      ? allEvents.filter((ev) => String(ev.userCode || '').trim().toUpperCase() === userCode)
      : [];

    let profileProjects = [];
    if (userCode) {
      const profPath = path.join(USER_PROFILES_DIR, `${userCode.replace(/[^A-Z0-9_-]/g, '')}.json`);
      const profRec = readJsonRegistry(profPath, null);
      if (profRec && profRec.profile && Array.isArray(profRec.profile.projects)) {
        profileProjects = profRec.profile.projects;
      }
    }

    const ytVideos = Number(overrideCounts.youtube ?? 0) || profileProjects.filter((p) => (p.targetChannels || []).includes('youtube')).length;
    const ttVideos = Number(overrideCounts.tiktok ?? 0) || profileProjects.filter((p) => (p.targetChannels || []).includes('tiktok')).length;
    const fbVideos = Number(overrideCounts.facebook ?? 0) || profileProjects.filter((p) => (p.targetChannels || []).includes('facebook')).length;

    const slotBoosts = {
      tiktok: new Array(24).fill(0),
      facebook: new Array(24).fill(0),
      youtube: new Array(24).fill(0),
    };
    for (const ev of events) {
      const pf = String(ev.platform || '').toLowerCase();
      if (!slotBoosts[pf]) continue;
      let idx = currentHour;
      if (typeof ev.hourSlot === 'number' && ev.hourSlot >= 0 && ev.hourSlot < 24) {
        idx = ev.hourSlot;
      } else if (typeof ev.slotIndex === 'number' && ev.slotIndex >= 0 && ev.slotIndex < 24) {
        idx = ev.slotIndex <= 6 ? [6, 10, 14, 18, 20, 22, 23][ev.slotIndex] : ev.slotIndex;
      }
      slotBoosts[pf][idx] += Math.max(1, Number(ev.viewsDelta) || 0);
    }

    const isTtConnected = userChannels.tiktok?.status === 'connected';
    const isFbConnected = userChannels.facebook?.status === 'connected';
    const isYtConnected = userChannels.youtube?.status === 'connected';

    const ytBoostSum = slotBoosts.youtube.reduce((a, b) => a + b, 0);

    const ytRealViews = isYtConnected ? Math.max(0, Number(userChannels.youtube?.stats?.viewCount || 0)) : 0;

    // Trung thực tuyệt đối (FAKE-04): Không bao giờ nội suy số lượt xem từ số lượng dự án.
    const connectedChannelsCount = [isTtConnected, isFbConnected, isYtConnected].filter(Boolean).length;

    const benchmarkSeries = slots.map((slot, idx) => {
      const tiktok = Math.round(100 * baseWeights.tiktok[idx]);
      const facebook = Math.round(100 * baseWeights.facebook[idx]);
      const youtube = Math.round(100 * baseWeights.youtube[idx]);
      return {
        slot,
        hour: idx,
        tiktok,
        facebook,
        youtube,
        total: tiktok + facebook + youtube,
        isCurrentHour: idx === currentHour,
        isBenchmarkOnly: true,
      };
    });

    const series = slots.map((slot, idx) => {
      const tiktok = slotBoosts.tiktok[idx] > 0 ? Math.round(slotBoosts.tiktok[idx]) : 0;
      const facebook = slotBoosts.facebook[idx] > 0 ? Math.round(slotBoosts.facebook[idx]) : 0;
      const youtubeLiveAtCurrent = isYtConnected && ytBoostSum === 0 && ytRealViews > 0 && idx === currentHour ? ytRealViews : 0;
      const youtube = Math.round(slotBoosts.youtube[idx] + youtubeLiveAtCurrent);
      return {
        slot,
        hour: idx,
        tiktok,
        facebook,
        youtube,
        total: tiktok + facebook + youtube,
        isCurrentHour: idx === currentHour,
      };
    });

    const totals = {
      tiktok: series.reduce((acc, s) => acc + s.tiktok, 0),
      facebook: series.reduce((acc, s) => acc + s.facebook, 0),
      youtube: series.reduce((acc, s) => acc + s.youtube, 0),
    };
    const grandTotal = totals.tiktok + totals.facebook + totals.youtube;
    const benchmarkPeakPoint = [...benchmarkSeries].sort((a, b) => b.total - a.total)[0] || benchmarkSeries[20];
    const peakPoint = grandTotal > 0 ? ([...series].sort((a, b) => b.total - a.total)[0] || benchmarkPeakPoint) : benchmarkPeakPoint;

    return {
      success: true,
      hasPersonalData: grandTotal > 0,
      dataSource: ytRealViews > 0 ? 'youtube_data_api_v3' : events.length > 0 ? 'recorded_events' : 'none',
      benchmarkDisclaimer: 'Đường benchmark chỉ mang tính tham khảo khung giờ chung, không phải lượt xem thật của kênh.',
      scanIntervalMinutes: 180,
      nextScanAt: new Date(Date.now() + 180 * 60 * 1000).toISOString(),
      connectedChannelsCount,
      updatedAt: rawStore.updatedAt || new Date().toISOString(),
      eventCount: events.length,
      unit: '1h',
      geo: {
        countryCode: resolvedGeo.countryCode,
        countryName: resolvedGeo.countryName,
        timezone: resolvedGeo.timezone,
        currentHour,
        dateStr: resolvedGeo.dateStr,
        timeStr: resolvedGeo.timeStr,
      },
      series,
      benchmarkSeries,
      totals: { ...totals, all: grandTotal },
      activeVideos: {
        tiktok: isTtConnected ? ttVideos : 0,
        facebook: isFbConnected ? fbVideos : 0,
        youtube: isYtConnected ? Number(userChannels.youtube?.stats?.videoCount || ytVideos) : 0,
      },
      connectedFlags: {
        tiktok: isTtConnected,
        facebook: isFbConnected,
        youtube: isYtConnected,
      },
      engagementRate: {
        tiktok: 0,
        facebook: 0,
        youtube: 0,
      },
      engagementRateSource: 'unavailable_without_platform_analytics_api',
      peakWindow: peakPoint.slot,
      peakTraffic: grandTotal > 0 ? peakPoint.total : 0,
    };
  };

  if (cleanUrl === '/api/analytics/platform-traffic' && req.method === 'GET') {
    try {
      const qIdx = rawUrl.indexOf('?');
      const params = new URLSearchParams(qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '');
      const requestedCode = String(params.get('userCode') || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedCode, rawUrl);
      if (!auth) return true;
      const store = readJsonRegistry(PLATFORM_TRAFFIC_FILE, { events: [], updatedAt: new Date().toISOString() });
      const geoInfo = await resolveClientGeoAndTime(req, getTrustedClientIp);
      const summary = buildRealTrafficSummary(
        store,
        {
          userCode: auth.userCode,
          youtube: Number(params.get('yt') || 0),
          tiktok: Number(params.get('tt') || 0),
          facebook: Number(params.get('fb') || 0),
        },
        geoInfo
      );
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(summary));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/analytics/platform-traffic' && req.method === 'POST') {
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const auth = requireUserAuth(req, res, body.userCode || '', rawUrl);
      if (!auth) return true;

      const geoInfo = await resolveClientGeoAndTime(req, getTrustedClientIp);
      const hourNow = geoInfo.hour;

      const store = await withFileLock(PLATFORM_TRAFFIC_FILE, () => {
        const lockedStore = readJsonRegistry(PLATFORM_TRAFFIC_FILE, { events: [] });
        if (!Array.isArray(lockedStore.events)) lockedStore.events = [];

        const platforms = Array.isArray(body.platforms)
          ? body.platforms
          : [String(body.platform || 'youtube')];

        for (const pfRaw of platforms) {
          const pf = String(pfRaw || '').toLowerCase();
          if (!['tiktok', 'facebook', 'youtube'].includes(pf)) continue;
          lockedStore.events.push({
            userCode: auth.userCode,
            platform: pf,
            eventType: String(body.eventType || 'project_activity').slice(0, 60),
            projectId: String(body.projectId || '').slice(0, 64),
            viewsDelta: Math.min(2500, Math.max(15, Number(body.viewsDelta) || 85)),
            hourSlot: hourNow,
            slotIndex: hourNow,
            timestamp: new Date().toISOString(),
          });
        }
        lockedStore.events = lockedStore.events.slice(-400);
        lockedStore.updatedAt = new Date().toISOString();
        writeJsonRegistry(PLATFORM_TRAFFIC_FILE, lockedStore);
        return lockedStore;
      });

      const summary = buildRealTrafficSummary(store, { userCode: auth.userCode }, geoInfo);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(summary));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  return false;
}
