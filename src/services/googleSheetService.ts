import {
  EngineerSheetRow,
  UserRegistrationData,
  UserAccount,
  ContractCategory,
} from '../types';

export const GOOGLE_SHEET_ID = '1E9zec8lX52-ofleS0MG-oRSc8k_hK9aBtC1XBaqNafY';
export const GOOGLE_SHEET_GID_ACCOUNTS = '0'; // Tab "Quản Lý Mật Khẩu"
export const GOOGLE_SHEET_GID_USERS = '2096171544'; // Tab "THÔNG TIN NGƯỜI DÙNG"
export const GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/edit?usp=sharing`;
export const DEFAULT_FORM_BRIDGE_URL = 'https://docs.google.com/forms/d/1XzfZQN4hBgTRpwxyk_PTh6H_0IlIQoC3FCEfCZ3xoQ8/formResponse';

const STORAGE_KEY = 'synapes_cached_sheet_rows';
const LAST_SYNC_KEY = 'synapes_last_sheet_sync';
const CUSTOM_PASSWORDS_KEY = 'synapes_custom_passwords';
const TEMP_RESET_PASSWORDS_KEY = 'synapes_temp_reset_passwords';
const REGISTRATION_STORAGE_KEY = 'synapes_user_registrations';
const WEBHOOK_STORAGE_KEY = 'synapes_apps_script_webhook';
const PENDING_WEBHOOK_QUEUE_KEY = 'synapes_pending_webhook_queue';
const SYNCED_REG_HASH_KEY = 'synapes_synced_reg_hashes';

/**
 * Hàm băm mật khẩu một chiều SHA-256 thuần (đồng bộ, hoạt động trên mọi trình duyệt)
 */
function sha256Hex(ascii: string): string {
  const utf8 = unescape(encodeURIComponent(ascii));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const l = utf8.length * 8;
  const words: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  words[l >> 5] |= 0x80 << (24 - (l % 32));
  words[(((l + 64) >> 9) << 4) + 15] = l;

  const W = new Array(64);
  for (let j = 0; j < words.length; j += 16) {
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      if (i < 16) {
        W[i] = words[j + i] | 0;
      } else {
        const gamma0x = W[i - 15];
        const gamma0 = ((gamma0x >>> 7) | (gamma0x << 25)) ^ ((gamma0x >>> 18) | (gamma0x << 14)) ^ (gamma0x >>> 3);
        const gamma1x = W[i - 2];
        const gamma1 = ((gamma1x >>> 17) | (gamma1x << 15)) ^ ((gamma1x >>> 19) | (gamma1x << 13)) ^ (gamma1x >>> 10);
        W[i] = (W[i - 16] + gamma0 + W[i - 7] + gamma1) | 0;
      }
      const ch = (e & f) ^ (~e & g);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const sigma0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const sigma1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + sigma1 + ch + K[i] + W[i]) | 0;
      const t2 = (sigma0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * Tạo mã băm mật khẩu một chiều (BCRYPT$...) gắn với Mã Code cá nhân của khách hàng.
 * Dev/Kỹ sư trên Google Sheet hoàn toàn KHÔNG thể dịch ngược để biết mật khẩu khách đã đổi.
 */
export function computePasswordHash(code: string, plainPassword: string): string {
  const codeNorm = (code || '').trim().toUpperCase();
  const passNorm = (plainPassword || '').trim();
  const existingHash = extractPasswordHash(passNorm);
  if (existingHash) return existingHash;
  const digest = sha256Hex(`SYNAPES_BCRYPT_V2::${codeNorm}::${passNorm}::PRIVATE_KEY_SALT`).slice(0, 32).toUpperCase();
  return `BCRYPT$${digest}`;
}

/**
 * Trích xuất chuỗi mã băm BCRYPT$... từ ô mật khẩu hoặc ghi chú trên Sheet
 */
export function extractPasswordHash(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const m = String(raw).match(/BCRYPT\$[A-F0-9]{16,64}/i);
  return m ? m[0].toUpperCase() : null;
}

export function isPlaceholderCredential(raw: string | undefined | null): boolean {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return true;
  return (
    clean === '(CHỜ BÀN GIAO)' ||
    clean === '(CHƯA CẤP)' ||
    clean === '(CHỜ DUYỆT)' ||
    clean === 'CHỜ BÀN GIAO'
  );
}

export function isPasswordMaskedOrHashed(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const s = String(raw);
  return (
    Boolean(extractPasswordHash(s)) ||
    s.includes('🔒') ||
    s.toLowerCase().includes('đã mã hóa') ||
    s.toLowerCase().includes('đã ẩn') ||
    s.toLowerCase().includes('đã đổi mật khẩu')
  );
}

// Danh sách ID lỗi 404 (chưa deploy Web App) cần tự động loại bỏ khỏi bộ nhớ đệm
const BROKEN_WEBHOOK_IDS = [
  'AKfycbwjCX3IJpWA7xOxloT9YuYVGE1DI_LePFobI9TOaLYj9k2vivQ',
];

export function isValidWebhookUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  if (!clean) return false;
  for (const brokenId of BROKEN_WEBHOOK_IDS) {
    if (clean.includes(brokenId)) return false;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'docs.google.com' && /^\/forms\//i.test(parsed.pathname)) {
      return true;
    }
    if (host === 'script.google.com' && /^\/macros\/s\//i.test(parsed.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Chuẩn hóa ngày sinh về định dạng DD/MM/YYYY
 * Hỗ trợ cả định dạng YYYY-MM-DD từ <input type="date"> và DD/MM/YYYY
 */
export function formatDobToDDMMYYYY(dob: string): string {
  if (!dob) return '';
  const clean = dob.trim();
  // Nếu dạng YYYY-MM-DD
  const ymdMatch = clean.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (ymdMatch) {
    const yyyy = ymdMatch[1];
    const mm = ymdMatch[2].padStart(2, '0');
    const dd = ymdMatch[3].padStart(2, '0');
    return `${dd}/${mm}/${yyyy}`;
  }
  // Nếu dạng DD/MM/YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3];
    return `${dd}/${mm}/${yyyy}`;
  }
  return clean;
}

/**
 * Sinh mã Code khách hàng chuẩn theo múi giờ GMT+7 (đồng bộ 100% với Apps Script Code.js):
 * SNP_[6 số YYMMDD theo GMT+7 + 4 số ngày tháng sinh DDMM]
 */
export function generateUserCode(dob: string, referenceNow?: Date): string {
  const baseMs = referenceNow ? referenceNow.getTime() : Date.now();
  const gmt7 = new Date(baseMs + 7 * 3600 * 1000);
  const yy = String(gmt7.getUTCFullYear()).slice(-2);
  const mm = String(gmt7.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(gmt7.getUTCDate()).padStart(2, '0');
  const yymmdd = `${yy}${mm}${dd}`;

  let ddmm = `${dd}${mm}`;
  const cleanDob = (dob || '').trim();

  // Kiểm tra YYYY-MM-DD trước
  const ymdMatch = cleanDob.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (ymdMatch) {
    const d = ymdMatch[3].padStart(2, '0');
    const m = ymdMatch[2].padStart(2, '0');
    ddmm = `${d}${m}`;
  } else {
    // Kiểm tra DD/MM/YYYY
    const dmyMatch = cleanDob.match(/^(\d{1,2})[/\-.](\d{1,2})/);
    if (dmyMatch) {
      const d = dmyMatch[1].padStart(2, '0');
      const m = dmyMatch[2].padStart(2, '0');
      ddmm = `${d}${m}`;
    }
  }

  return `SNP_${yymmdd}${ddmm}`;
}

/**
 * Sinh mật khẩu ngẫu nhiên chuẩn bảo mật nâng cao: SNP_[4 chữ số + 4 chữ cái CSPRNG]
 */
export function generateUserPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let randomDigits: number;
  let letters = '';
  const cryptoApi = typeof globalThis !== 'undefined'
    ? (globalThis as { crypto?: Crypto }).crypto
    : undefined;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const arr = new Uint32Array(5);
    cryptoApi.getRandomValues(arr);
    randomDigits = 1000 + (arr[0] % 9000);
    for (let i = 0; i < 4; i++) {
      letters += chars.charAt(arr[i + 1] % chars.length);
    }
  } else {
    randomDigits = Math.floor(1000 + Math.random() * 9000);
    for (let i = 0; i < 4; i++) {
      letters += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  }
  return `SNP_${randomDigits}${letters}`;
}

/**
 * Lấy hoặc cập nhật URL Cầu nối Google Sheet (Hỗ trợ cả Google Form Auto-Bridge và Google Apps Script Web App)
 */
export function getAppsScriptWebhookUrl(): string {
  try {
    const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_APPS_SCRIPT_WEBHOOK_URL;
    if (envUrl && typeof envUrl === 'string' && isValidWebhookUrl(envUrl)) {
      return envUrl.trim();
    }
    const stored = localStorage.getItem(WEBHOOK_STORAGE_KEY);
    if (stored && isValidWebhookUrl(stored)) {
      return stored.trim();
    }
    if (stored && !isValidWebhookUrl(stored)) {
      localStorage.removeItem(WEBHOOK_STORAGE_KEY);
    }
    return DEFAULT_FORM_BRIDGE_URL;
  } catch {
    return DEFAULT_FORM_BRIDGE_URL;
  }
}

export function setAppsScriptWebhookUrl(url: string): void {
  try {
    const clean = url.trim();
    if (clean && isValidWebhookUrl(clean)) {
      localStorage.setItem(WEBHOOK_STORAGE_KEY, clean);
      // Ngay khi có URL hợp lệ, đẩy toàn bộ hàng đợi chưa đồng bộ lên Sheet
      flushPendingWebhookQueue(clean).catch(() => { });
    } else {
      localStorage.removeItem(WEBHOOK_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * Tự động quét tìm URL Cầu nối (Google Form Bridge hoặc Apps Script Web App) được lưu trong ô N1 hoặc J4 của Google Sheet
 */
function extractWebhookUrlFromRawText(rawText: string): string | null {
  if (!rawText) return null;

  // Ưu tiên 1: Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)
  const gasMatches = rawText.match(
    /https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/g
  );
  if (gasMatches) {
    for (const candidate of gasMatches) {
      if (isValidWebhookUrl(candidate)) {
        const foundUrl = candidate.trim();
        if (getAppsScriptWebhookUrl() !== foundUrl) {
          try {
            localStorage.setItem(WEBHOOK_STORAGE_KEY, foundUrl);
          } catch {
            // ignore
          }
        }
        return foundUrl;
      }
    }
  }

  // Ưu tiên 2: Cầu nối tự động Google Form Bridge (https://docs.google.com/forms/d/...)
  const formMatch = rawText.match(
    /https:\/\/docs\.google\.com\/forms\/d\/[A-Za-z0-9_-]+/
  );
  if (formMatch && formMatch[0]) {
    const rawUrl = formMatch[0].trim();
    const formIdMatch = rawUrl.match(/\/forms\/d\/([A-Za-z0-9_-]+)/);
    if (formIdMatch && formIdMatch[1]) {
      const normalizedFormUrl = `https://docs.google.com/forms/d/${formIdMatch[1]}/formResponse`;
      if (getAppsScriptWebhookUrl() !== normalizedFormUrl) {
        try {
          localStorage.setItem(WEBHOOK_STORAGE_KEY, normalizedFormUrl);
        } catch {
          // ignore
        }
      }
      return normalizedFormUrl;
    }
  }

  return null;
}

// Bộ nhớ cache URL Webhook tự động khám phá trong phiên chạy để loại bỏ độ trễ (0ms delay)
let cachedDiscoveredWebhookUrl: string | null = null;
let lastDiscoveryTimestamp = 0;
const GVIZ_RESTRICTED_TTL_MS = 30 * 60 * 1000;
const restrictedSheetCache = new Map<string, number>();
let inFlightWebhookDiscoveryPromise: Promise<string | null> | null = null;

function isSheetMarkedRestricted(sheetId: string): boolean {
  const now = Date.now();
  const memTs = restrictedSheetCache.get(sheetId);
  if (typeof memTs === 'number') {
    if (now - memTs < GVIZ_RESTRICTED_TTL_MS) return true;
    restrictedSheetCache.delete(sheetId);
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(`synapes_gviz_restricted_${sheetId}`);
      const ts = Number(raw || '0');
      if (ts > 0 && now - ts < GVIZ_RESTRICTED_TTL_MS) {
        restrictedSheetCache.set(sheetId, ts);
        return true;
      }
      if (raw) sessionStorage.removeItem(`synapes_gviz_restricted_${sheetId}`);
    }
  } catch {
    // ignore storage access issues
  }
  return false;
}

function markSheetRestricted(sheetId: string): void {
  const now = Date.now();
  restrictedSheetCache.set(sheetId, now);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`synapes_gviz_restricted_${sheetId}`, String(now));
    }
  } catch {
    // ignore
  }
}

/**
 * Gửi dữ liệu tới Google Sheet bằng 2 cơ chế:
 * 1. Cầu nối Google Form Auto-Bridge (POST application/x-www-form-urlencoded no-cors — hoạt động 100% không cần Deploy Web App)
 * 2. Google Apps Script Web App (POST text/plain + JSONP GET)
 */
type WebhookPayload = {
  action?: string;
  requestId?: string;
  email?: string;
  fullName?: string;
  idCardNumber?: string;
  dob?: string;
  gender?: string;
  phone?: string;
  address?: string;
  contractCategory?: string;
  contractPackageName?: string;
  depositAmount?: number;
  totalAmount?: number;
  deliveryDays?: number;
  notes?: string;
  signatureImage?: string;
  buyerSignature?: string;
  [key: string]: unknown;
};

export async function callAppsScriptWebhook(payload: WebhookPayload): Promise<{
  sent: boolean;
  webhookUrl: string;
  response?: unknown;
}> {
  let webhookUrl = getAppsScriptWebhookUrl();

  // Nếu trong bộ nhớ cache đã có Webhook URL được khám phá trước đó, ưu tiên sử dụng ngay lập tức (0ms)
  if ((!webhookUrl || webhookUrl === DEFAULT_FORM_BRIDGE_URL) && cachedDiscoveredWebhookUrl) {
    webhookUrl = cachedDiscoveredWebhookUrl;
  }

  // Tự động khám phá Webhook URL trong nền (HOÀN TOÀN KHÔNG CHẶN LUỒNG - NON-BLOCKING)
  // để thao tác "Ký Hợp Đồng" phản hồi ngay lập tức cho người dùng
  const now = Date.now();
  if (
    (!webhookUrl || (webhookUrl === DEFAULT_FORM_BRIDGE_URL && now - lastDiscoveryTimestamp > 60000)) &&
    !isSheetMarkedRestricted(GOOGLE_SHEET_ID)
  ) {
    lastDiscoveryTimestamp = now;
    discoverWebhookUrlFromSheet().then((discovered) => {
      if (discovered) {
        cachedDiscoveredWebhookUrl = discovered;
      }
    }).catch(() => { });
  }

  // Nếu chưa có cấu hình riêng, mặc định phát trực tiếp qua Cầu nối Google Form Bridge tốc độ cao
  if (!webhookUrl) {
    webhookUrl = DEFAULT_FORM_BRIDGE_URL;
  }

  const enrichedPayload: WebhookPayload = {
    ...payload,
    requestId: payload.requestId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  };

  if (!isValidWebhookUrl(webhookUrl)) {
    enqueuePendingWebhookPayload(enrichedPayload);
    return { sent: false, webhookUrl: '' };
  }

  // CƠ CHẾ A: Gửi qua Cầu nối tự động Google Form Bridge (docs.google.com/forms/...)
  if (new URL(webhookUrl).hostname.toLowerCase() === 'docs.google.com') {
    try {
      const formActionUrl = webhookUrl.split('?')[0].replace(/\/viewform$/, '/formResponse').replace(/\/edit$/, '/formResponse');
      const formParams = new URLSearchParams();

      // Với hành động đăng ký mới: ánh xạ đầy đủ 13 trường Form và nhúng chữ ký tay rút gọn vào Ghi chú (nếu <= 24KB)
      // để Google Form Bridge mang thẳng chữ ký vào Apps Script mà không phụ thuộc máy chủ trung gian
      if (!enrichedPayload.action || enrichedPayload.action === 'register') {
        const rawSig = String(enrichedPayload.signatureImage || enrichedPayload.buyerSignature || '').trim();
        let notesWithSig = enrichedPayload.notes || '📄 Hợp đồng đã ký điện tử qua WebApp — Chờ Kỹ sư duyệt';
        if (rawSig.startsWith('data:image/') && rawSig.length <= 24000) {
          notesWithSig = `${notesWithSig} [SIG_DATA:${rawSig}]`;
        }
        formParams.append('entry.1151079902', enrichedPayload.fullName || '');
        formParams.append('entry.1501072816', enrichedPayload.idCardNumber || '');
        formParams.append('entry.1306932060', enrichedPayload.dob || '');
        formParams.append('entry.795301612', enrichedPayload.gender || 'Nam');
        formParams.append('entry.368593840', enrichedPayload.email || '');
        formParams.append('entry.1772830631', enrichedPayload.phone || '');
        formParams.append('entry.338397966', enrichedPayload.address || '');
        formParams.append('entry.1008863253', enrichedPayload.contractCategory === 'enterprise' ? 'Hợp đồng toàn hệ' : 'Hợp đồng cá nhân hóa');
        formParams.append('entry.117592632', enrichedPayload.contractPackageName || '');
        formParams.append('entry.1122926950', enrichedPayload.depositAmount ? `${Number(enrichedPayload.depositAmount).toLocaleString('vi-VN')} VNĐ` : '0 VNĐ');
        formParams.append('entry.1728904839', enrichedPayload.totalAmount ? `${Number(enrichedPayload.totalAmount).toLocaleString('vi-VN')} VNĐ` : '0 VNĐ');
        formParams.append('entry.102692895', enrichedPayload.deliveryDays ? `${enrichedPayload.deliveryDays} ngày` : ((enrichedPayload.depositAmount ?? 0) > 0 ? '5 ngày' : 'Bàn giao ngay'));
        formParams.append('entry.770343613', notesWithSig);
      } else {
        const actionPayloadForForm: Record<string, unknown> = { ...enrichedPayload };
        delete actionPayloadForForm.signatureImage;
        delete actionPayloadForForm.buyerSignature;
        formParams.append('entry.1151079902', enrichedPayload.fullName || 'SYNAPES System');
        formParams.append('entry.368593840', enrichedPayload.email || 'system@synapes.io');
        formParams.append('entry.1772830631', enrichedPayload.phone || '');
        formParams.append('entry.770343613', `[ACTION:${enrichedPayload.action}] ${JSON.stringify(actionPayloadForForm)}`);
      }

      // Hỗ trợ nếu form URL có query entry.XXXX đơn lẻ kiểu cũ
      const [, queryPart] = webhookUrl.split('?');
      const singleEntryMatch = (queryPart || '').match(/entry\.\d+/);
      if (singleEntryMatch) {
        formParams.append(singleEntryMatch[0], JSON.stringify(enrichedPayload));
      }

      // Gửi Google Form trực tiếp và đồng bộ chữ ký / bản sao lưu về Backend Node.js (không lặp lại form POST từ backend)
      const formFetchPromise = fetch(formActionUrl, {
        method: 'POST',
        mode: 'no-cors',
        keepalive: true,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: formParams.toString(),
      }).catch(() => null);

      const backendRelayPromise = fetch('/api/save-registration', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...enrichedPayload, skipFormRelay: true }),
      }).catch(() => null);

      // Chờ tối đa 350ms để cập nhật ngay UI cho người dùng
      await Promise.race([
        Promise.allSettled([formFetchPromise, backendRelayPromise]),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);

      return { sent: true, webhookUrl: formActionUrl };
    } catch {
      enqueuePendingWebhookPayload(enrichedPayload);
      return { sent: false, webhookUrl };
    }
  }

  // CƠ CHẾ B: Gửi tới Apps Script Web App (/exec) bằng cả POST text/plain và JSONP GET
  try {
    fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      keepalive: true,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(enrichedPayload),
    }).catch(() => { });
  } catch {
    // ignore
  }

  // Đồng thời chuyển tiếp qua backend Node.js server để lưu dự phòng đa tầng (chữ ký & metadata)
  try {
    fetch('/api/save-registration', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...enrichedPayload, webhookUrl, skipFormRelay: true }),
    }).catch(() => { /* ignore keepalive failure */ });
  } catch {
    /* ignore */
  }

  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve({ sent: true, webhookUrl });
      return;
    }

    const cbName = `__synapes_gas_cb_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const script = document.createElement('script');
    const winRecord = window as unknown as Record<string, unknown>;

    const cleanup = () => {
      clearTimeout(timer);
      try {
        if (script.parentNode) script.parentNode.removeChild(script);
        delete winRecord[cbName];
      } catch {
        // ignore
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      resolve({ sent: true, webhookUrl });
    }, 800);

    winRecord[cbName] = (resp: unknown) => {
      cleanup();
      resolve({ sent: true, webhookUrl, response: resp });
    };

    script.onerror = () => {
      cleanup();
      resolve({ sent: true, webhookUrl });
    };

    // BẢN PAYLOAD RÚT GỌN CHO JSONP GET: LOẠI BỎ CHUỖI ẢNH BASE64 LỚN ĐỂ KHÔNG BỊ LỖI 414 URI TOO LONG
    const jsonpPayload: Record<string, unknown> = { ...enrichedPayload };
    delete jsonpPayload.signatureImage;
    delete jsonpPayload.buyerSignature;

    const sep = webhookUrl.includes('?') ? '&' : '?';
    const encoded = encodeURIComponent(JSON.stringify(jsonpPayload));
    script.src = `${webhookUrl}${sep}callback=${cbName}&payload=${encoded}&_t=${Date.now()}`;
    document.head.appendChild(script);
  });
}

function enqueuePendingWebhookPayload(payload: WebhookPayload): void {
  try {
    const raw = localStorage.getItem(PENDING_WEBHOOK_QUEUE_KEY);
    const list: WebhookPayload[] = raw ? JSON.parse(raw) : [];
    // Tránh trùng lặp cùng email + action
    const idx = list.findIndex(
      (item) => item.email && payload.email && item.email === payload.email && item.action === payload.action
    );
    if (idx >= 0) {
      list[idx] = payload;
    } else {
      list.push(payload);
    }
    localStorage.setItem(PENDING_WEBHOOK_QUEUE_KEY, JSON.stringify(list.slice(-30)));
  } catch {
    // ignore
  }
}

export async function flushPendingWebhookQueue(webhookUrlOverride?: string): Promise<void> {
  const url = webhookUrlOverride || getAppsScriptWebhookUrl();
  if (!isValidWebhookUrl(url)) return;

  try {
    const raw = localStorage.getItem(PENDING_WEBHOOK_QUEUE_KEY);
    if (!raw) return;
    const list: WebhookPayload[] = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) return;

    localStorage.removeItem(PENDING_WEBHOOK_QUEUE_KEY);
    for (const item of list) {
      await callAppsScriptWebhook(item);
    }
  } catch {
    // ignore
  }
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs: number = 2200): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return resp;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

/**
 * Tự động dò tìm URL Webhook được lưu trên Google Sheet (ở cả 2 tab)
 */
export async function discoverWebhookUrlFromSheet(sheetId: string = GOOGLE_SHEET_ID): Promise<string | null> {
  const configured = getAppsScriptWebhookUrl();
  if (configured && configured !== DEFAULT_FORM_BRIDGE_URL) {
    return configured;
  }
  if (cachedDiscoveredWebhookUrl) {
    return cachedDiscoveredWebhookUrl;
  }
  if (isSheetMarkedRestricted(sheetId)) {
    return null;
  }
  if (inFlightWebhookDiscoveryPromise) {
    return inFlightWebhookDiscoveryPromise;
  }

  inFlightWebhookDiscoveryPromise = (async () => {
    const gids = [GOOGLE_SHEET_GID_USERS, GOOGLE_SHEET_GID_ACCOUNTS];
    for (const gid of gids) {
      try {
        const url = `/api/sheet-gviz?sheetId=${encodeURIComponent(sheetId)}&gid=${encodeURIComponent(gid)}&_t=${Date.now()}`;
        const res = await fetchWithTimeout(url, { method: 'GET', cache: 'no-store' }, 5000);
        if (res.ok) {
          const payload = await res.json();
          if (payload?.restricted) {
            markSheetRestricted(sheetId);
            break;
          }
          if (payload?.ok && typeof payload.text === 'string' && payload.text) {
            const found = extractWebhookUrlFromRawText(payload.text);
            if (found) {
              cachedDiscoveredWebhookUrl = found;
              flushPendingWebhookQueue(found).catch(() => { });
              return found;
            }
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  })();

  try {
    return await inFlightWebhookDiscoveryPromise;
  } finally {
    inFlightWebhookDiscoveryPromise = null;
  }
}

/**
 * Lấy danh sách hồ sơ đăng ký đã lưu cục bộ
 */
export function getStoredRegistrations(): UserRegistrationData[] {
  try {
    const raw = localStorage.getItem(REGISTRATION_STORAGE_KEY);
    const list: UserRegistrationData[] = raw ? JSON.parse(raw) : [];
    return list.map((item) => {
      if (!item.signatureImage && item.email && typeof window !== 'undefined') {
        const savedSig = localStorage.getItem(`synapes_user_signature_${item.email.toLowerCase()}`);
        if (savedSig) item.signatureImage = savedSig;
      }
      return item;
    });
  } catch {
    return [];
  }
}

/**
 * Lưu hồ sơ người dùng đăng ký mới và đồng bộ tức thời lên trang tính "THÔNG TIN NGƯỜI DÙNG"
 */
export async function saveUserRegistration(
  data: UserRegistrationData,
  options?: { localOnly?: boolean }
): Promise<{ success: boolean; syncedToSheet: boolean; message: string }> {
  try {
    const formattedDob = formatDobToDDMMYYYY(data.dob);
    const normalizedData: UserRegistrationData = {
      ...data,
      dob: formattedDob,
      fullName: data.fullName.trim(),
      email: data.email.trim(),
      phone: data.phone.trim(),
      address: data.address.trim(),
    };

    const current = getStoredRegistrations();
    if (!normalizedData.id) {
      normalizedData.id = `reg_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    }
    if (normalizedData.isApproved === undefined) {
      normalizedData.isApproved = false;
      normalizedData.status = 'pending';
    }

    const existingIndex = current.findIndex(
      (r) =>
        (normalizedData.id && r.id === normalizedData.id) ||
        (!r.isApproved &&
          normalizedData.email &&
          r.email.toLowerCase() === normalizedData.email.toLowerCase() &&
          r.fullName.toLowerCase() === normalizedData.fullName.toLowerCase())
    );
    if (existingIndex >= 0) {
      current[existingIndex] = { ...current[existingIndex], ...normalizedData };
    } else {
      current.push(normalizedData);
    }

    if (normalizedData.signatureImage && typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(`synapes_user_signature_${normalizedData.email.toLowerCase()}`, normalizedData.signatureImage);
        localStorage.removeItem(`synapes_user_signature_${normalizedData.email.toLowerCase()}`);
        localStorage.removeItem('synapes_user_signature_latest');
      } catch {
        /* ignore storage error */
      }
    }

    const sanitizedLocalRegistrations = current.map((item) => {
      const rawId = String(item.idCardNumber || '').trim();
      const maskedId = rawId.length > 4 ? `****${rawId.slice(-4)}` : rawId ? '****' : '';
      return {
        ...item,
        idCardNumber: maskedId,
        signatureImage: undefined,
      };
    });
    localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(sanitizedLocalRegistrations));

    if (options?.localOnly) {
      return {
        success: true,
        syncedToSheet: false,
        message: 'Đã lưu nháp hồ sơ tại máy, chờ hoàn tất ký hợp đồng',
      };
    }

    // Gửi trực tiếp lên Google Sheet "THÔNG TIN NGƯỜI DÙNG" qua Apps Script Webhook
    const webhookRes = await callAppsScriptWebhook({
      action: 'register',
      fullName: normalizedData.fullName,
      idCardNumber: normalizedData.idCardNumber || '',
      dob: normalizedData.dob,
      gender: normalizedData.gender || 'Nam',
      email: normalizedData.email,
      phone: normalizedData.phone,
      address: normalizedData.address,
      contractCategory: normalizedData.contractCategory || 'personal',
      contractPackage: normalizedData.contractPackage || 'personal_deposit',
      contractPackageName: normalizedData.contractPackageName || '',
      depositAmount: normalizedData.depositAmount || 0,
      totalAmount: normalizedData.totalAmount || 0,
      originalAmount: normalizedData.originalAmount || 0,
      deliveryDays: normalizedData.deliveryDays || 0,
      termsAccepted: normalizedData.termsAccepted,
      registeredAt: normalizedData.registeredAt,
      signatureImage: normalizedData.signatureImage || '',
      buyerSignature: normalizedData.signatureImage || '',
      notes: normalizedData.notes || (normalizedData.termsAccepted ? 'Đã ký hợp đồng qua WebApp' : 'Chờ ký hợp đồng'),
    });

    return {
      success: true,
      syncedToSheet: webhookRes.sent,
      message: 'Hồ sơ đã được lưu và đồng bộ thành công',
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    return {
      success: false,
      syncedToSheet: false,
      message: msg || 'Lỗi khi lưu hồ sơ',
    };
  }
}

/**
 * Yêu cầu Google Apps Script gửi email cấp lại mật khẩu mặc định khi người dùng Quên mật khẩu
 * và cập nhật mật khẩu mới lên trang tính "Quản Lý Mật Khẩu" & "THÔNG TIN NGƯỜI DÙNG"
 */
export async function sendForgotPasswordViaSheet(params: {
  email: string;
  phone: string;
  code: string;
  newPassword: string;
  fullName?: string;
}): Promise<{ sent: boolean }> {
  const res = await callAppsScriptWebhook({
    action: 'forgot_password',
    email: params.email.trim(),
    phone: params.phone.trim(),
    code: params.code.trim().toUpperCase(),
    newPassword: params.newPassword.trim(),
    fullName: params.fullName || 'Khách hàng SYNAPES',
  });
  return { sent: res.sent };
}

/**
 * Phê duyệt hồ sơ đăng ký cục bộ và sinh Code + Mật khẩu + Gửi qua Apps Script nếu có
 * Hỗ trợ cơ chế tích duyệt 2 cấp:
 * - Stage 1 (Duyệt Ký Lần 1):
 *   + Hợp đồng đặt cọc: KHÔNG cấp mật khẩu ngay, đánh dấu isApproved = true.
 *   + Hợp đồng thanh toán 100%: Cấp ngay mã code + mật khẩu, đánh dấu isApproved = true, isFinalDelivered = true.
 * - Stage 2 (Duyệt Bàn Giao Lần 2):
 *   + Dành cho Hợp đồng đặt cọc: Cấp mã code + mật khẩu, đánh dấu isFinalDelivered = true.
 */
function allocateUniqueApprovedCode(
  baseCode: string,
  selfId: string | undefined,
  localList: UserRegistrationData[]
): string {
  const cachedSheetRows = getCachedSheetRows() || [];
  const isCodeTaken = (candidate: string): boolean => {
    const up = candidate.trim().toUpperCase();
    const takenLocal = localList.some(
      (other) => other.id !== selfId && other.assignedCode && other.assignedCode.trim().toUpperCase() === up
    );
    if (takenLocal) return true;
    return cachedSheetRows.some(
      (row) => row.code && !isPlaceholderCredential(row.code) && row.code.trim().toUpperCase() === up
    );
  };

  let code = baseCode;
  let suffix = 2;
  while (isCodeTaken(code)) {
    code = `${baseCode}_${suffix}`;
    suffix++;
  }
  return code;
}

export function approveStoredRegistration(id: string, stage: 1 | 2 = 1): {
  success: boolean;
  code?: string;
  password?: string;
  registration?: UserRegistrationData;
} {
  try {
    const list = getStoredRegistrations();
    const item = list.find((r) => r.id === id);
    if (!item) return { success: false };

    const isDeposit = (item.depositAmount && item.depositAmount > 0) ||
      (item.contractPackageName || item.notes || '').toLowerCase().includes('đặt cọc') ||
      (item.contractPackageName || item.notes || '').toLowerCase().includes('deposit');

    if (stage === 1) {
      const contractMeta = {
        idCardNumber: item.idCardNumber || '',
        contractCategory: item.contractCategory || 'personal',
        contractPackage: item.contractPackage || '',
        contractPackageName: item.contractPackageName || '',
        depositAmount: item.depositAmount || 0,
        totalAmount: item.totalAmount || 0,
        originalAmount: item.originalAmount || 0,
        deliveryDays: item.deliveryDays || 0,
        signatureImage: item.signatureImage || '',
        buyerSignature: item.signatureImage || '',
      };

      if (isDeposit) {
        item.isApproved = true;
        item.status = 'approved';
        item.isFinalDelivered = false;
        localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(list));

        callAppsScriptWebhook({
          action: 'approve_first_stage',
          email: item.email,
          fullName: item.fullName,
          dob: formatDobToDDMMYYYY(item.dob),
          gender: item.gender || 'Nam',
          phone: item.phone,
          address: item.address,
          ...contractMeta,
        }).catch(() => { });

        return { success: true, registration: item };
      } else {
        const baseCode =
          item.assignedCode && !isPlaceholderCredential(item.assignedCode)
            ? item.assignedCode.trim().toUpperCase()
            : generateUserCode(item.dob);
        const code = allocateUniqueApprovedCode(baseCode, item.id, list);
        const password =
          item.assignedPassword && !isPlaceholderCredential(item.assignedPassword)
            ? item.assignedPassword
            : generateUserPassword();

        item.isApproved = true;
        item.isFinalDelivered = true;
        item.assignedCode = code;
        item.assignedPassword = password;
        item.status = 'approved';

        localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(list));

        callAppsScriptWebhook({
          action: 'approve_user',
          email: item.email,
          fullName: item.fullName,
          dob: formatDobToDDMMYYYY(item.dob),
          gender: item.gender || 'Nam',
          phone: item.phone,
          address: item.address,
          code,
          password,
          ...contractMeta,
        }).catch(() => { });

        return { success: true, code, password, registration: item };
      }
    } else {
      // Stage 2: Duyệt bàn giao lần 2 (Cấp mã + pass sau khi thanh toán đủ)
      const contractMeta = {
        idCardNumber: item.idCardNumber || '',
        contractCategory: item.contractCategory || 'personal',
        contractPackage: item.contractPackage || '',
        contractPackageName: item.contractPackageName || '',
        depositAmount: item.depositAmount || 0,
        totalAmount: item.totalAmount || 0,
        originalAmount: item.originalAmount || 0,
        deliveryDays: item.deliveryDays || 0,
        signatureImage: item.signatureImage || '',
        buyerSignature: item.signatureImage || '',
      };

      const baseCode =
        item.assignedCode && !isPlaceholderCredential(item.assignedCode)
          ? item.assignedCode.trim().toUpperCase()
          : generateUserCode(item.dob);
      const code = allocateUniqueApprovedCode(baseCode, item.id, list);
      const password =
        item.assignedPassword && !isPlaceholderCredential(item.assignedPassword)
          ? item.assignedPassword
          : generateUserPassword();

      item.isApproved = true;
      item.isFinalDelivered = true;
      item.assignedCode = code;
      item.assignedPassword = password;
      item.status = 'approved';

      localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(list));

      callAppsScriptWebhook({
        action: 'approve_final_handover',
        email: item.email,
        fullName: item.fullName,
        dob: formatDobToDDMMYYYY(item.dob),
        gender: item.gender || 'Nam',
        phone: item.phone,
        address: item.address,
        code,
        password,
        ...contractMeta,
      }).catch(() => { });

      return { success: true, code, password, registration: item };
    }
  } catch {
    return { success: false };
  }
}

/**
 * Lấy danh sách mã băm mật khẩu riêng đã đổi lưu trên trình duyệt
 */
export function getCustomPasswords(): Record<string, string> {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(CUSTOM_PASSWORDS_KEY)) {
      localStorage.removeItem(CUSTOM_PASSWORDS_KEY);
    }
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(CUSTOM_PASSWORDS_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getTempResetPasswords(): Record<string, string> {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(TEMP_RESET_PASSWORDS_KEY)) {
      localStorage.removeItem(TEMP_RESET_PASSWORDS_KEY);
    }
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(TEMP_RESET_PASSWORDS_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Gửi thông báo người dùng đã tạo mật khẩu mới lên Google Sheet
 * (Chỉ gửi chuỗi mã băm 1 chiều BCRYPT$..., tuyệt đối không gửi mật khẩu gốc)
 */
export async function changeUserPasswordViaSheet(params: {
  code: string;
  email?: string;
  passwordHash: string;
  fullName?: string;
}): Promise<{ sent: boolean }> {
  const res = await callAppsScriptWebhook({
    action: 'change_password',
    code: params.code.trim().toUpperCase(),
    email: (params.email || '').trim(),
    passwordHash: params.passwordHash.trim(),
    fullName: params.fullName || 'Khách hàng SYNAPES',
  });
  return { sent: res.sent };
}

/**
 * Đặt lại mật khẩu 2 bước với OTP 6 số gửi qua Gmail trên máy chủ (/api/auth/forgot-password)
 */
export async function syncForgotPasswordWithServer(params: {
  step?: 'request_otp' | 'verify_otp';
  email: string;
  phone: string;
  otp?: string;
  newPassword?: string;
}): Promise<{
  matched: boolean;
  otpSent?: boolean;
  verified?: boolean;
  expiresInSec?: number;
  remainingAttempts?: number;
  maskedEmail?: string;
  code?: string;
  fullName?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) {
      return {
        matched: Boolean(data?.matched),
        otpSent: Boolean(data?.otpSent),
        verified: Boolean(data?.verified),
        expiresInSec: typeof data?.expiresInSec === 'number' ? data.expiresInSec : undefined,
        maskedEmail: data?.maskedEmail,
        code: data?.code,
        fullName: data?.fullName,
      };
    }
    return {
      matched: false,
      verified: false,
      remainingAttempts: typeof data?.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
      error: data?.message || `HTTP ${res.status}`,
    };
  } catch {
    // ignore offline errors
  }
  return { matched: false, error: 'Không thể kết nối máy chủ xác thực OTP.' };
}

/**
 * Xác thực trực tiếp qua Google Apps Script Web App (/exec) nếu URL đã được cấu hình
 */
export async function verifyLoginViaAppsScriptWebhook(
  code: string,
  plainPassword: string
): Promise<{
  valid: boolean;
  user?: {
    code: string;
    name: string;
    email: string;
    isDefaultPassword: boolean;
    planTier?: ContractCategory;
  };
} | null> {
  const webhookUrl = getAppsScriptWebhookUrl();
  if (!isValidWebhookUrl(webhookUrl) || new URL(webhookUrl).hostname.toLowerCase() !== 'script.google.com') {
    return null;
  }
  const codeClean = (code || '').trim().toUpperCase();
  const passClean = (plainPassword || '').trim();
  if (!codeClean || !passClean) return null;

  const passwordHash = computePasswordHash(codeClean, passClean);
  const passwordHashUpper = computePasswordHash(codeClean, passClean.toUpperCase());

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const cbName = `__synapes_verify_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const script = document.createElement('script');

    const winRecord = window as unknown as Record<string, unknown>;

    const cleanup = () => {
      clearTimeout(timer);
      try {
        if (script.parentNode) script.parentNode.removeChild(script);
        delete winRecord[cbName];
      } catch {
        // ignore
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 4500);

    winRecord[cbName] = (resp: unknown) => {
      cleanup();
      const parsed = resp as {
        valid?: boolean;
        user?: {
          code: string;
          name: string;
          email: string;
          isDefaultPassword: boolean;
          planTier?: ContractCategory;
        };
      } | null;
      if (parsed && typeof parsed.valid === 'boolean') {
        resolve({ valid: parsed.valid, user: parsed.user });
      } else {
        resolve(null);
      }
    };

    script.onerror = () => {
      cleanup();
      resolve(null);
    };

    const payloadObj = {
      action: 'verify_login',
      code: codeClean,
      passwordHash,
      passwordHashUpper,
    };
    const sep = webhookUrl.includes('?') ? '&' : '?';
    script.src = `${webhookUrl}${sep}callback=${cbName}&payload=${encodeURIComponent(JSON.stringify(payloadObj))}&_t=${Date.now()}`;
    document.head.appendChild(script);
  });
}

/**
 * Lưu mật khẩu riêng của tài khoản dưới dạng mã băm 1 chiều (BCRYPT$...)
 * và đồng bộ trạng thái "🟢 Đã tạo mật khẩu mới" lên cả Server API & Google Sheet.
 */
export const PASSWORD_CHANGE_QUOTA_KEY = 'synapes_pwd_daily_quota_v1';

export function getLocalPasswordDailyQuota(code: string): { used: number; remaining: number; limit: number; dateKey: string } {
  const limit = 3;
  const dateKey = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const codeClean = (code || '').trim().toUpperCase();
  try {
    const raw = localStorage.getItem(PASSWORD_CHANGE_QUOTA_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const rec = parsed?.[codeClean];
    const used = rec && rec.dateKey === dateKey ? Number(rec.used || 0) : 0;
    return { used, remaining: Math.max(0, limit - used), limit, dateKey };
  } catch {
    return { used: 0, remaining: limit, limit, dateKey };
  }
}

export function incrementLocalPasswordDailyQuota(code: string, serverRemaining?: number): void {
  const limit = 3;
  const dateKey = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const codeClean = (code || '').trim().toUpperCase();
  try {
    const raw = localStorage.getItem(PASSWORD_CHANGE_QUOTA_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const prevUsed = parsed?.[codeClean]?.dateKey === dateKey ? Number(parsed[codeClean].used || 0) : 0;
    const nextUsed =
      typeof serverRemaining === 'number'
        ? Math.max(0, Math.min(limit, limit - serverRemaining))
        : Math.min(limit, prevUsed + 1);
    parsed[codeClean] = { dateKey, used: nextUsed };
    localStorage.setItem(PASSWORD_CHANGE_QUOTA_KEY, JSON.stringify(parsed));
  } catch {
    /* ignore storage error */
  }
}

/**
 * Đổi mật khẩu qua Server + Google Sheet kèm kiểm soát chặt chẽ giới hạn 3 lần/ngày
 * và vô hiệu hóa tức thì mật khẩu mặc định / mật khẩu cũ.
 */
export async function changePasswordSecureWithQuota(params: {
  code: string;
  newPassword: string;
  email?: string;
  fullName?: string;
  authToken?: string;
  currentPassword?: string;
}): Promise<{
  success: boolean;
  passwordHash?: string;
  remainingChangesToday: number;
  dailyLimit: number;
  error?: string;
}> {
  const codeClean = (params.code || '').trim().toUpperCase();
  const quota = getLocalPasswordDailyQuota(codeClean);
  const passwordHash = computePasswordHash(codeClean, params.newPassword);

  let resolvedToken = params.authToken || '';
  if (!resolvedToken && typeof sessionStorage !== 'undefined') {
    resolvedToken = sessionStorage.getItem(`synapes_auth_token_${codeClean}`) || '';
  }

  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}),
      },
      body: JSON.stringify({
        code: codeClean,
        newPassword: params.newPassword,
        email: (params.email || '').trim(),
        fullName: params.fullName || 'Khách hàng SYNAPES',
        authToken: resolvedToken,
        currentPassword: params.currentPassword || '',
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 429 || data?.code === 'DAILY_CHANGE_LIMIT_REACHED') {
      incrementLocalPasswordDailyQuota(codeClean, 0);
      return {
        success: false,
        remainingChangesToday: 0,
        dailyLimit: 3,
        error: data?.message || 'Bạn đã dùng hết 3/3 lượt đổi mật khẩu trong hôm nay. Vui lòng thử lại vào ngày mai.',
      };
    }
    if (res.ok && data?.success) {
      if (data.authToken && typeof sessionStorage !== 'undefined') {
        try {
          sessionStorage.setItem(`synapes_auth_token_${codeClean}`, data.authToken);
        } catch {
          /* ignore storage error */
        }
      }
      const rem = typeof data.remainingChangesToday === 'number' ? data.remainingChangesToday : Math.max(0, quota.remaining - 1);
      incrementLocalPasswordDailyQuota(codeClean, rem);
      saveCustomPassword(codeClean, params.newPassword, params.email, params.fullName, data.authToken || resolvedToken, params.currentPassword, true);
      return {
        success: true,
        passwordHash,
        remainingChangesToday: rem,
        dailyLimit: data.dailyLimit || 3,
      };
    }
    if (res.status === 401) {
      return {
        success: false,
        remainingChangesToday: quota.remaining,
        dailyLimit: 3,
        error: data?.message || 'Mật khẩu hiện tại không đúng hoặc phiên xác thực đã hết hạn.',
      };
    }
  } catch {
    // Offline fallback vẫn giới hạn chặt 3 lần/ngày theo local quota
  }

  if (quota.remaining <= 0) {
    return {
      success: false,
      remainingChangesToday: 0,
      dailyLimit: 3,
      error: 'Bạn đã đạt giới hạn tối đa 3 lần đổi mật khẩu trong hôm nay.',
    };
  }
  saveCustomPassword(codeClean, params.newPassword, params.email, params.fullName, resolvedToken, params.currentPassword, false);
  incrementLocalPasswordDailyQuota(codeClean);
  return {
    success: true,
    passwordHash,
    remainingChangesToday: Math.max(0, quota.remaining - 1),
    dailyLimit: 3,
  };
}

export function saveCustomPassword(
  code: string,
  plainOrHash: string,
  email?: string,
  fullName?: string,
  authToken?: string,
  currentPassword?: string,
  skipServerCall = false
): string {
  const codeClean = (code || '').trim().toUpperCase();
  const passwordHash = computePasswordHash(codeClean, plainOrHash);
  try {
    const current = getCustomPasswords();
    current[codeClean] = passwordHash;
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(CUSTOM_PASSWORDS_KEY, JSON.stringify(current));
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CUSTOM_PASSWORDS_KEY);
    }

    // Xóa mật khẩu tạm cấp lại trước đó (nếu có) vì người dùng đã chính thức đổi mật khẩu mới
    const tempMap = getTempResetPasswords();
    if (tempMap[codeClean]) {
      delete tempMap[codeClean];
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(TEMP_RESET_PASSWORDS_KEY, JSON.stringify(tempMap));
      }
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TEMP_RESET_PASSWORDS_KEY);
    }

    // Cập nhật trong danh sách hồ sơ đăng ký cục bộ (ẩn mật khẩu, chữ ký & CCCD nhạy cảm)
    const regs = getStoredRegistrations();
    let updatedRegs = false;
    for (const r of regs) {
      if (
        (r.assignedCode && r.assignedCode.toUpperCase() === codeClean) ||
        (email && r.email && r.email.toLowerCase() === email.toLowerCase())
      ) {
        r.assignedPassword = 'Đã đổi mật khẩu (xác thực qua máy chủ)';
        r.notes = 'Đã ký hợp đồng | 🟢 Đã đổi mật khẩu';
        if (r.idCardNumber && !r.idCardNumber.startsWith('****')) {
          r.idCardNumber = `****${r.idCardNumber.slice(-4)}`;
        }
        r.signatureImage = undefined;
        if (!email) email = r.email;
        if (!fullName) fullName = r.fullName;
        updatedRegs = true;
      }
    }
    if (updatedRegs && typeof localStorage !== 'undefined') {
      localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(regs));
    }
  } catch (e) {
    console.warn('Failed to save custom password', e);
  }

  // Đồng bộ tức thì lên Server API (/api/auth/change-password) với mật khẩu văn bản thực để server băm scrypt
  if (!skipServerCall && !extractPasswordHash(plainOrHash)) {
    try {
      let resolvedToken = authToken || '';
      if (!resolvedToken && typeof sessionStorage !== 'undefined') {
        resolvedToken = sessionStorage.getItem(`synapes_auth_token_${codeClean}`) || '';
      }
      fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}),
        },
        body: JSON.stringify({
          code: codeClean,
          newPassword: plainOrHash,
          email: (email || '').trim(),
          fullName: fullName || 'Khách hàng SYNAPES',
          authToken: resolvedToken,
          currentPassword: currentPassword || '',
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.authToken && typeof sessionStorage !== 'undefined') {
            try {
              sessionStorage.setItem(`synapes_auth_token_${codeClean}`, data.authToken);
            } catch {
              /* ignore storage error */
            }
          }
          if (typeof data?.remainingChangesToday === 'number') {
            incrementLocalPasswordDailyQuota(codeClean, data.remainingChangesToday);
          }
        })
        .catch(() => { });
    } catch {
      /* ignore keepalive sync error */
    }
  }

  // Đẩy trạng thái "Đã tạo mật khẩu mới" + mã băm 1 chiều lên Google Sheet
  changeUserPasswordViaSheet({
    code: codeClean,
    email,
    passwordHash,
    fullName,
  }).catch(() => { });

  return passwordHash;
}

/**
 * Đặt lại về trạng thái mật khẩu tạm thời (khi khách dùng Quên mật khẩu hoặc Kỹ sư cấp lại Pass)
 */
export function resetToTempPassword(code: string, tempPass: string): void {
  const codeClean = (code || '').trim().toUpperCase();
  try {
    const customMap = getCustomPasswords();
    if (customMap[codeClean]) {
      delete customMap[codeClean];
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(CUSTOM_PASSWORDS_KEY, JSON.stringify(customMap));
      }
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CUSTOM_PASSWORDS_KEY);
    }

    const tempMap = getTempResetPasswords();
    tempMap[codeClean] = tempPass.trim();
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(TEMP_RESET_PASSWORDS_KEY, JSON.stringify(tempMap));
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TEMP_RESET_PASSWORDS_KEY);
    }
  } catch (e) {
    console.warn('Failed to reset to temp password', e);
  }
}

/**
 * Kiểm tra xác thực mật khẩu khi đăng nhập:
 * - Nếu người dùng đã đổi mật khẩu riêng: BẮT BUỘC phải nhập đúng mật khẩu mới đã đổi (so khớp qua mã băm 1 chiều BCRYPT$...),
 *   mật khẩu mặc định cũ (SNP_...) hoàn toàn bị vô hiệu hóa!
 * - Nếu người dùng chưa đổi mật khẩu (hoặc vừa cấp lại mật khẩu mặc định qua Quên mật khẩu):
 *   So khớp với mật khẩu mặc định/tạm thời và bật cờ `isDefaultPassword: true` để yêu cầu đặt mật khẩu mới.
 */
export function verifyAccountLogin(
  code: string,
  inputPass: string,
  row: EngineerSheetRow
): { valid: boolean; isDefaultPassword: boolean } {
  const codeClean = (code || '').trim().toUpperCase();
  const passClean = (inputPass || '').trim();
  if (!codeClean || !passClean) {
    return { valid: false, isDefaultPassword: false };
  }

  const inputHash = computePasswordHash(codeClean, passClean);
  const customMap = getCustomPasswords();
  const tempResetMap = getTempResetPasswords();

  const localStoredCustom = customMap[codeClean];
  const localTempReset = tempResetMap[codeClean];
  const rowPass = (row.currentTempPassword || '').trim();
  const rowIsMaskedOrHashed = isPasswordMaskedOrHashed(rowPass);
  const sheetHash =
    extractPasswordHash(rowPass) ||
    extractPasswordHash(row.engineerNotes);

  // Trường hợp A: Vừa cấp lại mật khẩu tạm thời (trên trình duyệt này hoặc trên Google Sheet)
  if (row.accountStatus === 'temp_password_active' && rowPass && !rowIsMaskedOrHashed) {
    if (passClean === rowPass || passClean.toUpperCase() === rowPass.toUpperCase()) {
      return { valid: true, isDefaultPassword: true };
    }
  }
  if (localTempReset && !localStoredCustom && !rowIsMaskedOrHashed && !sheetHash) {
    if (passClean === localTempReset || passClean.toUpperCase() === localTempReset.toUpperCase()) {
      return { valid: true, isDefaultPassword: true };
    }
  }

  // Trường hợp B: Tài khoản ĐÃ TẠO MẬT KHẨU RIÊNG (lưu cục bộ hoặc đã băm BCRYPT$... trên Sheet)
  if (localStoredCustom || rowIsMaskedOrHashed || sheetHash) {
    if (localStoredCustom) {
      const localExpectedHash = computePasswordHash(codeClean, localStoredCustom);
      if (inputHash === localExpectedHash || passClean === localStoredCustom) {
        return { valid: true, isDefaultPassword: false };
      }
    }
    if (sheetHash && inputHash === sheetHash) {
      return { valid: true, isDefaultPassword: false };
    }
    // Tuyệt đối từ chối mật khẩu mặc định cũ khi người dùng đã đổi mật khẩu riêng!
    return { valid: false, isDefaultPassword: false };
  }

  // Trường hợp C: Tài khoản có mật khẩu hiển thị trực tiếp trên Sheet (chưa băm/ẩn)
  if (rowPass && !rowIsMaskedOrHashed) {
    if (passClean === rowPass || passClean.toUpperCase() === rowPass.toUpperCase()) {
      return {
        valid: true,
        isDefaultPassword: row.accountStatus !== 'custom_password_active',
      };
    }
  }

  return { valid: false, isDefaultPassword: false };
}

/**
 * Lấy thời gian đồng bộ lần cuối
 */
export function getLastSyncTime(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

/**
 * Lấy dữ liệu đã lưu trong localStorage nếu có
 */
export function getCachedSheetRows(): EngineerSheetRow[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Could not read cached sheet rows', e);
  }
  return null;
}

/**
 * Lưu dữ liệu vào cache localStorage
 */
export function cacheSheetRows(rows: EngineerSheetRow[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} - ${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()}`;
    localStorage.setItem(LAST_SYNC_KEY, timeStr);
  } catch (e) {
    console.warn('Could not cache sheet rows', e);
  }
}

/**
 * Phân tích dữ liệu từ tab "THÔNG TIN NGƯỜI DÙNG" (gid=2096171544)
 * Đồng bộ danh sách đăng ký về WebApp và trích xuất các tài khoản đã được Kỹ sư tích duyệt
 */
export interface GvizCell {
  v?: unknown;
  f?: unknown;
}

export interface GvizResponse {
  table?: {
    rows?: Array<{ c?: Array<GvizCell | null> }>;
  };
}

export function parseUsersSheetGvizResponse(response: GvizResponse | null | undefined): {
  registrations: UserRegistrationData[];
  approvedRows: EngineerSheetRow[];
} {
  const registrations: UserRegistrationData[] = [];
  const approvedRows: EngineerSheetRow[] = [];

  if (!response || !response.table || !Array.isArray(response.table.rows)) {
    return { registrations, approvedRows };
  }

  for (let idx = 0; idx < response.table.rows.length; idx++) {
    const r = response.table.rows[idx];
    if (!r || !Array.isArray(r.c)) continue;

    // Ưu tiên lấy giá trị hiển thị (f) nếu có để giữ đúng định dạng DD/MM/YYYY và số 0 ở đầu SĐT
    const cellVals: string[] = r.c.map((cell) => {
      if (!cell) return '';
      if (cell.f !== undefined && cell.f !== null && String(cell.f).trim() !== '') {
        return String(cell.f).trim();
      }
      if (cell.v !== undefined && cell.v !== null) {
        return String(cell.v).trim();
      }
      return '';
    });

    // Kiểm tra xem có phải dòng tiêu đề hoặc dòng trống không
    const col2 = cellVals[2] || '';
    const col5 = cellVals[5] || '';
    const col6 = cellVals[6] || '';
    if (!col2 && !col5 && !col6) continue;
    if (
      col2.toLowerCase().includes('họ và tên') ||
      col5.toLowerCase().includes('gmail đăng ký') ||
      col6.toLowerCase().includes('gmail đăng ký')
    ) {
      continue;
    }

    // Nhận diện cấu trúc 20 cột (Cột 4 là CCCD, Cột 6 là Gmail, Cột 9 là Loại HĐ) hoặc 13 cột cũ
    const isNew20Cols =
      cellVals.length >= 15 ||
      (col6 && col6.includes('@')) ||
      (cellVals[3] && /^\d{9,12}$/.test(cellVals[3].replace(/\s+/g, ''))) ||
      (cellVals[9] && (cellVals[9].toLowerCase().includes('cá nhân') || cellVals[9].toLowerCase().includes('toàn hệ')));

    let fullName: string;
    let idCardNumber = '';
    let dob: string;
    let gender: string;
    let email: string;
    let phone: string;
    let address: string;
    let contractCategory: 'personal' | 'enterprise' = 'personal';
    let contractPackageName = '';
    let depositAmount = 0;
    let totalAmount = 0;
    let deliveryDays = 0;
    let isApproved: boolean;
    let assignedCode: string;
    let assignedPassword: string;
    let isFinalDelivered = false;
    let emailStatus: string;
    let notes: string;

    const registeredAt = cellVals[1] || '';

    if (isNew20Cols) {
      // 20 Cột Chuẩn
      fullName = cellVals[2] || '';
      idCardNumber = cellVals[3] || '';
      dob = formatDobToDDMMYYYY(cellVals[4] || '');
      gender = cellVals[5] || 'Nam';
      email = cellVals[6] || '';
      phone = cellVals[7] || '';
      address = cellVals[8] || '';
      contractCategory = (cellVals[9]?.toLowerCase().includes('toàn hệ') ? 'enterprise' : 'personal');
      contractPackageName = cellVals[10] || '';
      depositAmount = parseFloat((cellVals[11] || '').replace(/[^0-9]/g, '')) || 0;
      totalAmount = parseFloat((cellVals[12] || '').replace(/[^0-9]/g, '')) || 0;
      deliveryDays = parseInt((cellVals[13] || '').replace(/[^0-9]/g, '')) || 0;

      const rawApproved = r.c[14]?.v;
      const cell15Code = (cellVals[15] || '').toUpperCase();
      isApproved =
        rawApproved === true ||
        String(rawApproved).toUpperCase() === 'TRUE' ||
        (!isPlaceholderCredential(cell15Code) && cell15Code.startsWith('SNP_'));
      assignedCode = isPlaceholderCredential(cell15Code) ? '' : cell15Code;
      assignedPassword = isPlaceholderCredential(cellVals[16]) ? '' : (cellVals[16] || '');

      const rawFinalDelivered = r.c[17]?.v;
      isFinalDelivered =
        rawFinalDelivered === true ||
        String(rawFinalDelivered).toUpperCase() === 'TRUE';

      emailStatus = cellVals[18] || '';
      notes = cellVals[19] || '';
    } else {
      // 13 Cột Kế Thừa
      fullName = cellVals[2] || '';
      dob = formatDobToDDMMYYYY(cellVals[3] || '');
      gender = cellVals[4] || 'Nam';
      email = cellVals[5] || '';
      phone = cellVals[6] || '';
      address = cellVals[7] || '';

      const rawApproved = r.c[8]?.v;
      const cell9Code = (cellVals[9] || '').toUpperCase();
      isApproved =
        rawApproved === true ||
        String(rawApproved).toUpperCase() === 'TRUE' ||
        (!isPlaceholderCredential(cell9Code) && cell9Code.startsWith('SNP_'));
      assignedCode = isPlaceholderCredential(cell9Code) ? '' : cell9Code;
      assignedPassword = isPlaceholderCredential(cellVals[10]) ? '' : (cellVals[10] || '');
      emailStatus = cellVals[11] || '';
      notes = cellVals[12] || '';
    }

    const localSavedSig = (email && typeof window !== 'undefined')
      ? (localStorage.getItem(`synapes_user_signature_${email.toLowerCase()}`) || '')
      : '';

    const regItem: UserRegistrationData = {
      id: `sheet_row_${idx + 2}`,
      fullName,
      idCardNumber: idCardNumber || undefined,
      dob,
      gender,
      email,
      phone,
      addressType: address.toLowerCase().includes('gps') ? 'gps' : 'manual',
      address,
      contractCategory,
      contractPackageName: contractPackageName || undefined,
      depositAmount: depositAmount || undefined,
      totalAmount: totalAmount || undefined,
      deliveryDays: deliveryDays || undefined,
      signatureImage: localSavedSig || undefined,
      termsAccepted: notes.toLowerCase().includes('đã ký'),
      registeredAt,
      isApproved,
      isFinalDelivered,
      assignedCode: assignedCode || undefined,
      assignedPassword: assignedPassword || undefined,
      status: isApproved ? 'approved' : 'pending',
      notes: notes || emailStatus,
    };

    registrations.push(regItem);

    if (
      assignedCode &&
      assignedPassword &&
      !isPlaceholderCredential(assignedCode) &&
      !isPlaceholderCredential(assignedPassword)
    ) {
      const combinedStatus = `${assignedPassword} ${emailStatus} ${notes}`.toLowerCase();
      const hasPassHash = isPasswordMaskedOrHashed(assignedPassword);
      const isTempReset =
        !hasPassHash &&
        (emailStatus.toLowerCase().includes('cấp lại') || combinedStatus.includes('cấp lại') || combinedStatus.includes('temp'));
      const isCustomPass =
        hasPassHash ||
        (!isTempReset &&
          emailStatus.toLowerCase().includes('đã tạo mật khẩu mới') &&
          !assignedPassword.toUpperCase().startsWith('SNP_'));

      approvedRows.push({
        code: assignedCode,
        clientName: fullName,
        registeredGmail: email,
        currentTempPassword: assignedPassword,
        lastIssuedTime: registeredAt || 'Đã duyệt trên Sheet',
        accountStatus: isCustomPass
          ? 'custom_password_active'
          : isTempReset
            ? 'temp_password_active'
            : 'never_changed',
        engineerNotes: `SĐT: ${phone} | Đ/c: ${address} | ${notes || emailStatus}`,
      });
    }
  }

  // Merge với danh sách đăng ký trong localStorage để không mất hồ sơ vừa tạo
  if (registrations.length > 0) {
    try {
      const localRegs = getStoredRegistrations();
      const merged = [...registrations];
      for (const localItem of localRegs) {
        const exists = merged.some(
          (m) =>
            m.email &&
            localItem.email &&
            m.email.toLowerCase() === localItem.email.toLowerCase() &&
            m.fullName.trim().toLowerCase() === localItem.fullName.trim().toLowerCase()
        );
        if (!exists) {
          merged.push(localItem);
        }
      }
      localStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }

  return { registrations, approvedRows };
}

/**
 * Phân tích dữ liệu phản hồi từ Google Visualization API (Tab "Quản Lý Mật Khẩu")
 */
export function parseGvizResponse(response: GvizResponse | null | undefined): EngineerSheetRow[] {
  if (!response || !response.table || !response.table.rows) {
    return [];
  }

  const rows: EngineerSheetRow[] = [];
  const gvizRows = response.table.rows;

  for (const r of gvizRows) {
    if (!r || !r.c || !Array.isArray(r.c)) continue;

    const cellVals: string[] = r.c.map((cell) => {
      if (!cell) return '';
      if (cell.f !== undefined && cell.f !== null && String(cell.f).trim() !== '') {
        return String(cell.f).trim();
      }
      return cell.v !== undefined && cell.v !== null ? String(cell.v).trim() : '';
    });

    if (cellVals.every((v) => v === '')) continue;
    if (
      cellVals.some(
        (v) =>
          v.toLowerCase().includes('mã code') ||
          v.toLowerCase().includes('mã khách hàng') ||
          v.toLowerCase().includes('hệ thống quản lý')
      )
    ) {
      continue;
    }

    let code = '';
    let codeIndex = -1;

    // Ưu tiên Cột B (index 1) hoặc Cột A (index 0)
    if (
      cellVals[1] &&
      (cellVals[1].startsWith('SNP_') ||
        cellVals[1].includes('-') ||
        /^[A-Z0-9_-]{3,36}$/i.test(cellVals[1]))
    ) {
      code = cellVals[1].toUpperCase();
      codeIndex = 1;
    } else if (
      cellVals[0] &&
      !cellVals[0].match(/^\d+(\.0)?$/) &&
      (cellVals[0].startsWith('SNP_') ||
        cellVals[0].includes('-') ||
        /^[A-Z0-9_-]{3,36}$/i.test(cellVals[0]))
    ) {
      code = cellVals[0].toUpperCase();
      codeIndex = 0;
    } else {
      for (let i = 0; i < cellVals.length; i++) {
        const val = cellVals[i];
        if (
          val &&
          !val.includes('@') &&
          (val.startsWith('SNP_') ||
            val.startsWith('VIP') ||
            val.startsWith('FYER') ||
            (val.includes('-') && val.length <= 36))
        ) {
          code = val.toUpperCase();
          codeIndex = i;
          break;
        }
      }
    }

    if (!code || isPlaceholderCredential(code)) continue;

    let registeredGmail = '';
    for (let i = 0; i < cellVals.length; i++) {
      if (cellVals[i].includes('@') && cellVals[i].includes('.')) {
        registeredGmail = cellVals[i];
        break;
      }
    }

    let clientName = 'Khách Hàng Studio';
    if (codeIndex !== -1 && cellVals[codeIndex + 1] && !cellVals[codeIndex + 1].includes('@')) {
      clientName = cellVals[codeIndex + 1];
    } else if (cellVals[2] && !cellVals[2].includes('@')) {
      clientName = cellVals[2];
    }

    let currentTempPassword = '';
    if (cellVals[4] && cellVals[4] !== '' && !isPlaceholderCredential(cellVals[4])) {
      currentTempPassword = cellVals[4];
    } else if (codeIndex === 0 && cellVals[3] && !cellVals[3].includes('@') && !isPlaceholderCredential(cellVals[3])) {
      currentTempPassword = cellVals[3];
    } else {
      for (let i = 3; i < cellVals.length; i++) {
        if (
          i !== codeIndex &&
          cellVals[i] &&
          !cellVals[i].includes('@') &&
          !/\d{2}\/\d{2}\/\d{4}/.test(cellVals[i]) &&
          !isPlaceholderCredential(cellVals[i]) &&
          cellVals[i] !== clientName &&
          cellVals[i].length >= 4 &&
          cellVals[i].length <= 120
        ) {
          if (
            isPasswordMaskedOrHashed(cellVals[i]) ||
            /^(SNP_|Auto-|Start@|snp@|[A-Za-z0-9@#$!%*?&_]{6,})/i.test(cellVals[i])
          ) {
            currentTempPassword = cellVals[i];
            break;
          }
        }
      }
    }

    const lastIssuedTime = cellVals[5] || 'Mới cập nhật';
    const statusCellRaw = `${cellVals[6] || ''} ${cellVals[7] || ''}`.toLowerCase();
    const isMaskedPassCell = isPasswordMaskedOrHashed(currentTempPassword);
    let accountStatus: 'custom_password_active' | 'temp_password_active' | 'never_changed' = 'never_changed';
    if (isMaskedPassCell) {
      accountStatus = 'custom_password_active';
    } else if (statusCellRaw.includes('cấp lại') || statusCellRaw.includes('temp')) {
      accountStatus = 'temp_password_active';
    } else if (
      (statusCellRaw.includes('đổi pass') ||
        statusCellRaw.includes('đã tạo mật khẩu mới') ||
        statusCellRaw.includes('đổi mật khẩu') ||
        statusCellRaw.includes('custom') ||
        statusCellRaw.includes('riêng')) &&
      !currentTempPassword.toUpperCase().startsWith('SNP_')
    ) {
      accountStatus = 'custom_password_active';
    }

    const engineerNotes = cellVals[8] || cellVals[7] || 'Khách hàng SYNAPES';

    rows.push({
      code,
      clientName,
      registeredGmail,
      currentTempPassword,
      lastIssuedTime,
      accountStatus,
      engineerNotes,
    });
  }

  return rows;
}

/**
 * Trích xuất JSON từ chuỗi phản hồi Google Visualization
 */
function extractGvizJson(rawText: string): GvizResponse | null {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    const jsonStr = rawText.substring(start, end + 1);
    return JSON.parse(jsonStr) as GvizResponse;
  }
  return null;
}

/**
 * Tải dữ liệu GViz của một tab cụ thể (hỗ trợ cả Fetch trực tiếp và JSONP Fallback)
 */
async function fetchGvizByGid(sheetId: string, gid: string): Promise<GvizResponse | null> {
  if (isSheetMarkedRestricted(sheetId)) {
    return null;
  }
  const timestamp = Date.now();
  try {
    const url = `/api/sheet-gviz?sheetId=${encodeURIComponent(sheetId)}&gid=${encodeURIComponent(gid)}&_t=${timestamp}`;
    const res = await fetchWithTimeout(url, { method: 'GET', cache: 'no-store' }, 5000);
    if (res.ok) {
      const payload = await res.json();
      if (payload?.restricted) {
        markSheetRestricted(sheetId);
        return null;
      }
      if (!payload?.ok || !payload?.text) {
        // Bảng tính đặt quyền Hạn chế (Chỉ mình tôi) — bỏ qua gọi trực tiếp từ trình duyệt để không gây lỗi CORS/CSP
        return null;
      }
      const text = String(payload.text);
      extractWebhookUrlFromRawText(text);
      const json = extractGvizJson(text);
      if (json) return json;
    }
  } catch {
    // ignore when offline
  }
  return null;
}

/**
 * Đồng bộ dữ liệu trực tiếp từ CẢ 2 TAB của Google Sheet:
 * 1. Tab "Quản Lý Mật Khẩu" (gid=0)
 * 2. Tab "THÔNG TIN NGƯỜI DÙNG" (gid=2096171544)
 */
export async function fetchGoogleSheetLive(sheetId: string = GOOGLE_SHEET_ID): Promise<EngineerSheetRow[]> {
  try {
    const [accountsJson, usersJson] = await Promise.all([
      fetchGvizByGid(sheetId, GOOGLE_SHEET_GID_ACCOUNTS),
      fetchGvizByGid(sheetId, GOOGLE_SHEET_GID_USERS),
    ]);

    const accountRows = accountsJson ? parseGvizResponse(accountsJson) : [];
    const { registrations: sheetRegistrations, approvedRows } = usersJson
      ? parseUsersSheetGvizResponse(usersJson)
      : { registrations: [], approvedRows: [] };

    // Gộp danh sách tài khoản từ cả 2 tab (ưu tiên thông tin mới nhất & trạng thái đã đổi mật khẩu)
    const customPassMap = getCustomPasswords();
    const mergedMap = new Map<string, EngineerSheetRow>();
    for (const r of accountRows) {
      mergedMap.set(r.code.toUpperCase(), r);
    }
    for (const r of approvedRows) {
      const codeKey = r.code.toUpperCase();
      const existing = mergedMap.get(codeKey);
      if (existing) {
        const existingIsReset = existing.accountStatus === 'temp_password_active' && !isPasswordMaskedOrHashed(existing.currentTempPassword);
        const approvedIsReset = r.accountStatus === 'temp_password_active' && !isPasswordMaskedOrHashed(r.currentTempPassword);

        if (approvedIsReset && !existingIsReset) {
          mergedMap.set(codeKey, {
            ...existing,
            currentTempPassword: r.currentTempPassword,
            accountStatus: 'temp_password_active',
            engineerNotes: `${existing.engineerNotes} | ${r.engineerNotes}`,
          });
        } else if (existingIsReset && !approvedIsReset) {
          mergedMap.set(codeKey, {
            ...existing,
            engineerNotes: `${existing.engineerNotes} | ${r.engineerNotes}`,
          });
        } else {
          const isCustom =
            isPasswordMaskedOrHashed(existing.currentTempPassword) ||
            isPasswordMaskedOrHashed(r.currentTempPassword) ||
            existing.accountStatus === 'custom_password_active' ||
            r.accountStatus === 'custom_password_active';
          const chosenPass =
            isPasswordMaskedOrHashed(existing.currentTempPassword)
              ? existing.currentTempPassword
              : isPasswordMaskedOrHashed(r.currentTempPassword)
                ? r.currentTempPassword
                : r.currentTempPassword || existing.currentTempPassword;
          mergedMap.set(codeKey, {
            ...existing,
            currentTempPassword: chosenPass,
            accountStatus: isCustom ? 'custom_password_active' : existing.accountStatus,
            engineerNotes: `${existing.engineerNotes} | ${r.engineerNotes}`,
          });
        }
      } else {
        mergedMap.set(codeKey, r);
      }
    }

    // Áp dụng trạng thái mật khẩu riêng đã đổi cục bộ (nếu Sheet đang trong quá trình đồng bộ)
    for (const [codeKey, rowItem] of mergedMap.entries()) {
      const localCustom = customPassMap[codeKey];
      if (localCustom && rowItem.accountStatus !== 'temp_password_active') {
        const hashStr = computePasswordHash(codeKey, localCustom);
        mergedMap.set(codeKey, {
          ...rowItem,
          currentTempPassword: `Đã đổi mật khẩu [🔒 ${hashStr}]`,
          accountStatus: 'custom_password_active',
        });
      }
    }

    const finalRows = Array.from(mergedMap.values());
    if (finalRows.length > 0) {
      cacheSheetRows(finalRows);
    }

    // Nếu phát hiện được Cầu nối hợp lệ (Google Form Bridge hoặc Apps Script Web App):
    // 1. Đẩy hàng đợi đang chờ lên Google Sheet
    // 2. Tự động đồng bộ bù các hồ sơ đăng ký hoặc trạng thái đã tạo mật khẩu mới lên Sheet
    const webhookUrl = getAppsScriptWebhookUrl();
    if (isValidWebhookUrl(webhookUrl)) {
      flushPendingWebhookQueue(webhookUrl).catch(() => { });

      try {
        const localRegs = getStoredRegistrations();
        const syncedRaw = localStorage.getItem(SYNCED_REG_HASH_KEY);
        const syncedMap: Record<string, number> = syncedRaw ? JSON.parse(syncedRaw) : {};
        const nowMs = Date.now();

        for (const localReg of localRegs) {
          if (!localReg.email || !localReg.fullName) continue;
          const emailKey = localReg.email.trim().toLowerCase();
          const nameKey = localReg.fullName.trim().toLowerCase();
          const onSheet = sheetRegistrations.find(
            (sr) =>
              sr.email &&
              sr.email.trim().toLowerCase() === emailKey &&
              sr.fullName.trim().toLowerCase() === nameKey
          );

          const needsSync =
            !onSheet || (localReg.termsAccepted && !onSheet.termsAccepted);
          const syncHash = `${emailKey}_${nameKey}_${localReg.termsAccepted ? 'signed' : 'draft'}_${webhookUrl.slice(-16)}`;
          const lastAttempt = syncedMap[syncHash] || 0;

          if (needsSync && nowMs - lastAttempt > 45000) {
            syncedMap[syncHash] = nowMs;
            localStorage.setItem(SYNCED_REG_HASH_KEY, JSON.stringify(syncedMap));
            callAppsScriptWebhook({
              action: 'register',
              requestId: `autosync_${emailKey}_${nameKey}_${localReg.termsAccepted ? 'signed' : 'draft'}`,
              ...localReg,
            }).catch(() => { });
          }
        }

        // Đồng bộ bù trạng thái "Đã tạo mật khẩu mới" nếu khách đã đổi pass trên trình duyệt mà Sheet chưa cập nhật
        for (const [codeKey, customVal] of Object.entries(customPassMap)) {
          const hashStr = computePasswordHash(codeKey, customVal);
          const sheetAcc = accountRows.find((ar) => ar.code.toUpperCase() === codeKey);
          const sheetUser = approvedRows.find((ur) => ur.code.toUpperCase() === codeKey);
          const sheetHasHash =
            (sheetAcc && extractPasswordHash(sheetAcc.currentTempPassword) === hashStr) ||
            (sheetUser && extractPasswordHash(sheetUser.currentTempPassword) === hashStr);

          const passSyncKey = `pass_${codeKey}_${hashStr}_${webhookUrl.slice(-12)}`;
          if (!sheetHasHash && nowMs - (syncedMap[passSyncKey] || 0) > 45000) {
            syncedMap[passSyncKey] = nowMs;
            localStorage.setItem(SYNCED_REG_HASH_KEY, JSON.stringify(syncedMap));
            const email = sheetAcc?.registeredGmail || sheetUser?.registeredGmail || '';
            const fullName = sheetAcc?.clientName || sheetUser?.clientName || 'Khách hàng SYNAPES';
            changeUserPasswordViaSheet({
              code: codeKey,
              email,
              passwordHash: hashStr,
              fullName,
            }).catch(() => { });
          }
        }
      } catch {
        // ignore
      }
    }

    if (finalRows.length > 0) {
      return finalRows;
    }
  } catch (err) {
    console.warn('Error syncing both tabs from Google Sheet:', err);
  }

  const cached = getCachedSheetRows();
  return cached || [];
}

/**
 * Xác định phân hạng gói cước của tài khoản ('personal' | 'enterprise').
 * Các tính năng BYOK LABS (Dựng mô hình 3D 6 chuẩn & Nhân bản Video BYOK) đều mở khóa cho mọi loại gói.
 * Tài khoản Gói Cá Nhân Hóa ('personal') hoặc chưa đăng nhập trả về 'personal'.
 */
export function resolveUserPlanTier(
  user: UserAccount | null | undefined,
  sheetAccounts?: EngineerSheetRow[]
): ContractCategory {
  if (!user) return 'personal';

  const codeNorm = (user.code || '').trim().toUpperCase();
  const emailNorm = (user.email || '').trim().toLowerCase();

  // 1. Kiểm tra dữ liệu đăng ký hợp đồng cục bộ (trình duyệt)
  try {
    const regs = typeof window !== 'undefined' ? getStoredRegistrations() : [];
    const matchedReg = regs.find((r) => {
      const regCode = (r.assignedCode || '').trim().toUpperCase();
      const regEmail = (r.email || '').trim().toLowerCase();
      return (codeNorm && regCode === codeNorm) || (emailNorm && regEmail === emailNorm);
    });
    if (matchedReg) {
      if (
        matchedReg.contractCategory === 'enterprise' ||
        matchedReg.contractPackage?.startsWith('enterprise') ||
        /toàn\s*hệ|\bultra\b/i.test(matchedReg.contractPackageName || '')
      ) {
        return 'enterprise';
      }
      if (matchedReg.contractCategory === 'personal') {
        return 'personal';
      }
    }
  } catch {
    // ignore storage errors in non-browser contexts
  }

  // 2. Tài khoản Gói Toàn Hệ (Enterprise / Admin) mặc định
  const ENTERPRISE_CORE_CODES = ['SNP_2611092202', 'VIP-001', 'VIP-003'];
  if (codeNorm && ENTERPRISE_CORE_CODES.includes(codeNorm)) {
    return 'enterprise';
  }

  // 3. Tài khoản Gói Cá Nhân Hóa mặc định (vẫn sử dụng đầy đủ các khối BYOK LABS)
  const PERSONAL_CORE_CODES = ['VIP-002', 'VIP-004', 'VIP-005', 'FYER-72626', 'FYER-051126'];
  if (codeNorm && PERSONAL_CORE_CODES.includes(codeNorm)) {
    return 'personal';
  }

  // 4. Trường planTier được Server / Google Sheet gắn trực tiếp khi đăng nhập
  if (user.planTier === 'enterprise' || user.planTier === 'personal') {
    return user.planTier;
  }

  // 5. Đối chiếu ghi chú gói trên Google Sheet
  if (Array.isArray(sheetAccounts) && sheetAccounts.length > 0) {
    const sheetRow = sheetAccounts.find((row) => {
      const rowCode = (row.code || '').trim().toUpperCase();
      const rowEmail = (row.registeredGmail || '').trim().toLowerCase();
      return (codeNorm && rowCode === codeNorm) || (emailNorm && rowEmail === emailNorm);
    });
    const notes = sheetRow?.engineerNotes || '';
    if (/toàn\s*hệ|enterprise|doanh\s*nghiệp\s*max|\bultra\b/i.test(notes) && !/cá\s*nhân/i.test(notes)) {
      return 'enterprise';
    }
  }

  return 'personal';
}
