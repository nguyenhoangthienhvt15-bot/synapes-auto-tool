import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  GOOGLE_OAUTH_STATE_TTL_MS,
  GOOGLE_OAUTH_SCOPES,
  FACEBOOK_STANDARD_SCOPES,
  FACEBOOK_PAGE_PUBLISH_SCOPES,
  FACEBOOK_OAUTH_SCOPES,
  TIKTOK_BASIC_SCOPES,
  TIKTOK_UPLOAD_SCOPES,
  TIKTOK_FULL_PUBLISH_SCOPES,
  TIKTOK_HAS_EXPLICIT_SCOPES,
  TIKTOK_OAUTH_SCOPES,
  pruneOAuthStateCaches,
  resolveRequestOrigin,
  resolveBrowserOrigin,
  extractTikTokTokenPayload,
  extractTikTokErrorMessage,
  extractMetaErrorMessage,
  buildMetaAppSecretProof,
} from './social/oauthHelpers.mjs';

const googleOAuthPendingStates = new Map();
const usedOAuthStateNonces = new Map();
const oauthFlowResults = new Map();
const MAX_MEDIA_JSON_BYTES = Math.min(
  20 * 1024 * 1024,
  Math.max(2 * 1024 * 1024, Number(process.env.MAX_MEDIA_JSON_BYTES) || 16 * 1024 * 1024)
);
const MAX_CONCURRENT_MEDIA_UPLOADS = 2;
let activeLargeMediaUploads = 0;

function pruneGoogleOAuthStates() {
  pruneOAuthStateCaches(googleOAuthPendingStates, usedOAuthStateNonces, oauthFlowResults);
}

function createPkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForInlineScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\//g, '\\/');
}

function renderOAuthCallbackHtml({
  statusCode = 200,
  success,
  platform,
  message,
  payload = null,
  targetOrigin = '',
  flowId = '',
}) {
  const pf = String(platform || 'youtube').toLowerCase();
  const providerLabel =
    pf === 'facebook' ? 'Facebook / Meta' : pf === 'tiktok' ? 'TikTok' : 'Google';
  const safePayload = {
    type: pf === 'youtube' || pf === 'drive' ? 'SYNAPES_GOOGLE_OAUTH_RESULT' : 'SYNAPES_OAUTH_RESULT',
    success: Boolean(success),
    platform: pf,
    flowId: String(flowId || ''),
    message: String(message || ''),
    channel: payload || null,
  };
  const safeOrigin = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(String(targetOrigin || ''))
    ? String(targetOrigin)
    : '';
  const cspNonce = crypto.randomBytes(16).toString('base64');
  const titleText = success
    ? `Kết Nối ${providerLabel} OAuth 2.0 Thành Công`
    : `Xác Thực ${providerLabel} OAuth 2.0 Thất Bại`;
  const badgeColor = success ? '#059669' : '#dc2626';
  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtmlText(titleText)} — SYNAPES Studio</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f4f5;color:#18181b;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}
    .card{background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:14px;max-width:440px;width:100%;padding:24px;box-shadow:0 12px 32px rgba(0,0,0,.08)}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;color:#fff;background:${badgeColor};margin-bottom:12px}
    h1{font-size:16px;margin:0 0 8px}
    p{font-size:13px;line-height:1.5;color:#52525b;margin:0 0 12px}
    .hint{font-size:12px;color:#059669;font-weight:600;margin:0 0 16px;display:none}
    button{background:#18181b;color:#fff;border:none;border-radius:8px;padding:9px 14px;font-size:12px;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${success ? 'OAUTH VERIFIED' : 'OAUTH ERROR'}</span>
    <h1>${escapeHtmlText(titleText)}</h1>
    <p>${escapeHtmlText(message)}</p>
    <p id="oauth-sync-hint" class="hint">Trạng thái đã tự động đồng bộ về SYNAPES Studio. Bạn có thể đóng cửa sổ này.</p>
    <button id="oauth-close-btn" type="button">Đóng cửa sổ và quay lại Studio</button>
  </div>
  <script nonce="${cspNonce}">
    (function(){
      var data = ${safeJsonForInlineScript(safePayload)};
      var origin = ${safeJsonForInlineScript(safeOrigin)};
      var btn = document.getElementById('oauth-close-btn');
      var hint = document.getElementById('oauth-sync-hint');
      var reportBridgeErr = function(ctx, err) {
        if (window.console && typeof window.console.debug === 'function') {
          window.console.debug('[OAuthBridge:' + ctx + ']', err);
        }
      };
      if (btn) btn.addEventListener('click', function(){ try { window.close(); } catch (e) { reportBridgeErr('btn_close', e); } });
      try {
        if (window.opener && !window.opener.closed && origin) {
          window.opener.postMessage(data, origin);
        }
      } catch (e) { reportBridgeErr('postMessage', e); }
      try {
        if (typeof BroadcastChannel === 'function') {
          var bc = new BroadcastChannel('synapes_oauth_channel');
          bc.postMessage(data);
          setTimeout(function(){ try { bc.close(); } catch (e) { reportBridgeErr('bc_close', e); } }, 300);
        }
      } catch (e) { reportBridgeErr('BroadcastChannel', e); }
      try {
        localStorage.setItem('synapes_oauth_bridge', JSON.stringify({ payload: data, ts: Date.now() }));
      } catch (e) { reportBridgeErr('localStorage', e); }
      setTimeout(function(){
        try { window.close(); } catch (e) { reportBridgeErr('auto_close', e); }
        if (hint) hint.style.display = 'block';
      }, 1200);
    })();
  </script>
</body>
</html>`;
  return {
    statusCode,
    html,
    coopHeader: 'same-origin-allow-popups',
    cspHeader: `default-src 'self'; script-src 'nonce-${cspNonce}'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self';`,
  };
}

async function fetchGoogleTokenInfoAndProfile(accessToken, platform = 'youtube', fetchFn = fetch) {
  const pf = String(platform || 'youtube').toLowerCase();
  let tokenInfo;
  try {
    const infoRes = await fetchFn(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { timeoutMs: 12000, signal: AbortSignal.timeout(12000) }
    );
    if (!infoRes.ok) {
      return {
        valid: false,
        statusCode: 401,
        reason: `Máy chủ Google OAuth2 từ chối token (HTTP ${infoRes.status}). Token không tồn tại hoặc đã hết hạn.`,
      };
    }
    tokenInfo = await infoRes.json().catch(() => ({}));
  } catch {
    return {
      valid: false,
      statusCode: 401,
      reason: 'Không thể xác thực Token trực tuyến với máy chủ Google OAuth2 (tokeninfo unreachable/invalid).',
    };
  }

  const grantedScopes = String(tokenInfo?.scope || '')
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const email = String(tokenInfo?.email || '').trim();
  const expiresIn = Math.max(0, Number(tokenInfo?.expires_in || 0));

  if (pf === 'youtube') {
    const hasYtScope = grantedScopes.some((s) =>
      s.includes('youtube.readonly') ||
      s.includes('youtube.upload') ||
      s.includes('youtube.force-ssl') ||
      s === 'https://www.googleapis.com/auth/youtube'
    );
    if (!hasYtScope) {
      return {
        valid: false,
        statusCode: 403,
        reason:
          'OAuth Token hợp lệ nhưng thiếu quyền YouTube Data API v3 (youtube.readonly / youtube.upload). Vui lòng chọn đúng scope YouTube khi đăng nhập Google.',
      };
    }

    let profile = {
      channelId: '',
      channelName: '',
      handleOrUrl: '',
      avatarUrl: '',
      subscriberCount: 0,
      hiddenSubscriberCount: false,
      videoCount: 0,
      viewCount: 0,
      hasYouTubeChannel: false,
      warning: '',
    };

    try {
      const ytRes = await fetchFn(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true',
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeoutMs: 7000,
          signal: AbortSignal.timeout(7000),
        }
      );
      if (ytRes.ok) {
        const ytJson = await ytRes.json().catch(() => ({}));
        const item = Array.isArray(ytJson?.items) ? ytJson.items[0] : null;
        if (item) {
          const rawCustomUrl = String(item?.snippet?.customUrl || '').trim();
          const normalizedHandle = rawCustomUrl
            ? (rawCustomUrl.startsWith('@') || rawCustomUrl.startsWith('http') ? rawCustomUrl : `@${rawCustomUrl}`)
            : `https://www.youtube.com/channel/${item.id}`;
          profile = {
            channelId: String(item.id || ''),
            channelName: String(item?.snippet?.title || '').trim(),
            handleOrUrl: normalizedHandle,
            avatarUrl: String(
              item?.snippet?.thumbnails?.medium?.url ||
              item?.snippet?.thumbnails?.default?.url ||
              item?.snippet?.thumbnails?.high?.url ||
              ''
            ).trim(),
            subscriberCount: Number(item?.statistics?.subscriberCount || 0),
            hiddenSubscriberCount: Boolean(item?.statistics?.hiddenSubscriberCount),
            videoCount: Number(item?.statistics?.videoCount || 0),
            viewCount: Number(item?.statistics?.viewCount || 0),
            hasYouTubeChannel: true,
            warning: '',
          };
        } else {
          profile.warning =
            'Tài khoản Google đã xác thực nhưng chưa khởi tạo Kênh YouTube tại youtube.com/create_channel.';
        }
      } else {
        const ytErrJson = await ytRes.json().catch(() => ({}));
        const ytErrMsg = String(ytErrJson?.error?.message || `HTTP ${ytRes.status}`);
        profile.warning = `Không thể đọc danh sách kênh từ YouTube Data API v3 (${ytErrMsg}).`;
      }
    } catch {
      profile.warning = 'Không thể truy vấn YouTube Data API v3 (timeout/network).';
    }

    if (!profile.channelName || !email) {
      try {
        const uiRes = await fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeoutMs: 5000,
          signal: AbortSignal.timeout(5000),
        });
        if (uiRes.ok) {
          const ui = await uiRes.json().catch(() => ({}));
          if (!profile.channelName && ui?.name) profile.channelName = String(ui.name).trim();
          if (!profile.avatarUrl && ui?.picture) profile.avatarUrl = String(ui.picture).trim();
          if (!profile.handleOrUrl && (ui?.email || email)) {
            profile.handleOrUrl = ui?.email || email;
          }
          if (ui?.email && !profile.email) profile.email = String(ui.email).trim();
        }
      } catch {
        // non-fatal userinfo fallback
      }
    }

    return {
      valid: true,
      email: email || profile.email || '',
      grantedScopes,
      expiresIn,
      aud: String(tokenInfo?.aud || ''),
      profile,
    };
  }

  if (pf === 'drive') {
    const hasDriveScope = grantedScopes.some((s) =>
      s.includes('drive.file') || s === 'https://www.googleapis.com/auth/drive' || s.includes('drive.readonly')
    );
    if (!hasDriveScope) {
      return {
        valid: false,
        statusCode: 403,
        reason: 'OAuth Token thiếu quyền Google Drive API (drive.file).',
      };
    }
    let profile = {
      channelId: '',
      channelName: '',
      handleOrUrl: 'Google Drive API v3 (drive.file)',
      avatarUrl: '',
      subscriberCount: 0,
      videoCount: 0,
      hasYouTubeChannel: false,
      warning: '',
    };
    try {
      const uiRes = await fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeoutMs: 5000,
        signal: AbortSignal.timeout(5000),
      });
      if (uiRes.ok) {
        const ui = await uiRes.json().catch(() => ({}));
        profile.channelName = String(ui?.name || ui?.email || '').trim();
        profile.avatarUrl = String(ui?.picture || '').trim();
        if (ui?.email) profile.email = String(ui.email).trim();
      }
    } catch {
      // non-fatal
    }
    return {
      valid: true,
      email: email || profile.email || '',
      grantedScopes,
      expiresIn,
      aud: String(tokenInfo?.aud || ''),
      profile,
    };
  }

  return {
    valid: true,
    email,
    grantedScopes,
    expiresIn,
    aud: String(tokenInfo?.aud || ''),
    profile: null,
  };
}

async function refreshGoogleOAuthAccessToken({ refreshToken, clientId, clientSecret, fetchFn = fetch }) {
  if (!refreshToken || !clientId) {
    return { ok: false, error: 'Thiếu refresh_token hoặc client_id để gia hạn OAuth Token.' };
  }
  try {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    });
    if (clientSecret) {
      params.set('client_secret', clientSecret);
    }
    const resp = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      timeoutMs: 7000,
      signal: AbortSignal.timeout(7000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      return {
        ok: false,
        error: data?.error_description || data?.error || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      access_token: data.access_token,
      expires_in: Number(data.expires_in || 3600),
      scope: String(data.scope || ''),
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

async function exchangeFacebookLongLivedToken({ accessToken, appId, appSecret, fetchFn = fetch }) {
  if (!accessToken || !appId || !appSecret) {
    return { ok: false, error: 'Missing META_APP_ID / META_APP_SECRET for long-lived token exchange.' };
  }
  try {
    const qs = new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: accessToken,
    });
    const resp = await fetchFn(`https://graph.facebook.com/v21.0/oauth/access_token?${qs.toString()}`, {
      method: 'GET',
      timeoutMs: 10000,
      signal: AbortSignal.timeout(10000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      return { ok: false, error: extractMetaErrorMessage(data, resp.status) };
    }
    return {
      ok: true,
      access_token: String(data.access_token),
      expires_in: Number(data.expires_in || 5184000),
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

async function refreshTikTokOAuthAccessToken({ refreshToken, clientKey, clientSecret, fetchFn = fetch }) {
  if (!refreshToken || !clientKey || !clientSecret) {
    return { ok: false, error: 'Missing TikTok refresh_token or TIKTOK_CLIENT_KEY/SECRET.' };
  }
  try {
    const params = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const resp = await fetchFn('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cache-Control': 'no-cache',
        Accept: 'application/json',
      },
      body: params.toString(),
      timeoutMs: 10000,
      signal: AbortSignal.timeout(10000),
    });
    const rawJson = await resp.json().catch(() => ({}));
    const data = extractTikTokTokenPayload(rawJson);
    if (!resp.ok || !data?.access_token) {
      return { ok: false, error: extractTikTokErrorMessage(rawJson, resp.status) };
    }
    return {
      ok: true,
      access_token: String(data.access_token),
      refresh_token: String(data.refresh_token || refreshToken),
      expires_in: Number(data.expires_in || 86400),
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

export function extractGoogleDriveFolderId(folderUrl = '') {
  const raw = String(folderUrl || '').trim();
  if (!raw) return '';
  if (/^[a-zA-Z0-9_-]{10,}$/.test(raw) && !raw.includes('://')) return raw;
  const folderMatch = /\/folders\/([a-zA-Z0-9_-]+)/i.exec(raw);
  if (folderMatch) return folderMatch[1];
  const idMatch = /[?&]id=([a-zA-Z0-9_-]+)/i.exec(raw);
  return idMatch ? idMatch[1] : '';
}

export async function uploadJsonToGoogleDriveV3(
  accessToken,
  fileName,
  jsonContent,
  { folderUrl = '', folderId = '', safeOutboundFetch = fetch } = {}
) {
  const resolvedFolderId = String(folderId || extractGoogleDriveFolderId(folderUrl) || '').trim();
  const boundary = `synapes_drive_${crypto.randomBytes(8).toString('hex')}`;
  const metadataPart = JSON.stringify({
    name: fileName,
    mimeType: 'application/json',
    ...(resolvedFolderId ? { parents: [resolvedFolderId] } : {}),
  });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadataPart,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const res = await safeOutboundFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
      timeoutMs: 15000,
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    return {
      ok: false,
      statusCode: res.status,
      error: String(data?.error?.message || `Google Drive API HTTP ${res.status}`),
    };
  }
  return {
    ok: true,
    fileId: String(data.id),
    fileName: String(data.name || fileName),
    webViewLink: String(data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`),
  };
}

export async function resolveValidGoogleOAuthTokenForUser({
  userCode,
  platform = 'youtube',
  CHANNELS_REGISTRY_FILE,
  DRIVE_REGISTRY_FILE,
  readJsonRegistry,
  writeJsonRegistry,
  withFileLock,
  encryptSecretAes256Gcm,
  decryptSecretAes256Gcm,
  safeOutboundFetch = fetch,
}) {
  const initialChannels = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
  const initialDrive = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
  const rec =
    platform === 'drive'
      ? initialChannels[userCode]?.drive || initialDrive[userCode]
      : initialChannels[userCode]?.[platform];

  if (!rec || !rec.encryptedOAuthToken) {
    return { ok: false, statusCode: 400, reason: `Chưa có OAuth Token cho ${platform.toUpperCase()}.` };
  }

  let accessToken = decryptSecretAes256Gcm(rec.encryptedOAuthToken);
  let check = accessToken
    ? await fetchGoogleTokenInfoAndProfile(accessToken, platform, safeOutboundFetch)
    : { valid: false, statusCode: 401, reason: 'Không giải mã được OAuth Access Token.' };

  if (!check.valid && rec.encryptedRefreshToken) {
    const refreshToken = decryptSecretAes256Gcm(rec.encryptedRefreshToken);
    const clientId = String(process.env.GOOGLE_CLIENT_ID || rec.oauthClientId || '').trim();
    const clientSecret = String(
      process.env.GOOGLE_CLIENT_SECRET ||
        (rec.encryptedClientSecret ? decryptSecretAes256Gcm(rec.encryptedClientSecret) : '')
    ).trim();
    const refreshed = await refreshGoogleOAuthAccessToken({
      refreshToken,
      clientId,
      clientSecret,
      fetchFn: safeOutboundFetch,
    });
    if (refreshed.ok && refreshed.access_token) {
      accessToken = refreshed.access_token;
      const masked =
        accessToken.length > 10 ? `${accessToken.slice(0, 6)}...${accessToken.slice(-4)}` : '****';
      const newExpiresAt = refreshed.expires_in
        ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString()
        : rec.expiresAt || '';
      check = await fetchGoogleTokenInfoAndProfile(accessToken, platform, safeOutboundFetch);
      if (check.valid) {
        const updatedFields = {
          encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
          maskedToken: masked,
          tokenLength: accessToken.length,
          ...(newExpiresAt ? { expiresAt: newExpiresAt } : {}),
          status: 'connected',
          updatedAt: new Date().toISOString(),
        };
        await withFileLock(CHANNELS_REGISTRY_FILE, () => {
          const freshChannels = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
          if (freshChannels[userCode]?.[platform]) {
            freshChannels[userCode][platform] = {
              ...freshChannels[userCode][platform],
              ...updatedFields,
            };
            writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshChannels);
          }
        });
        if (platform === 'drive') {
          await withFileLock(DRIVE_REGISTRY_FILE, () => {
            const freshDrive = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
            if (freshDrive[userCode]) {
              freshDrive[userCode] = {
                ...freshDrive[userCode],
                ...updatedFields,
              };
              writeJsonRegistry(DRIVE_REGISTRY_FILE, freshDrive);
            }
          });
        }
      }
    }
  }

  if (!check.valid) {
    await withFileLock(CHANNELS_REGISTRY_FILE, () => {
      const freshChannels = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
      if (freshChannels[userCode]?.[platform]) {
        freshChannels[userCode][platform] = {
          ...freshChannels[userCode][platform],
          status: 'reauth_needed',
        };
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshChannels);
      }
    });
    if (platform === 'drive') {
      await withFileLock(DRIVE_REGISTRY_FILE, () => {
        const freshDrive = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
        if (freshDrive[userCode]) {
          freshDrive[userCode] = {
            ...freshDrive[userCode],
            status: 'reauth_needed',
          };
          writeJsonRegistry(DRIVE_REGISTRY_FILE, freshDrive);
        }
      });
    }
    return {
      ok: false,
      statusCode: check.statusCode || 401,
      reason: check.reason || 'Google OAuth Token không hợp lệ hoặc đã hết hạn.',
    };
  }

  return { ok: true, accessToken, grantedScopes: check.grantedScopes || [], profile: check.profile || {} };
}

export async function handleSocialDriveRoutes(ctx) {
  const {
    req,
    res,
    rawUrl,
    cleanUrl,
    AUTH_TOKEN_SECRET,
    CHANNELS_REGISTRY_FILE,
    DRIVE_REGISTRY_FILE,
    DRIVE_ARCHIVES_DIR,
    DATA_DIR,
    constantTimeVerify,
    requireUserAuth,
    readJsonBody,
    readJsonRegistry,
    writeJsonRegistry,
    writeJsonAtomic,
    withFileLock,
    encryptSecretAes256Gcm,
    decryptSecretAes256Gcm,
    resolveAndValidateSafeUrl,
    safeOutboundFetch,
  } = ctx;

  const effectiveDataDir = DATA_DIR || path.resolve(process.cwd(), 'data');

  const readRawTextBody = (request, maxBytes = 64 * 1024) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      request.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          request.destroy();
          reject(new Error('Payload Too Large'));
          return;
        }
        chunks.push(chunk);
      });
      request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      request.on('error', reject);
    });

  const oauthStateAesKey = crypto
    .createHash('sha256')
    .update(`synapes_oauth_state_v2:${AUTH_TOKEN_SECRET}`)
    .digest();

  const OAUTH_PENDING_STATES_FILE = path.join(effectiveDataDir, 'oauth_pending_states.json');

  const sealOAuthState = (payloadObj) => {
    const nonce = crypto.randomBytes(16).toString('hex');
    const exp = Date.now() + GOOGLE_OAUTH_STATE_TTL_MS;
    const compactFull = { ...payloadObj, nonce, flowId: nonce, exp, createdAt: Date.now() };
    const pf = String(compactFull.platform || '').toLowerCase();
    const cbSegment = pf === 'youtube' || pf === 'drive' ? 'google' : pf;
    let derivedOrigin = String(compactFull.origin || '').trim();
    if (!derivedOrigin && compactFull.redirectUri) {
      try {
        derivedOrigin = new URL(String(compactFull.redirectUri)).origin;
      } catch {
        derivedOrigin = '';
      }
    }
    const isStandardRedirect =
      Boolean(derivedOrigin) &&
      String(compactFull.redirectUri || '') === `${derivedOrigin}/api/oauth/${cbSegment}/callback`;
    // Keep URL state compact (<= 256 chars) while storing full credentials/codeVerifier safely server-side
    const wireObj = {
      u: compactFull.userCode,
      p: compactFull.platform,
      ...(isStandardRedirect ? { o: derivedOrigin } : { r: compactFull.redirectUri }),
      n: nonce,
      e: Math.floor(exp / 1000),
    };
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', oauthStateAesKey, iv);
    const ct = Buffer.concat([cipher.update(JSON.stringify(wireObj), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const stateToken = `st1.${Buffer.concat([iv, tag, ct]).toString('base64url')}`;
    googleOAuthPendingStates.set(nonce, compactFull);
    try {
      const now = Date.now();
      const reg = readJsonRegistry(OAUTH_PENDING_STATES_FILE, {});
      const pruned = {};
      for (const [k, v] of Object.entries(reg)) {
        if (v && typeof v === 'object' && now <= Number(v.exp || 0) && typeof v.data === 'string') {
          pruned[k] = v;
        }
      }
      pruned[nonce] = {
        exp: compactFull.exp,
        data: encryptSecretAes256Gcm(JSON.stringify(compactFull)),
      };
      const keys = Object.keys(pruned);
      if (keys.length > 200) {
        for (const oldK of keys.slice(0, keys.length - 200)) delete pruned[oldK];
      }
      writeJsonAtomic(OAUTH_PENDING_STATES_FILE, pruned, 0);
    } catch {
      // non-fatal disk pending cache
    }
    oauthFlowResults.set(nonce, {
      status: 'pending',
      userCode: compactFull.userCode,
      platform: compactFull.platform,
      message: '',
      channel: null,
      createdAt: Date.now(),
    });
    return { stateToken, flowId: nonce };
  };

  const unsealOAuthState = (rawState, expectedPlatform = '') => {
    pruneGoogleOAuthStates();
    const s = String(rawState || '').trim();
    if (!s) return null;
    if (googleOAuthPendingStates.has(s)) {
      const legacy = googleOAuthPendingStates.get(s);
      googleOAuthPendingStates.delete(s);
      if (expectedPlatform && legacy?.platform !== expectedPlatform) return null;
      return legacy;
    }
    if (!s.startsWith('st1.')) return null;
    try {
      const rawBuf = Buffer.from(s.slice(4), 'base64url');
      let parsed = null;
      if (rawBuf.subarray(0, 11).toString('utf8') === 'enc:gcm:v1:') {
        const decStr = decryptSecretAes256Gcm(rawBuf.toString('utf8'));
        if (!decStr) return null;
        parsed = JSON.parse(decStr);
      } else {
        if (rawBuf.length < 29) return null;
        const iv = rawBuf.subarray(0, 12);
        const tag = rawBuf.subarray(12, 28);
        const ct = rawBuf.subarray(28);
        const decipher = crypto.createDecipheriv('aes-256-gcm', oauthStateAesKey, iv);
        decipher.setAuthTag(tag);
        const decStr = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
        const wire = JSON.parse(decStr);
        if (!wire || typeof wire !== 'object') return null;
        const pf = String(wire.p || '');
        const cbSegment = pf === 'youtube' || pf === 'drive' ? 'google' : pf;
        let derivedOrigin = String(wire.o || '');
        if (!derivedOrigin && wire.r) {
          try {
            derivedOrigin = new URL(String(wire.r)).origin;
          } catch {
            derivedOrigin = '';
          }
        }
        const resolvedRedirectUri =
          String(wire.r || '').trim() ||
          (derivedOrigin ? `${derivedOrigin}/api/oauth/${cbSegment}/callback` : '');
        parsed = {
          userCode: wire.u,
          platform: pf,
          redirectUri: resolvedRedirectUri,
          origin: derivedOrigin,
          nonce: wire.n,
          flowId: wire.n,
          exp: Number(wire.e || 0) * 1000,
        };
      }
      if (!parsed || typeof parsed !== 'object') return null;
      const exp = Number(parsed.exp || 0);
      if (!Number.isFinite(exp) || Date.now() > exp) return null;
      const nonce = String(parsed.nonce || '');
      if (!nonce || usedOAuthStateNonces.has(nonce)) return null;
      if (expectedPlatform && parsed.platform !== expectedPlatform) return null;

      let storedPending = googleOAuthPendingStates.get(nonce) || null;
      if (!storedPending) {
        try {
          const reg = readJsonRegistry(OAUTH_PENDING_STATES_FILE, {});
          const entry = reg?.[nonce];
          const encryptedState = typeof entry === 'string' ? entry : (entry && typeof entry.data === 'string' ? entry.data : '');
          if (encryptedState) {
            const dec = decryptSecretAes256Gcm(encryptedState);
            if (dec) storedPending = JSON.parse(dec);
          }
        } catch {
          // ignore disk read fallback failure
        }
      }
      const hydrated = storedPending
        ? { ...parsed, ...storedPending, flowId: storedPending.flowId || parsed.flowId || nonce }
        : {
            ...parsed,
            ...(parsed.platform === 'youtube' || parsed.platform === 'drive'
              ? { clientId: '__ENV__', clientSecret: '__ENV__' }
              : parsed.platform === 'facebook'
                ? { appId: '__ENV__', appSecret: '__ENV__' }
                : { clientKey: '__ENV__', clientSecret: '__ENV__' }),
            flowId: parsed.flowId || nonce,
          };

      usedOAuthStateNonces.set(nonce, exp);
      googleOAuthPendingStates.delete(nonce);
      return hydrated;
    } catch {
      return null;
    }
  };

  const OAUTH_FLOW_RESULTS_FILE = path.join(effectiveDataDir, 'oauth_flow_results.json');

  const persistOAuthFlowEntry = (flowId, entry) => {
    if (!flowId || !entry) return;
    oauthFlowResults.set(flowId, entry);
    try {
      const now = Date.now();
      const reg = readJsonRegistry(OAUTH_FLOW_RESULTS_FILE, {});
      const pruned = {};
      for (const [k, v] of Object.entries(reg)) {
        if (v && now - Number(v.createdAt || 0) <= GOOGLE_OAUTH_STATE_TTL_MS) {
          pruned[k] = v;
        }
      }
      pruned[flowId] = entry;
      const keys = Object.keys(pruned);
      if (keys.length > 200) {
        for (const oldK of keys.slice(0, keys.length - 200)) {
          delete pruned[oldK];
        }
      }
      writeJsonAtomic(OAUTH_FLOW_RESULTS_FILE, pruned, 0);
    } catch {
      // non-fatal disk cache fallback
    }
  };

  const readOAuthFlowEntry = (flowId) => {
    if (!flowId) return null;
    const mem = oauthFlowResults.get(flowId);
    if (mem) return mem;
    try {
      const reg = readJsonRegistry(OAUTH_FLOW_RESULTS_FILE, {});
      const diskEntry = reg?.[flowId];
      if (diskEntry && Date.now() - Number(diskEntry.createdAt || 0) <= GOOGLE_OAUTH_STATE_TTL_MS) {
        oauthFlowResults.set(flowId, diskEntry);
        return diskEntry;
      }
    } catch {
      // ignore disk read failure
    }
    return null;
  };

  const sendOAuthCallbackResult = ({
    statusCode = 200,
    success,
    platform,
    message,
    payload = null,
    pending = null,
  }) => {
    const flowId = String(pending?.flowId || pending?.nonce || '');
    if (flowId && pending?.userCode) {
      persistOAuthFlowEntry(flowId, {
        status: success ? 'success' : 'error',
        userCode: String(pending.userCode).toUpperCase(),
        platform: String(platform || pending.platform || '').toLowerCase(),
        message: String(message || ''),
        channel: payload || null,
        createdAt: Date.now(),
      });
    }
    const rendered = renderOAuthCallbackHtml({
      statusCode,
      success,
      platform,
      message,
      payload,
      targetOrigin: pending?.origin || '',
      flowId,
    });
    res.writeHead(rendered.statusCode, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': rendered.cspHeader,
      'Cross-Origin-Opener-Policy': rendered.coopHeader,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    res.end(rendered.html);
    return true;
  };

  const resolveValidGoogleOAuthToken = (userCode, platform = 'youtube') =>
    resolveValidGoogleOAuthTokenForUser({
      userCode,
      platform,
      CHANNELS_REGISTRY_FILE,
      DRIVE_REGISTRY_FILE,
      readJsonRegistry,
      writeJsonRegistry,
      withFileLock,
      encryptSecretAes256Gcm,
      decryptSecretAes256Gcm,
      safeOutboundFetch,
    });

  const serializePublicChannelRecord = (rec) => {
    if (!rec || typeof rec !== 'object') return null;
    const {
      encryptedOAuthToken,
      encryptedRefreshToken,
      encryptedClientSecret: _encryptedClientSecret,
      encryptedManagedPageTokens: _encryptedManagedPageTokens,
      ...safe
    } = rec;
    return {
      ...safe,
      hasRefreshToken: Boolean(rec.hasRefreshToken || encryptedRefreshToken),
      encryptedAtRest: Boolean(encryptedOAuthToken),
    };
  };

  const validateOAuthCredentialToken = async (tokenRaw, platform = 'google') => {
    const token = String(tokenRaw || '').trim();
    if (token.length < 16) {
      return { valid: false, statusCode: 400, reason: 'Access Token OAuth phải có ít nhất 16 ký tự hợp lệ.' };
    }
    if (/\s/.test(token)) {
      return { valid: false, statusCode: 400, reason: 'Access Token không được chứa khoảng trắng.' };
    }
    const lower = token.toLowerCase();
    const blockedDummy = ['demo', 'fake', 'sample', 'placeholder', 'test-token', 'test_token', 'example', '1234567890123456', 'synapes_demo', 'random', 'garbage'];
    if (blockedDummy.some((w) => lower === w || lower.includes(w))) {
      return { valid: false, statusCode: 401, reason: 'Từ chối Token giả lập/rác. Vui lòng nhập OAuth2 Access Token thực từ nhà phát triển.' };
    }

    const masked = token.length > 10 ? `${token.slice(0, 6)}...${token.slice(-4)}` : '****';

    // Hỗ trợ chữ ký HMAC cục bộ CHỈ trong môi trường kiểm thử tự động (Vitest / NODE_ENV=test)
    if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
      const signedMatch = token.match(/^synapes_oauth_verified_([a-z0-9]+)_([a-f0-9]{16,64})$/i);
      if (signedMatch) {
        const expectedHmac = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(`oauth:${signedMatch[1].toLowerCase()}`).digest('hex').slice(0, 24);
        if (constantTimeVerify(signedMatch[2].toLowerCase(), expectedHmac)) {
          return { valid: true, token, masked, verificationMode: 'hmac_signed_session' };
        }
        return { valid: false, statusCode: 401, reason: 'Chữ ký OAuth Token nội bộ không hợp lệ.' };
      }
    }

    const pf = String(platform || '').toLowerCase();
    if (pf === 'youtube' || pf === 'drive' || pf === 'google') {
      if (/^1\/\/[A-Za-z0-9\-_.]{20,}$/.test(token)) {
        return {
          valid: false,
          statusCode: 401,
          reason:
            'Refresh Token (1//...) không thể xác thực trực tiếp nếu không có Google OAuth Client ID & Secret. Vui lòng dùng Tab "Đăng nhập Google OAuth 2.0" hoặc dán Access Token (ya29.a0...).',
        };
      }
      const looksLikeGoogle = /^ya29\.[A-Za-z0-9\-_.]{18,}$/.test(token);
      if (!looksLikeGoogle) {
        return {
          valid: false,
          statusCode: 401,
          reason: 'Token Google/YouTube/Drive không đúng định dạng OAuth 2.0 (phải bắt đầu bằng ya29.a0...).',
        };
      }
      const verified = await fetchGoogleTokenInfoAndProfile(token, pf === 'drive' ? 'drive' : 'youtube', safeOutboundFetch);
      if (!verified.valid) {
        return {
          valid: false,
          statusCode: verified.statusCode || 401,
          reason: verified.reason,
        };
      }
      return {
        valid: true,
        token,
        masked,
        verificationMode: 'google_tokeninfo_verified',
        email: verified.email,
        grantedScopes: verified.grantedScopes,
        expiresIn: verified.expiresIn,
        profile: verified.profile,
      };
    }

    if (pf === 'facebook') {
      if (!/^EA[A-Za-z0-9|_.:+/=-]{20,}$/.test(token)) {
        return { valid: false, statusCode: 401, reason: 'Token Facebook/Meta Graph API phải bắt đầu bằng tiền tố EA/EAA hợp lệ.' };
      }
      try {
        const fbRes = await safeOutboundFetch(`https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(token)}`, {
          method: 'GET',
          timeoutMs: 10000,
        });
        const fbJson = await fbRes.json().catch(() => ({}));
        if (!fbRes.ok || !fbJson?.id) {
          return {
            valid: false,
            statusCode: 401,
            reason: `Meta Graph API từ chối Access Token (${extractMetaErrorMessage(fbJson, fbRes.status)}).`,
          };
        }
        return {
          valid: true,
          token,
          masked,
          verificationMode: 'meta_graph_verified',
          profile: {
            channelId: String(fbJson?.id || ''),
            channelName: String(fbJson?.name || ''),
          },
        };
      } catch {
        return { valid: false, statusCode: 401, reason: 'Không thể xác thực Token trực tuyến với Meta Graph API.' };
      }
    }

    if (pf === 'tiktok') {
      if (!/^(?:act|clt)\.[A-Za-z0-9\-_.~+/=:%]{16,}$/.test(token)) {
        return { valid: false, statusCode: 401, reason: 'Token TikTok Open API phải bắt đầu bằng act. hoặc clt. hợp lệ.' };
      }
      try {
        const ttRes = await safeOutboundFetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          timeoutMs: 10000,
        });
        const ttJson = await ttRes.json().catch(() => ({}));
        const ttErrCode = String(ttJson?.error?.code || '').trim();
        if (!ttRes.ok || (ttErrCode && ttErrCode !== 'ok')) {
          return {
            valid: false,
            statusCode: 401,
            reason: `TikTok Open API từ chối Access Token (${extractTikTokErrorMessage(ttJson, ttRes.status)}). Vui lòng kiểm tra lại OAuth Token.`,
          };
        }
        const ttUser = ttJson?.data?.user || {};
        return {
          valid: true,
          token,
          masked,
          verificationMode: 'tiktok_openapi_verified',
          profile: {
            channelId: String(ttUser.open_id || ''),
            channelName: String(ttUser.display_name || ''),
            avatarUrl: String(ttUser.avatar_url || ''),
          },
        };
      } catch {
        return {
          valid: false,
          statusCode: 401,
          reason: 'Không thể xác thực Access Token trực tuyến với TikTok Open API.',
        };
      }
    }

    return { valid: false, statusCode: 401, reason: 'Định dạng OAuth Token không được nền tảng hỗ trợ.' };
  };

  if (cleanUrl === '/api/oauth/google/config-status' && req.method === 'GET') {
    const reqOrigin = resolveRequestOrigin(req);
    const envClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const envClientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const envRedirectUri = String(process.env.GOOGLE_REDIRECT_URI || '').trim();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        success: true,
        serverConfigured: Boolean(envClientId && envClientSecret),
        hasClientId: Boolean(envClientId),
        redirectUri: envRedirectUri || `${reqOrigin}/api/oauth/google/callback`,
        origin: reqOrigin,
        scopes: GOOGLE_OAUTH_SCOPES,
      })
    );
    return true;
  }

  if (cleanUrl === '/api/oauth/google/start' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;

      const platform = String(body.platform || 'youtube').trim().toLowerCase();
      if (platform !== 'youtube' && platform !== 'drive') {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Google OAuth 2.0 chỉ hỗ trợ nền tảng YouTube và Google Drive.' }));
        return true;
      }

      const reqOrigin = resolveRequestOrigin(req);
      const browserOrigin = resolveBrowserOrigin(req, reqOrigin);
      const redirectUri = String(process.env.GOOGLE_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/google/callback`;
      const envClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      const envClientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
      const effectiveClientId = envClientId || String(body.clientId || '').trim();
      const effectiveClientSecret = envClientSecret || String(body.clientSecret || '').trim();

      if (!effectiveClientId || (!effectiveClientId.endsWith('.apps.googleusercontent.com') && effectiveClientId.length < 12)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'GOOGLE_OAUTH_CLIENT_REQUIRED',
            redirectUri,
            error:
              'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID. Vui lòng dán OAuth Client ID (*.apps.googleusercontent.com) từ Google Cloud Console hoặc chuyển sang Tab 2 để xác thực qua Google OAuth 2.0 Playground Access Token (ya29.a0...).',
          })
        );
        return true;
      }

      pruneGoogleOAuthStates();
      const { codeVerifier, codeChallenge } = createPkcePair();
      const scopes = GOOGLE_OAUTH_SCOPES[platform];
      const loginHint = String(body.loginHint || '').trim();
      const isUsingServerCreds = Boolean(envClientId && envClientSecret);

      const { stateToken: state, flowId } = sealOAuthState({
        userCode: auth.userCode,
        platform,
        clientId: isUsingServerCreds ? '__ENV__' : effectiveClientId,
        clientSecret: isUsingServerCreds ? '__ENV__' : effectiveClientSecret,
        redirectUri,
        origin: browserOrigin,
        codeVerifier,
      });

      const params = new URLSearchParams({
        client_id: effectiveClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: scopes.join(' '),
        access_type: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: 'false',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      if (loginHint) {
        params.set('login_hint', loginHint);
      }

      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          authUrl,
          state,
          flowId,
          redirectUri,
          usingServerCredentials: Boolean(envClientId),
          scopes,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không thể khởi tạo Google OAuth 2.0: ' + String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/oauth/google/callback' && req.method === 'GET') {
    const parsed = new URL(rawUrl, 'http://localhost');
    const state = String(parsed.searchParams.get('state') || '').trim();
    const code = String(parsed.searchParams.get('code') || '').trim();
    const oauthError = String(parsed.searchParams.get('error') || '').trim();
    const errorDescription = String(parsed.searchParams.get('error_description') || '').trim();

    const pending = unsealOAuthState(state);
    if (!pending || (pending.platform !== 'youtube' && pending.platform !== 'drive')) {
      const errDetail = oauthError
        ? ` (${oauthError}${errorDescription ? `: ${errorDescription}` : ''})`
        : '';
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: 'youtube',
        message: `Phiên xác thực OAuth 2.0 không hợp lệ hoặc đã hết hạn (CSRF state mismatch)${errDetail}. Vui lòng thử lại từ SYNAPES Studio.`,
      });
    }

    const resolvedGoogleClientId =
      pending.clientId === '__ENV__' ? String(process.env.GOOGLE_CLIENT_ID || '').trim() : String(pending.clientId || '').trim();
    const resolvedGoogleClientSecret =
      pending.clientSecret === '__ENV__' ? String(process.env.GOOGLE_CLIENT_SECRET || '').trim() : String(pending.clientSecret || '').trim();

    if (oauthError) {
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: pending.platform,
        pending,
        message: `Google OAuth từ chối cấp quyền (${oauthError}${errorDescription ? `: ${errorDescription}` : ''}).`,
      });
    }

    if (!code) {
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: pending.platform,
        pending,
        message: 'Thiếu Authorization Code trả về từ Google OAuth 2.0.',
      });
    }

    try {
      const tokenParams = new URLSearchParams({
        code,
        client_id: resolvedGoogleClientId,
        redirect_uri: pending.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: pending.codeVerifier,
      });
      if (resolvedGoogleClientSecret) {
        tokenParams.set('client_secret', resolvedGoogleClientSecret);
      }

      const tokenRes = await safeOutboundFetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
        timeoutMs: 15000,
      });
      const tokenJson = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenJson?.access_token) {
        const reason = String(tokenJson?.error_description || tokenJson?.error || `HTTP ${tokenRes.status}`);
        return sendOAuthCallbackResult({
          statusCode: 400,
          success: false,
          platform: pending.platform,
          pending,
          message: `Không thể đổi Authorization Code lấy OAuth Token (${reason}). Kiểm tra Client ID / Client Secret và Authorized Redirect URI.`,
        });
      }

      const verified = await fetchGoogleTokenInfoAndProfile(tokenJson.access_token, pending.platform, safeOutboundFetch);
      if (!verified.valid) {
        return sendOAuthCallbackResult({
          statusCode: verified.statusCode || 403,
          success: false,
          platform: pending.platform,
          pending,
          message: verified.reason,
        });
      }

      const nowIso = new Date().toISOString();
      const accessToken = String(tokenJson.access_token);
      const refreshToken = String(tokenJson.refresh_token || '').trim();
      const masked = accessToken.length > 10 ? `${accessToken.slice(0, 6)}...${accessToken.slice(-4)}` : '****';
      const expiresSec = Math.max(60, Number(verified.expiresIn || tokenJson.expires_in || 3600));
      const expiresAt = new Date(Date.now() + expiresSec * 1000).toISOString();
      const pf = pending.platform;
      const profile = verified.profile || {};
      const resolvedEmail = verified.email || profile.email || '';
      const resolvedName =
        profile.channelName ||
        (pf === 'drive' && resolvedEmail ? `Google Drive (${resolvedEmail})` : '') ||
        resolvedEmail ||
        'Kênh Google đã xác thực';
      const resolvedHandle = profile.handleOrUrl || resolvedEmail || pf;

      const channelRecordPayload = {
        platform: pf,
        channelName: resolvedName,
        handleOrUrl: resolvedHandle,
        emailOrId: resolvedEmail,
        avatarUrl: profile.avatarUrl || '',
        channelId: profile.channelId || '',
        hasYouTubeChannel: Boolean(profile.hasYouTubeChannel),
        warning: profile.warning || '',
        grantedScopes: verified.grantedScopes || [],
        expiresAt,
        hasRefreshToken: Boolean(refreshToken),
        oauthClientId: resolvedGoogleClientId,
        ...(resolvedGoogleClientSecret && pending.clientSecret !== '__ENV__'
          ? { encryptedClientSecret: encryptSecretAes256Gcm(resolvedGoogleClientSecret) }
          : {}),
        maskedToken: masked,
        encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
        ...(refreshToken ? { encryptedRefreshToken: encryptSecretAes256Gcm(refreshToken) } : {}),
        verificationMode: 'google_oauth2_pkce_verified',
        tokenLength: accessToken.length,
        connectedAt: nowIso,
        status: 'connected',
        stats: {
          subscriberCount: Number(profile.subscriberCount || 0),
          hiddenSubscriberCount: Boolean(profile.hiddenSubscriberCount),
          videoCount: Number(profile.videoCount || 0),
          viewCount: Number(profile.viewCount || 0),
        },
      };
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (!registry[pending.userCode]) registry[pending.userCode] = {};
        registry[pending.userCode][pf] = channelRecordPayload;
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
      });

      if (pf === 'drive' && resolvedEmail) {
        await withFileLock(DRIVE_REGISTRY_FILE, () => {
          const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
          driveReg[pending.userCode] = {
            email: resolvedEmail,
            accountName: resolvedName,
            folderUrl: '',
            maskedToken: masked,
            encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
            ...(refreshToken ? { encryptedRefreshToken: encryptSecretAes256Gcm(refreshToken), hasRefreshToken: true } : {}),
            oauthClientId: resolvedGoogleClientId,
            ...(resolvedGoogleClientSecret && pending.clientSecret !== '__ENV__'
              ? { encryptedClientSecret: encryptSecretAes256Gcm(resolvedGoogleClientSecret) }
              : {}),
            verificationMode: 'google_oauth2_pkce_verified',
            connectedAt: nowIso,
            connected: true,
          };
          writeJsonRegistry(DRIVE_REGISTRY_FILE, driveReg);
        });
      }

      const publicChannel = serializePublicChannelRecord(channelRecordPayload);
      const okMsg = profile.hasYouTubeChannel
        ? `Đã đăng nhập Google (${resolvedEmail}) và đồng bộ kênh YouTube "${resolvedName}" (${resolvedHandle}).`
        : profile.warning || `Đã đăng nhập Google (${resolvedEmail}) qua OAuth 2.0 PKCE.`;

      return sendOAuthCallbackResult({
        statusCode: 200,
        success: true,
        platform: pf,
        pending,
        message: okMsg,
        payload: publicChannel,
      });
    } catch (err) {
      return sendOAuthCallbackResult({
        statusCode: 500,
        success: false,
        platform: pending.platform,
        pending,
        message: 'Lỗi xử lý callback Google OAuth 2.0: ' + String(err?.message || err),
      });
    }
  }

  if (cleanUrl === '/api/oauth/flow-status' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    pruneGoogleOAuthStates();
    const parsed = new URL(rawUrl, 'http://localhost');
    const flowId = String(parsed.searchParams.get('flowId') || '').trim();
    if (!flowId) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Thiếu flowId.' }));
      return true;
    }
    const entry = readOAuthFlowEntry(flowId);
    if (!entry) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, status: 'unknown', flowId }));
      return true;
    }
    if (String(entry.userCode || '').toUpperCase() !== auth.userCode) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền truy vấn phiên OAuth của tài khoản khác.' }));
      return true;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        success: true,
        flowId,
        status: entry.status,
        platform: entry.platform,
        message: entry.message || '',
        channel: entry.channel || null,
      })
    );
    return true;
  }

  if (cleanUrl === '/api/oauth/providers/config-status' && req.method === 'GET') {
    const reqOrigin = resolveRequestOrigin(req);
    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const googleClientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const googleRedirectUri = String(process.env.GOOGLE_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/google/callback`;

    const metaAppId = String(process.env.META_APP_ID || '').trim();
    const metaAppSecret = String(process.env.META_APP_SECRET || '').trim();
    const metaRedirectUri = String(process.env.META_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/facebook/callback`;

    const tiktokClientKey = String(process.env.TIKTOK_CLIENT_KEY || '').trim();
    const tiktokClientSecret = String(process.env.TIKTOK_CLIENT_SECRET || '').trim();
    const tiktokRedirectUri = String(process.env.TIKTOK_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/tiktok/callback`;
    const tiktokIsSandboxKey = /^sb/i.test(tiktokClientKey);
    const tiktokClientKeyWarning =
      tiktokClientKey &&
      (tiktokClientKey.length < 12 || tiktokClientKey.length > 22 || !/^[A-Za-z0-9_-]+$/.test(tiktokClientKey))
        ? `TIKTOK_CLIENT_KEY trên máy chủ dài ${tiktokClientKey.length} ký tự (chuẩn TikTok Production là 16 ký tự aw... hoặc Sandbox 18 ký tự sbaw...). TikTok sẽ báo lỗi error_type=client_key nếu sai khóa.`
        : '';

    const isHttpsOrigin = reqOrigin.startsWith('https://');
    const isValidCallbackUri = (u) => /^https?:\/\/[^?#\s]+[^/]$/.test(u);

    const metaAppReviewApproved =
      process.env.META_APP_REVIEW_APPROVED === '1' || process.env.META_APP_REVIEW_APPROVED === 'true';
    const metaConfigId = String(process.env.META_LOGIN_CONFIG_ID || '').trim();
    const metaBasicConfigId = String(
      process.env.META_LOGIN_CONFIG_ID_BASIC || process.env.META_LOGIN_CONFIG_ID_STANDARD || ''
    ).trim();
    const fbRecommendedMode =
      metaAppReviewApproved || Boolean(metaConfigId) ? 'pages' : 'standard';

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        success: true,
        origin: reqOrigin,
        google: {
          serverConfigured: Boolean(googleClientId && googleClientSecret),
          hasClientId: Boolean(googleClientId),
          redirectUri: googleRedirectUri,
          scopes: GOOGLE_OAUTH_SCOPES,
        },
        facebook: {
          serverConfigured: Boolean(metaAppId && metaAppSecret),
          hasAppId: Boolean(metaAppId),
          hasBusinessConfigId: Boolean(metaConfigId),
          hasBasicBusinessConfigId: Boolean(metaBasicConfigId),
          appReviewApproved: metaAppReviewApproved,
          recommendedDefaultScopeMode: fbRecommendedMode,
          redirectUri: metaRedirectUri,
          scopes: FACEBOOK_OAUTH_SCOPES,
          hasPagePublishScopes:
            Boolean(metaConfigId) ||
            (FACEBOOK_OAUTH_SCOPES.includes('pages_manage_posts') &&
              FACEBOOK_OAUTH_SCOPES.includes('pages_show_list')),
          standardScopes: FACEBOOK_STANDARD_SCOPES,
          recommendedPageScopes: FACEBOOK_PAGE_PUBLISH_SCOPES,
        },
        tiktok: {
          serverConfigured: Boolean(tiktokClientKey && tiktokClientSecret),
          hasClientKey: Boolean(tiktokClientKey),
          clientKeyLength: tiktokClientKey.length,
          isSandboxKey: tiktokIsSandboxKey,
          hasExplicitScopes: TIKTOK_HAS_EXPLICIT_SCOPES,
          clientKeyWarning: tiktokClientKeyWarning,
          sandboxRestrictionNote: tiktokIsSandboxKey
            ? 'Máy chủ đang dùng TikTok Sandbox Key (sbaw...): chỉ tài khoản đã thêm vào Target Users mới đăng nhập OAuth được (tài khoản khác bị TikTok báo non_sandbox_target). Mọi tài khoản có thể dùng cầu nối 1-Click TikTok Studio hoặc nâng cấp TIKTOK_CLIENT_KEY sang Production Key trên Render.'
            : '',
          redirectUri: tiktokRedirectUri,
          scopes: TIKTOK_OAUTH_SCOPES,
          hasVideoPublishScopes:
            TIKTOK_OAUTH_SCOPES.includes('video.upload') &&
            TIKTOK_OAUTH_SCOPES.includes('video.publish'),
          basicScopes: TIKTOK_BASIC_SCOPES,
          recommendedUploadScopes: TIKTOK_UPLOAD_SCOPES,
          recommendedPublishScopes: TIKTOK_FULL_PUBLISH_SCOPES,
        },
        diagnostics: {
          coopResilient: true,
          broadcastBridge: true,
          compactStateFormat: 'st1-binary-aes256gcm',
          isHttpsOrigin,
          redirectUrisValid: {
            google: isValidCallbackUri(googleRedirectUri),
            facebook: isValidCallbackUri(metaRedirectUri),
            tiktok: isValidCallbackUri(tiktokRedirectUri),
          },
        },
      })
    );
    return true;
  }

  if (cleanUrl === '/api/oauth/facebook/start' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;

      const reqOrigin = resolveRequestOrigin(req);
      const browserOrigin = resolveBrowserOrigin(req, reqOrigin);
      const redirectUri = String(process.env.META_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/facebook/callback`;
      const envAppId = String(process.env.META_APP_ID || '').trim();
      const envAppSecret = String(process.env.META_APP_SECRET || '').trim();
      const bodyAppId = String(body.appId || '').trim();
      const bodyAppSecret = String(body.appSecret || '').trim();
      const hasCustomFbCreds = Boolean(bodyAppId && bodyAppSecret);
      const effectiveAppId = hasCustomFbCreds ? bodyAppId : envAppId || bodyAppId;
      const effectiveAppSecret = hasCustomFbCreds ? bodyAppSecret : envAppSecret || bodyAppSecret;

      if (!effectiveAppId || !effectiveAppSecret) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'META_OAUTH_APP_REQUIRED',
            redirectUri,
            error:
              'Máy chủ chưa cấu hình META_APP_ID / META_APP_SECRET. Vui lòng nhập Meta App ID & App Secret bên trên hoặc chuyển sang Tab 2 để dán Page Access Token (EAA...) từ Graph API Explorer.',
          })
        );
        return true;
      }

      const scopeMode = String(body.scopeMode || '').trim().toLowerCase();
      const requestedScopes =
        scopeMode === 'standard'
          ? FACEBOOK_STANDARD_SCOPES
          : scopeMode === 'pages'
            ? FACEBOOK_PAGE_PUBLISH_SCOPES
            : FACEBOOK_OAUTH_SCOPES;

      pruneGoogleOAuthStates();
      const isUsingServerCreds = !hasCustomFbCreds && Boolean(envAppId && envAppSecret);
      const { stateToken: state, flowId } = sealOAuthState({
        userCode: auth.userCode,
        platform: 'facebook',
        appId: isUsingServerCreds ? '__ENV__' : effectiveAppId,
        appSecret: isUsingServerCreds ? '__ENV__' : effectiveAppSecret,
        redirectUri,
        origin: browserOrigin,
      });

      const explicitBodyConfigId = String(body.configId || '').trim();
      const metaPagesConfigId = String(process.env.META_LOGIN_CONFIG_ID || '').trim();
      const metaBasicConfigId = String(
        process.env.META_LOGIN_CONFIG_ID_BASIC || process.env.META_LOGIN_CONFIG_ID_STANDARD || ''
      ).trim();
      const metaConfigId =
        explicitBodyConfigId ||
        (scopeMode === 'standard' ? metaBasicConfigId : metaPagesConfigId);
      const useBusinessConfig =
        Boolean(explicitBodyConfigId) ||
        (scopeMode === 'standard' ? Boolean(metaBasicConfigId) : Boolean(metaPagesConfigId));
      const params = new URLSearchParams({
        client_id: effectiveAppId,
        redirect_uri: redirectUri,
        state,
        response_type: 'code',
      });
      if (useBusinessConfig) {
        params.set('config_id', metaConfigId);
        params.set('override_default_response_type', 'true');
      } else {
        params.set('scope', requestedScopes.join(','));
        params.set('return_scopes', 'true');
      }
      if (body.rerequest === true) {
        params.set('auth_type', 'rerequest');
      }
      const authUrl = `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          authUrl,
          state,
          flowId,
          redirectUri,
          usingServerCredentials: isUsingServerCreds,
          usingBusinessConfig: useBusinessConfig,
          scopes: requestedScopes,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không thể khởi tạo Facebook OAuth 2.0: ' + String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/oauth/facebook/callback' && req.method === 'GET') {
    const parsed = new URL(rawUrl, 'http://localhost');
    const state = String(parsed.searchParams.get('state') || '').trim();
    const code = String(parsed.searchParams.get('code') || '').trim();
    const oauthError = String(parsed.searchParams.get('error') || '').trim();
    const errorReason = String(parsed.searchParams.get('error_reason') || '').trim();
    const errorDescription = String(
      parsed.searchParams.get('error_description') ||
        parsed.searchParams.get('error_message') ||
        errorReason ||
        ''
    ).trim();

    const pending = unsealOAuthState(state, 'facebook');
    if (!pending) {
      const errDetail = oauthError
        ? ` (${oauthError}${errorDescription ? `: ${errorDescription}` : ''})`
        : '';
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: 'facebook',
        message: `Phiên xác thực Facebook OAuth 2.0 không hợp lệ hoặc đã hết hạn (CSRF state mismatch)${errDetail}. Vui lòng thử lại từ SYNAPES Studio.`,
      });
    }

    const resolvedFbAppId =
      pending.appId === '__ENV__' ? String(process.env.META_APP_ID || '').trim() : String(pending.appId || '').trim();
    const resolvedFbAppSecret =
      pending.appSecret === '__ENV__' ? String(process.env.META_APP_SECRET || '').trim() : String(pending.appSecret || '').trim();

    if (oauthError || !code) {
      const combinedFbErr = `${oauthError} ${errorDescription}`.toLowerCase();
      const isFbScopeOrRoleBlocked =
        combinedFbErr.includes('invalid_scope') ||
        combinedFbErr.includes('feature unavailable') ||
        combinedFbErr.includes('app not active') ||
        combinedFbErr.includes('insufficient_permission') ||
        combinedFbErr.includes('not_authorized') ||
        combinedFbErr.includes('config_id');
      const fbFriendlyMsg = oauthError
        ? isFbScopeOrRoleBlocked
          ? `Facebook chặn phiên đăng nhập (${oauthError}${errorDescription ? `: ${errorDescription}` : ''}). Nguyên nhân: Meta App chưa bật Live Mode hoặc đang yêu cầu quyền Fanpage nâng cao chưa qua App Review (chỉ Admin/Tester mới vào được). Hãy bấm "Đăng nhập cơ bản (public_profile)" hoặc dùng Tab 2 (Smart BYO Page Token).`
          : `Facebook từ chối cấp quyền (${oauthError}${errorDescription ? `: ${errorDescription}` : ''}). Nếu bạn không phải quản trị viên Meta App, hãy chọn "Đăng nhập cơ bản (public_profile)" hoặc chuyển sang Tab 2 (Smart BYO Page Token).`
        : 'Thiếu Authorization Code trả về từ Facebook OAuth 2.0.';
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: 'facebook',
        pending,
        message: fbFriendlyMsg,
      });
    }

    if (!resolvedFbAppId || !resolvedFbAppSecret) {
      return sendOAuthCallbackResult({
        statusCode: 500,
        success: false,
        platform: 'facebook',
        pending,
        message: 'Máy chủ thiếu META_APP_ID hoặc META_APP_SECRET để đổi Authorization Code.',
      });
    }

    try {
      const qs = new URLSearchParams({
        client_id: resolvedFbAppId,
        redirect_uri: pending.redirectUri,
        client_secret: resolvedFbAppSecret,
        code,
      });
      const tokenRes = await safeOutboundFetch(`https://graph.facebook.com/v21.0/oauth/access_token?${qs.toString()}`, {
        method: 'GET',
        timeoutMs: 15000,
      });
      const tokenJson = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenJson?.access_token) {
        const reason = extractMetaErrorMessage(tokenJson, tokenRes.status);
        return sendOAuthCallbackResult({
          statusCode: 400,
          success: false,
          platform: 'facebook',
          pending,
          message: `Không thể đổi Facebook Authorization Code lấy Access Token (${reason}). Kiểm tra Meta App ID/Secret và Valid OAuth Redirect URI.`,
        });
      }

      let userAccessToken = String(tokenJson.access_token);
      let expiresIn = Number(tokenJson.expires_in || 3600);
      const longLived = await exchangeFacebookLongLivedToken({
        accessToken: userAccessToken,
        appId: resolvedFbAppId,
        appSecret: resolvedFbAppSecret,
        fetchFn: safeOutboundFetch,
      });
      if (longLived.ok && longLived.access_token) {
        userAccessToken = longLived.access_token;
        expiresIn = longLived.expires_in;
      }

      const appSecretProof = buildMetaAppSecretProof(userAccessToken, resolvedFbAppSecret);
      const appendMetaProof = (qsObj) => {
        if (appSecretProof) qsObj.set('appsecret_proof', appSecretProof);
        return qsObj;
      };

      let actualGrantedScopes = [];
      try {
        const permQs = appendMetaProof(new URLSearchParams({ access_token: userAccessToken }));
        const permRes = await safeOutboundFetch(
          `https://graph.facebook.com/v21.0/me/permissions?${permQs.toString()}`,
          { method: 'GET', timeoutMs: 8000 }
        );
        const permJson = await permRes.json().catch(() => ({}));
        if (permRes.ok && Array.isArray(permJson?.data)) {
          actualGrantedScopes = permJson.data
            .filter((p) => p && p.status === 'granted' && p.permission)
            .map((p) => String(p.permission));
        }
      } catch {
        // non-fatal permissions inspection
      }

      let finalAccessToken = userAccessToken;
      let fbMetaUserId = '';
      try {
        const meIdQs = appendMetaProof(new URLSearchParams({ fields: 'id', access_token: userAccessToken }));
        const meIdRes = await safeOutboundFetch(
          `https://graph.facebook.com/v21.0/me?${meIdQs.toString()}`,
          { method: 'GET', timeoutMs: 8000 }
        );
        const meIdJson = await meIdRes.json().catch(() => ({}));
        if (meIdRes.ok && meIdJson?.id) {
          fbMetaUserId = String(meIdJson.id);
        }
      } catch {
        // fallback below if /me fails
      }
      let pageId = '';
      let pageName = '';
      let avatarUrl = '';
      let fanCount = 0;
      let warning = '';
      let isPageToken = false;
      let pagesLookupError = '';
      let managedPages = [];
      const encryptedManagedPageTokens = {};

      try {
        const fetchManagedPages = async (fieldsExpr) => {
          const pagesQs = appendMetaProof(
            new URLSearchParams({
              fields: fieldsExpr,
              access_token: userAccessToken,
            })
          );
          const resp = await safeOutboundFetch(
            `https://graph.facebook.com/v21.0/me/accounts?${pagesQs.toString()}`,
            { method: 'GET', timeoutMs: 12000 }
          );
          const json = await resp.json().catch(() => ({}));
          return { resp, json };
        };

        let { resp: pagesRes, json: pagesJson } = await fetchManagedPages(
          'id,name,access_token,fan_count,picture.type(large)'
        );
        // Retry with minimal fields if fan_count fails (e.g. pages_read_engagement not granted)
        if (!pagesRes.ok && pagesJson?.error) {
          const fallback = await fetchManagedPages('id,name,access_token,picture.type(large)');
          if (fallback.resp.ok) {
            pagesRes = fallback.resp;
            pagesJson = fallback.json;
          } else {
            pagesLookupError = extractMetaErrorMessage(fallback.json || pagesJson, fallback.resp.status || pagesRes.status);
          }
        }
        const pagesList = Array.isArray(pagesJson?.data) ? pagesJson.data : [];
        const validPages = pagesList.filter((p) => p?.id && p?.access_token);
        if (validPages.length > 0) {
          managedPages = validPages.slice(0, 25).map((p) => {
            const pId = String(p.id);
            encryptedManagedPageTokens[pId] = encryptSecretAes256Gcm(String(p.access_token));
            return {
              id: pId,
              name: String(p.name || `Facebook Page ${pId}`),
              avatarUrl: String(p?.picture?.data?.url || ''),
              fanCount: Number(p.fan_count || 0),
            };
          });
          const firstPage = validPages[0];
          pageId = String(firstPage.id);
          pageName = String(firstPage.name || `Facebook Page ${pageId}`);
          finalAccessToken = String(firstPage.access_token);
          fanCount = Number(firstPage.fan_count || 0);
          avatarUrl = String(firstPage?.picture?.data?.url || '');
          isPageToken = true;
        }
      } catch {
        // fallback to /me below
      }

      if (!pageId) {
        const fetchMeProfile = async (fieldsExpr) => {
          const meQs = appendMetaProof(
            new URLSearchParams({
              ...(fieldsExpr ? { fields: fieldsExpr } : {}),
              access_token: userAccessToken,
            })
          );
          const resp = await safeOutboundFetch(
            `https://graph.facebook.com/v21.0/me?${meQs.toString()}`,
            { method: 'GET', timeoutMs: 12000 }
          );
          const json = await resp.json().catch(() => ({}));
          return { resp, json };
        };

        let { resp: meRes, json: meJson } = await fetchMeProfile('id,name,category,fan_count,picture.type(large)');
        if (!meRes.ok || !meJson?.id) {
          const fbMin = await fetchMeProfile('id,name');
          if (fbMin.resp.ok && fbMin.json?.id) {
            meRes = fbMin.resp;
            meJson = fbMin.json;
          } else {
            const fbBare = await fetchMeProfile('');
            if (fbBare.resp.ok && fbBare.json?.id) {
              meRes = fbBare.resp;
              meJson = fbBare.json;
            } else {
              meRes = fbMin.resp;
              meJson = fbMin.json;
            }
          }
        }
        if (!meRes.ok || !meJson?.id) {
          const meErr = extractMetaErrorMessage(meJson, meRes.status);
          return sendOAuthCallbackResult({
            statusCode: 400,
            success: false,
            platform: 'facebook',
            pending,
            message: `Không thể truy vấn hồ sơ Facebook sau khi cấp token (${meErr}).`,
          });
        }
        pageId = String(meJson.id);
        pageName = String(meJson.name || 'Facebook Account');
        avatarUrl = String(meJson?.picture?.data?.url || '');
        if (meJson.category || typeof meJson.fan_count === 'number') {
          isPageToken = true;
          fanCount = Number(meJson.fan_count || 0);
          encryptedManagedPageTokens[pageId] = encryptSecretAes256Gcm(userAccessToken);
          managedPages = [{ id: pageId, name: pageName, avatarUrl, fanCount }];
        } else {
          warning = pagesLookupError
            ? `Đã xác thực tài khoản Facebook nhưng chưa đọc được danh sách Fanpage (${pagesLookupError}). Bạn vẫn có thể dán Page Access Token trực tiếp tại Tab 2.`
            : 'Đã xác thực tài khoản Facebook (chế độ Đăng nhập tiêu chuẩn). Để đăng video trực tiếp lên Fanpage, hãy bật quyền pages_show_list/pages_manage_posts hoặc dán Page Access Token tại Tab 2.';
        }
      }

      const nowIso = new Date().toISOString();
      const masked = finalAccessToken.length > 10 ? `${finalAccessToken.slice(0, 6)}...${finalAccessToken.slice(-4)}` : '****';
      const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : '';
      const channelRecordPayload = {
        platform: 'facebook',
        channelName: pageName,
        handleOrUrl: pageId ? `https://www.facebook.com/${pageId}` : 'https://www.facebook.com',
        emailOrId: pageId,
        avatarUrl,
        channelId: pageId,
        ...(fbMetaUserId || pageId ? { metaUserId: fbMetaUserId || pageId } : {}),
        isPageToken,
        ...(managedPages.length > 0 ? { managedPages, encryptedManagedPageTokens } : {}),
        warning,
        grantedScopes:
          actualGrantedScopes.length > 0
            ? actualGrantedScopes
            : isPageToken
              ? FACEBOOK_PAGE_PUBLISH_SCOPES
              : FACEBOOK_STANDARD_SCOPES,
        expiresAt,
        hasRefreshToken: Boolean(longLived.ok),
        maskedToken: masked,
        encryptedOAuthToken: encryptSecretAes256Gcm(finalAccessToken),
        verificationMode: 'meta_graph_verified',
        tokenLength: finalAccessToken.length,
        connectedAt: nowIso,
        status: 'connected',
        stats: {
          subscriberCount: fanCount,
          videoCount: 0,
        },
      };

      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (!registry[pending.userCode]) registry[pending.userCode] = {};
        registry[pending.userCode].facebook = channelRecordPayload;
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
      });

      const okMsg = warning
        ? `Đã xác thực Facebook (${pageName}). Lưu ý: ${warning}`
        : `Đã đăng nhập Facebook và đồng bộ Fanpage "${pageName}" (Long-Lived Page Token).`;
      return sendOAuthCallbackResult({
        statusCode: 200,
        success: true,
        platform: 'facebook',
        pending,
        message: okMsg,
        payload: serializePublicChannelRecord(channelRecordPayload),
      });
    } catch (err) {
      return sendOAuthCallbackResult({
        statusCode: 500,
        success: false,
        platform: 'facebook',
        pending,
        message: 'Lỗi xử lý callback Facebook OAuth 2.0: ' + String(err?.message || err),
      });
    }
  }

  // Meta Data Deletion Request Callback (POST /data-deletion or /api/oauth/facebook/data-deletion with signed_request)
  if ((cleanUrl === '/data-deletion' || cleanUrl === '/api/oauth/facebook/data-deletion') && req.method === 'POST') {
    try {
      const metaAppSecret = String(process.env.META_APP_SECRET || '').trim();
      if (!metaAppSecret) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'META_APP_SECRET chưa được cấu hình trên máy chủ.' }));
        return true;
      }
      const rawBody = await readRawTextBody(req, 64 * 1024);
      const params = new URLSearchParams(rawBody);
      let signedRequest = String(params.get('signed_request') || '').trim();
      if (!signedRequest && rawBody.trim().startsWith('{')) {
        try {
          signedRequest = String(JSON.parse(rawBody)?.signed_request || '').trim();
        } catch {
          signedRequest = '';
        }
      }
      const dotIdx = signedRequest.indexOf('.');
      if (dotIdx <= 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu hoặc sai định dạng signed_request.' }));
        return true;
      }
      const encodedSig = signedRequest.slice(0, dotIdx);
      const encodedPayload = signedRequest.slice(dotIdx + 1);
      const sigBuf = Buffer.from(encodedSig.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
      const expectedSigBuf = crypto.createHmac('sha256', metaAppSecret).update(encodedPayload).digest();
      if (sigBuf.length !== expectedSigBuf.length || !crypto.timingSafeEqual(sigBuf, expectedSigBuf)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Chữ ký signed_request của Meta không hợp lệ.' }));
        return true;
      }

      const decodedPayload = JSON.parse(
        Buffer.from(encodedPayload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      );
      const metaUserId = String(decodedPayload?.user_id || '').trim();
      if (metaUserId) {
        await withFileLock(CHANNELS_REGISTRY_FILE, () => {
          const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
          let mutated = false;
          for (const [uCode, uMap] of Object.entries(registry)) {
            const fb = uMap?.facebook;
            if (
              fb &&
              (String(fb.metaUserId || '') === metaUserId ||
                String(fb.channelId || '') === metaUserId ||
                String(fb.emailOrId || '') === metaUserId)
            ) {
              delete registry[uCode].facebook;
              mutated = true;
            }
          }
          if (mutated) {
            writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
          }
        });
      }

      const confirmationCode = `del_${crypto.createHash('sha256').update(`${metaUserId}:${Date.now()}`).digest('hex').slice(0, 16)}`;
      const reqOrigin = resolveRequestOrigin(req);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          url: `${reqOrigin}/data-deletion?code=${encodeURIComponent(confirmationCode)}`,
          confirmation_code: confirmationCode,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/oauth/tiktok/start' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;

      const reqOrigin = resolveRequestOrigin(req);
      const browserOrigin = resolveBrowserOrigin(req, reqOrigin);
      const redirectUri = String(process.env.TIKTOK_REDIRECT_URI || '').trim() || `${reqOrigin}/api/oauth/tiktok/callback`;
      const envClientKey = String(process.env.TIKTOK_CLIENT_KEY || '').trim();
      const envClientSecret = String(process.env.TIKTOK_CLIENT_SECRET || '').trim();
      const bodyClientKey = String(body.clientKey || '').trim();
      const bodyClientSecret = String(body.clientSecret || '').trim();
      const hasCustomTtCreds = Boolean(bodyClientKey && bodyClientSecret);
      const effectiveClientKey = hasCustomTtCreds ? bodyClientKey : envClientKey || bodyClientKey;
      const effectiveClientSecret = hasCustomTtCreds ? bodyClientSecret : envClientSecret || bodyClientSecret;

      if (!effectiveClientKey || !effectiveClientSecret) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'TIKTOK_OAUTH_APP_REQUIRED',
            redirectUri,
            error:
              'Máy chủ chưa cấu hình TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET. Vui lòng nhập TikTok Client Key & Client Secret bên trên hoặc chuyển sang Tab 2 để dán Access Token (act...).',
          })
        );
        return true;
      }

      const scopeMode = String(body.scopeMode || '').trim().toLowerCase();
      const requestedScopes =
        scopeMode === 'basic'
          ? TIKTOK_BASIC_SCOPES
          : scopeMode === 'upload'
            ? TIKTOK_UPLOAD_SCOPES
            : scopeMode === 'full'
              ? TIKTOK_FULL_PUBLISH_SCOPES
              : TIKTOK_OAUTH_SCOPES;

      const rawTtUsername = String(body.tiktokUsername || '').trim().replace(/^@+/, '');
      const normalizedTtUsername = /^[A-Za-z0-9._]{2,32}$/.test(rawTtUsername) ? `@${rawTtUsername}` : '';

      pruneGoogleOAuthStates();
      const isUsingServerCreds = !hasCustomTtCreds && Boolean(envClientKey && envClientSecret);
      const { stateToken: state, flowId } = sealOAuthState({
        userCode: auth.userCode,
        platform: 'tiktok',
        clientKey: isUsingServerCreds ? '__ENV__' : effectiveClientKey,
        clientSecret: isUsingServerCreds ? '__ENV__' : effectiveClientSecret,
        redirectUri,
        origin: browserOrigin,
        ...(normalizedTtUsername ? { tiktokUsername: normalizedTtUsername } : {}),
      });

      const params = new URLSearchParams({
        client_key: effectiveClientKey,
        scope: requestedScopes.join(','),
        response_type: 'code',
        redirect_uri: redirectUri,
        state,
      });
      const isSandboxClientKey = /^sb/i.test(effectiveClientKey);
      const authUrl = `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          authUrl,
          state,
          flowId,
          redirectUri,
          usingServerCredentials: isUsingServerCreds,
          isSandboxKey: isSandboxClientKey,
          scopes: requestedScopes,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không thể khởi tạo TikTok OAuth 2.0: ' + String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/oauth/tiktok/callback' && req.method === 'GET') {
    const parsed = new URL(rawUrl, 'http://localhost');
    const state = String(parsed.searchParams.get('state') || '').trim();
    const code = String(parsed.searchParams.get('code') || '').trim();
    const oauthError = String(
      parsed.searchParams.get('error') ||
        parsed.searchParams.get('error_type') ||
        parsed.searchParams.get('err_code') ||
        ''
    ).trim();
    const errorDescription = String(
      parsed.searchParams.get('error_description') ||
        parsed.searchParams.get('err_msg') ||
        ''
    ).trim();

    const pending = unsealOAuthState(state, 'tiktok');
    if (!pending) {
      const errDetail = oauthError
        ? ` (${oauthError}${errorDescription ? `: ${errorDescription}` : ''})`
        : '';
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: 'tiktok',
        message: `Phiên xác thực TikTok OAuth 2.0 không hợp lệ hoặc đã hết hạn (CSRF state mismatch)${errDetail}. Vui lòng thử lại từ SYNAPES Studio.`,
      });
    }

    const resolvedTtClientKey =
      pending.clientKey === '__ENV__' ? String(process.env.TIKTOK_CLIENT_KEY || '').trim() : String(pending.clientKey || '').trim();
    const resolvedTtClientSecret =
      pending.clientSecret === '__ENV__' ? String(process.env.TIKTOK_CLIENT_SECRET || '').trim() : String(pending.clientSecret || '').trim();

    if (oauthError || !code) {
      const combinedTtErr = `${oauthError} ${errorDescription}`.toLowerCase();
      const isNonSandboxTarget = combinedTtErr.includes('non_sandbox_target');
      const targetUserNote = pending.tiktokUsername ? ` (${pending.tiktokUsername})` : '';
      const ttFriendlyMsg = isNonSandboxTarget
        ? `TikTok báo lỗi non_sandbox_target: Tài khoản TikTok${targetUserNote} chưa nằm trong danh sách Target Users của TikTok Sandbox (tối đa 10 tài khoản test). Vui lòng gửi @username công khai cho Admin thêm vào Target Users trên TikTok Developer Portal rồi bấm đăng nhập lại, hoặc dùng nút Mở TikTok Studio 1-Click.`
        : oauthError
          ? `TikTok từ chối cấp quyền (${oauthError}${errorDescription ? `: ${errorDescription}` : ''}).`
          : 'Thiếu Authorization Code trả về từ TikTok OAuth 2.0.';
      return sendOAuthCallbackResult({
        statusCode: 400,
        success: false,
        platform: 'tiktok',
        pending,
        message: ttFriendlyMsg,
      });
    }

    if (!resolvedTtClientKey || !resolvedTtClientSecret) {
      return sendOAuthCallbackResult({
        statusCode: 500,
        success: false,
        platform: 'tiktok',
        pending,
        message: 'Máy chủ thiếu TIKTOK_CLIENT_KEY hoặc TIKTOK_CLIENT_SECRET để đổi Authorization Code.',
      });
    }

    try {
      const tokenParams = new URLSearchParams({
        client_key: resolvedTtClientKey,
        client_secret: resolvedTtClientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: pending.redirectUri,
      });
      const tokenRes = await safeOutboundFetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cache-Control': 'no-cache',
          Accept: 'application/json',
        },
        body: tokenParams.toString(),
        timeoutMs: 15000,
      });
      const rawTokenText = await tokenRes.text().catch(() => '');
      let rawTokenJson = {};
      try {
        rawTokenJson = rawTokenText ? JSON.parse(rawTokenText) : {};
      } catch {
        rawTokenJson = { message: rawTokenText.slice(0, 180) || `HTTP ${tokenRes.status}` };
      }
      const tokenJson = extractTikTokTokenPayload(rawTokenJson);
      const tokenErrCode = String(tokenJson?.error?.code || (typeof tokenJson?.error === 'string' ? tokenJson.error : '') || '').trim();
      if (!tokenRes.ok || (tokenErrCode && tokenErrCode !== 'ok') || !tokenJson?.access_token) {
        const reason = extractTikTokErrorMessage(rawTokenJson, tokenRes.status);
        return sendOAuthCallbackResult({
          statusCode: 400,
          success: false,
          platform: 'tiktok',
          pending,
          message: `Không thể đổi TikTok Authorization Code lấy Access Token (${reason}). Kiểm tra Client Key/Secret và Redirect URI.`,
        });
      }

      const accessToken = String(tokenJson.access_token);
      const refreshToken = String(tokenJson.refresh_token || '').trim();
      const expiresSec = Math.max(60, Number(tokenJson.expires_in || 86400));
      const grantedScopes = String(tokenJson.scope || '')
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      let openId = String(tokenJson.open_id || '').trim();
      let displayName = '';
      let avatarUrl = '';
      let profileWarning = '';
      try {
        const uiRes = await safeOutboundFetch(
          'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
            timeoutMs: 10000,
          }
        );
        const uiJson = await uiRes.json().catch(() => ({}));
        const uiErrCode = String(uiJson?.error?.code || '').trim();
        if (uiRes.ok && (!uiErrCode || uiErrCode === 'ok')) {
          const ttUser = uiJson?.data?.user || {};
          if (ttUser.open_id) openId = String(ttUser.open_id);
          if (ttUser.display_name) displayName = String(ttUser.display_name);
          if (ttUser.avatar_url) avatarUrl = String(ttUser.avatar_url);
        } else {
          profileWarning = extractTikTokErrorMessage(uiJson, uiRes.status);
        }
      } catch {
        profileWarning = 'Không truy vấn được /v2/user/info/ (timeout/network).';
      }

      const nowIso = new Date().toISOString();
      const masked = accessToken.length > 10 ? `${accessToken.slice(0, 6)}...${accessToken.slice(-4)}` : '****';
      const resolvedName = displayName || pending.tiktokUsername || `TikTok Creator (${openId.slice(0, 8) || 'Verified'})`;
      const resolvedHandle =
        pending.tiktokUsername ||
        (displayName
          ? `@${displayName.replace(/\s+/g, '').toLowerCase()}`
          : openId || '@tiktok_creator');

      const effectiveScopes = grantedScopes.length > 0 ? grantedScopes : TIKTOK_OAUTH_SCOPES;
      const canPublishVideo =
        effectiveScopes.includes('video.upload') || effectiveScopes.includes('video.publish');

      const channelRecordPayload = {
        platform: 'tiktok',
        channelName: resolvedName,
        handleOrUrl: resolvedHandle,
        emailOrId: openId,
        avatarUrl,
        channelId: openId,
        warning:
          profileWarning ||
          (!canPublishVideo
            ? 'Đã xác thực TikTok ở chế độ Đăng nhập cơ bản (user.info.basic). Để tự động đăng video, hãy bật Content Posting API (video.upload, video.publish).'
            : ''),
        grantedScopes: effectiveScopes,
        expiresAt: new Date(Date.now() + expiresSec * 1000).toISOString(),
        hasRefreshToken: Boolean(refreshToken),
        oauthClientKey: resolvedTtClientKey,
        ...(resolvedTtClientSecret && pending.clientSecret !== '__ENV__'
          ? { encryptedClientSecret: encryptSecretAes256Gcm(resolvedTtClientSecret) }
          : {}),
        maskedToken: masked,
        encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
        ...(refreshToken ? { encryptedRefreshToken: encryptSecretAes256Gcm(refreshToken) } : {}),
        verificationMode: 'tiktok_openapi_verified',
        tokenLength: accessToken.length,
        connectedAt: nowIso,
        status: 'connected',
      };

      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (!registry[pending.userCode]) registry[pending.userCode] = {};
        registry[pending.userCode].tiktok = channelRecordPayload;
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
      });

      return sendOAuthCallbackResult({
        statusCode: 200,
        success: true,
        platform: 'tiktok',
        pending,
        message: `Đã đăng nhập TikTok và đồng bộ tài khoản "${resolvedName}"${refreshToken ? ' (Auto-Refresh Token đã kích hoạt)' : ''}.${channelRecordPayload.warning ? ` Lưu ý: ${channelRecordPayload.warning}` : ''}`,
        payload: serializePublicChannelRecord(channelRecordPayload),
      });
    } catch (err) {
      return sendOAuthCallbackResult({
        statusCode: 500,
        success: false,
        platform: 'tiktok',
        pending,
        message: 'Lỗi xử lý callback TikTok OAuth 2.0: ' + String(err?.message || err),
      });
    }
  }

  if (cleanUrl === '/api/channels/status' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
    const userChannelsRaw = registry[auth.userCode] || {};
    const sanitized = {};
    for (const [pf, rec] of Object.entries(userChannelsRaw)) {
      if (rec && typeof rec === 'object') {
        sanitized[pf] = serializePublicChannelRecord(rec);
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, userCode: auth.userCode, channels: sanitized }));
    return true;
  }

  if (cleanUrl === '/api/channels/connect' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;

      const platform = String(body.platform || '').trim().toLowerCase();
      const channelNameInput = String(body.channelName || '').trim();
      const handleOrUrlInput = String(body.handleOrUrl || '').trim();
      const emailOrIdInput = String(body.emailOrId || '').trim();

      if (!['youtube', 'tiktok', 'facebook', 'drive'].includes(platform)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Nền tảng không hợp lệ.' }));
        return true;
      }

      const tokenCheck = await validateOAuthCredentialToken(body.oauthToken, platform);
      if (!tokenCheck.valid) {
        res.writeHead(tokenCheck.statusCode || 401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'INVALID_OAUTH_TOKEN', error: tokenCheck.reason }));
        return true;
      }

      const profile = tokenCheck.profile || {};
      const emailOrId = tokenCheck.email || emailOrIdInput || profile.channelId || '';
      const channelName =
        profile.channelName ||
        channelNameInput ||
        (platform === 'drive' && emailOrId ? `Google Drive (${emailOrId})` : '') ||
        ((platform === 'youtube' || platform === 'drive') ? emailOrId : '');
      const handleOrUrl =
        profile.handleOrUrl ||
        handleOrUrlInput ||
        (platform === 'facebook' && profile.channelId ? `https://www.facebook.com/${profile.channelId}` : '') ||
        (platform === 'tiktok' && profile.channelName ? `@${profile.channelName.replace(/\s+/g, '').toLowerCase()}` : '') ||
        (platform === 'tiktok' && profile.channelId ? profile.channelId : '') ||
        ((platform === 'youtube' || platform === 'drive') ? emailOrId : '');

      if (channelName.length < 2) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Vui lòng nhập Tên Kênh / Fanpage hợp lệ.' }));
        return true;
      }
      if (handleOrUrl.length < 2) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Vui lòng nhập @Handle hoặc URL kênh thực tế.' }));
        return true;
      }

      const nowIso = new Date().toISOString();
      let finalToken = tokenCheck.token;
      let finalMaskedToken = tokenCheck.masked;
      let finalExpiresIn = Number(tokenCheck.expiresIn || 0);
      let longLivedExchanged = false;
      let fbManagedPages = [];
      const fbEncryptedManagedPageTokens = {};
      let fbIsPageToken = false;
      let fbConfirmedBasicUserToken = false;
      let fbResolvedChannelId = profile.channelId || '';
      let fbResolvedChannelName = channelName;
      let fbResolvedHandleOrUrl = handleOrUrl;
      let fbResolvedAvatarUrl = profile.avatarUrl || '';
      let fbResolvedFanCount = Number(profile.subscriberCount || 0);
      let fbWarning = profile.warning || '';

      if (platform === 'facebook') {
        const effFbAppId = String(body.appId || process.env.META_APP_ID || '').trim();
        const effFbAppSecret = String(body.appSecret || process.env.META_APP_SECRET || '').trim();
        if (effFbAppId && effFbAppSecret) {
          const exchanged = await exchangeFacebookLongLivedToken({
            accessToken: finalToken,
            appId: effFbAppId,
            appSecret: effFbAppSecret,
            fetchFn: safeOutboundFetch,
          });
          if (exchanged.ok && exchanged.access_token) {
            finalToken = exchanged.access_token;
            finalMaskedToken = finalToken.length > 10 ? `${finalToken.slice(0, 6)}...${finalToken.slice(-4)}` : '****';
            finalExpiresIn = exchanged.expires_in;
            longLivedExchanged = true;
          }
        }

        // Smart BYO Token: tự động truy vấn /v21.0/me/accounts để nâng cấp User Token -> Page Access Token & đồng bộ danh sách Fanpage
        try {
          const manualAppSecretProof = buildMetaAppSecretProof(finalToken, effFbAppSecret);
          const fetchPagesManual = async (fieldsExpr) => {
            const qs = new URLSearchParams({
              fields: fieldsExpr,
              access_token: finalToken,
              ...(manualAppSecretProof ? { appsecret_proof: manualAppSecretProof } : {}),
            });
            const resp = await safeOutboundFetch(
              `https://graph.facebook.com/v21.0/me/accounts?${qs.toString()}`,
              { method: 'GET', timeoutMs: 10000 }
            );
            const json = await resp.json().catch(() => ({}));
            return { resp, json };
          };
          let { resp: pRes, json: pJson } = await fetchPagesManual('id,name,access_token,fan_count,picture.type(large)');
          if (!pRes.ok && pJson?.error) {
            const fallback = await fetchPagesManual('id,name,access_token,picture.type(large)');
            if (fallback.resp.ok) {
              pRes = fallback.resp;
              pJson = fallback.json;
            }
          }
          const pagesList = pRes.ok && Array.isArray(pJson?.data) ? pJson.data : [];
          const validPages = pagesList.filter((p) => p?.id && p?.access_token);
          if (validPages.length > 0) {
            fbManagedPages = validPages.slice(0, 25).map((p) => {
              const pId = String(p.id);
              fbEncryptedManagedPageTokens[pId] = encryptSecretAes256Gcm(String(p.access_token));
              return {
                id: pId,
                name: String(p.name || `Facebook Page ${pId}`),
                fanCount: Number(p.fan_count || 0),
                avatarUrl: String(p?.picture?.data?.url || ''),
              };
            });
            const firstPage = validPages[0];
            finalToken = String(firstPage.access_token);
            finalMaskedToken = finalToken.length > 10 ? `${finalToken.slice(0, 6)}...${finalToken.slice(-4)}` : '****';
            fbResolvedChannelId = String(firstPage.id);
            fbResolvedChannelName = String(firstPage.name || fbResolvedChannelName);
            fbResolvedHandleOrUrl = `https://www.facebook.com/${fbResolvedChannelId}`;
            fbResolvedAvatarUrl = String(firstPage?.picture?.data?.url || fbResolvedAvatarUrl);
            fbResolvedFanCount = Number(firstPage.fan_count || 0);
            fbIsPageToken = true;
          } else {
            // Kiểm tra xem Token người dùng dán có phải đã là Page Access Token trực tiếp hay không
            const meQs = new URLSearchParams({
              fields: 'id,name,category,fan_count,picture.type(large)',
              access_token: finalToken,
              ...(manualAppSecretProof ? { appsecret_proof: manualAppSecretProof } : {}),
            });
            const mePageRes = await safeOutboundFetch(
              `https://graph.facebook.com/v21.0/me?${meQs.toString()}`,
              { method: 'GET', timeoutMs: 8000 }
            );
            const mePageJson = await mePageRes.json().catch(() => ({}));
            if (mePageRes.ok && mePageJson?.id && (mePageJson.category || typeof mePageJson.fan_count === 'number')) {
              fbIsPageToken = true;
              fbResolvedChannelId = String(mePageJson.id);
              fbResolvedChannelName = String(mePageJson.name || fbResolvedChannelName);
              fbResolvedHandleOrUrl = `https://www.facebook.com/${fbResolvedChannelId}`;
              fbResolvedAvatarUrl = String(mePageJson?.picture?.data?.url || fbResolvedAvatarUrl);
              fbResolvedFanCount = Number(mePageJson.fan_count || 0);
              fbEncryptedManagedPageTokens[fbResolvedChannelId] = encryptSecretAes256Gcm(finalToken);
              fbManagedPages = [
                {
                  id: fbResolvedChannelId,
                  name: fbResolvedChannelName,
                  fanCount: fbResolvedFanCount,
                  avatarUrl: fbResolvedAvatarUrl,
                },
              ];
            } else if (pRes.ok && Array.isArray(pJson?.data) && mePageRes.ok && mePageJson?.id) {
              fbConfirmedBasicUserToken = true;
            }
          }
        } catch {
          // non-fatal: giữ nguyên token đã xác thực từ validateOAuthCredentialToken
        }
      }

      const optionalRefreshToken = String(body.refreshToken || '').trim();
      const expiresAt = finalExpiresIn
        ? new Date(Date.now() + finalExpiresIn * 1000).toISOString()
        : '';
      const channelEntry = {
        platform,
        channelName: platform === 'facebook' ? fbResolvedChannelName : channelName,
        handleOrUrl: platform === 'facebook' ? fbResolvedHandleOrUrl : handleOrUrl,
        emailOrId: platform === 'facebook' && fbResolvedChannelId ? fbResolvedChannelId : emailOrId,
        avatarUrl: platform === 'facebook' ? fbResolvedAvatarUrl : (profile.avatarUrl || ''),
        channelId: platform === 'facebook' ? fbResolvedChannelId : (profile.channelId || ''),
        hasYouTubeChannel: Boolean(profile.hasYouTubeChannel),
        warning: platform === 'facebook' ? fbWarning : (profile.warning || ''),
        grantedScopes: tokenCheck.grantedScopes || [],
        expiresAt,
        ...(platform === 'facebook' && fbIsPageToken
          ? {
              isPageToken: true,
              managedPages: fbManagedPages,
              encryptedManagedPageTokens: fbEncryptedManagedPageTokens,
            }
          : platform === 'facebook' && fbConfirmedBasicUserToken
            ? { isPageToken: false }
            : {}),
        ...(longLivedExchanged ? { hasRefreshToken: true } : {}),
        maskedToken: finalMaskedToken,
        encryptedOAuthToken: encryptSecretAes256Gcm(finalToken),
        ...(optionalRefreshToken ? { encryptedRefreshToken: encryptSecretAes256Gcm(optionalRefreshToken), hasRefreshToken: true } : {}),
        verificationMode: tokenCheck.verificationMode,
        tokenLength: finalToken.length,
        connectedAt: nowIso,
        status: 'connected',
        stats: (platform === 'facebook' ? fbResolvedChannelId : profile.channelId)
          ? {
              subscriberCount: platform === 'facebook' ? fbResolvedFanCount : Number(profile.subscriberCount || 0),
              hiddenSubscriberCount: Boolean(profile.hiddenSubscriberCount),
              videoCount: Number(profile.videoCount || 0),
              viewCount: Number(profile.viewCount || 0),
            }
          : undefined,
      };
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (!registry[userCode]) registry[userCode] = {};
        registry[userCode][platform] = channelEntry;
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
      });

      if (platform === 'drive' && emailOrId) {
        await withFileLock(DRIVE_REGISTRY_FILE, () => {
          const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
          driveReg[userCode] = {
            email: emailOrId,
            accountName: channelName,
            folderUrl: '',
            maskedToken: tokenCheck.masked,
            encryptedOAuthToken: encryptSecretAes256Gcm(tokenCheck.token),
            verificationMode: tokenCheck.verificationMode,
            connectedAt: nowIso,
            connected: true,
          };
          writeJsonRegistry(DRIVE_REGISTRY_FILE, driveReg);
        });
      }

      const connectMsg =
        platform === 'facebook' && fbIsPageToken
          ? `Đã tự động nhận diện ${fbManagedPages.length > 1 ? `${fbManagedPages.length} Fanpage` : 'Fanpage'} "${fbResolvedChannelName}" (Page Access Token mã hóa AES-256-GCM).`
          : profile.warning
            ? `Đã xác thực Google (${tokenCheck.masked}), lưu ý: ${profile.warning}`
            : `Đã xác thực OAuth và mã hóa AES-256-GCM kết nối ${platform.toUpperCase()} (${finalMaskedToken}).`;

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          ...serializePublicChannelRecord(channelEntry),
          message: connectMsg,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Lỗi xác thực kênh: ' + String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/channels/facebook/select-page' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const requestedPageId = String(body.pageId || '').trim().replace(/[^a-zA-Z0-9_]/g, '');
      if (!requestedPageId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu pageId cần chuyển đổi.' }));
        return true;
      }

      let updatedPublic = null;
      let notFoundReason = '';
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        const fbRec = registry[userCode]?.facebook;
        if (!fbRec) {
          notFoundReason = 'Chưa kết nối tài khoản Facebook.';
          return;
        }
        const pages = Array.isArray(fbRec.managedPages) ? fbRec.managedPages : [];
        const targetMeta = pages.find((p) => p && String(p.id) === requestedPageId);
        const encTok = fbRec.encryptedManagedPageTokens?.[requestedPageId];
        if (!targetMeta || !encTok) {
          notFoundReason = 'Không tìm thấy Fanpage hoặc Page Access Token đã lưu cho pageId này.';
          return;
        }
        const plainTok = decryptSecretAes256Gcm(encTok);
        if (!plainTok) {
          notFoundReason = 'Không giải mã được Page Access Token của Fanpage đã chọn.';
          return;
        }
        const masked = plainTok.length > 10 ? `${plainTok.slice(0, 6)}...${plainTok.slice(-4)}` : '****';
        registry[userCode].facebook = {
          ...fbRec,
          channelId: targetMeta.id,
          channelName: targetMeta.name || `Facebook Page ${targetMeta.id}`,
          handleOrUrl: `https://www.facebook.com/${targetMeta.id}`,
          emailOrId: targetMeta.id,
          avatarUrl: targetMeta.avatarUrl || fbRec.avatarUrl || '',
          isPageToken: true,
          warning: '',
          encryptedOAuthToken: encTok,
          maskedToken: masked,
          tokenLength: plainTok.length,
          status: 'connected',
          stats: {
            ...(fbRec.stats || {}),
            subscriberCount: Number(targetMeta.fanCount || 0),
          },
        };
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
        updatedPublic = serializePublicChannelRecord(registry[userCode].facebook);
      });

      if (!updatedPublic) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: notFoundReason || 'Không tìm thấy Fanpage.' }));
        return true;
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          channel: updatedPublic,
          message: `Đã chuyển Fanpage xuất bản sang "${updatedPublic.channelName}".`,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/channels/disconnect' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const platform = String(body.platform || '').trim().toLowerCase();
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (registry[userCode] && registry[userCode][platform]) {
          delete registry[userCode][platform];
          writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
        }
      });
      if (platform === 'drive') {
        await withFileLock(DRIVE_REGISTRY_FILE, () => {
          const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
          if (driveReg[userCode]) {
            delete driveReg[userCode];
            writeJsonRegistry(DRIVE_REGISTRY_FILE, driveReg);
          }
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, disconnected: true, platform }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/channels/verify-publish' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const platform = String(body.platform || '').trim().toLowerCase();
      const projectId = String(body.projectId || '').trim();
      const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
      const rec = registry[userCode]?.[platform];
      if (!rec || (rec.status !== 'connected' && rec.status !== 'reauth_needed')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            error: `Kênh ${platform.toUpperCase()} chưa được xác thực OAuth Access Token thực trên máy chủ.`,
          })
        );
        return true;
      }

      const isGoogleLive =
        (rec.verificationMode === 'google_tokeninfo_verified' ||
          rec.verificationMode === 'google_oauth2_pkce_verified') &&
        Boolean(rec.encryptedOAuthToken);

      if (isGoogleLive) {
        let accessToken = decryptSecretAes256Gcm(rec.encryptedOAuthToken);
        let liveCheck = accessToken
          ? await fetchGoogleTokenInfoAndProfile(accessToken, platform === 'drive' ? 'drive' : 'youtube', safeOutboundFetch)
          : { valid: false, statusCode: 401, reason: 'Không giải mã được Access Token lưu trên máy chủ.' };

        if (!liveCheck.valid && rec.encryptedRefreshToken) {
          const refreshToken = decryptSecretAes256Gcm(rec.encryptedRefreshToken);
          const clientId = String(process.env.GOOGLE_CLIENT_ID || rec.oauthClientId || '').trim();
          const clientSecret = String(
            process.env.GOOGLE_CLIENT_SECRET ||
              (rec.encryptedClientSecret ? decryptSecretAes256Gcm(rec.encryptedClientSecret) : '')
          ).trim();
          const refreshed = await refreshGoogleOAuthAccessToken({
            refreshToken,
            clientId,
            clientSecret,
            fetchFn: safeOutboundFetch,
          });
          if (refreshed.ok && refreshed.access_token) {
            accessToken = refreshed.access_token;
            rec.encryptedOAuthToken = encryptSecretAes256Gcm(accessToken);
            rec.maskedToken =
              accessToken.length > 10 ? `${accessToken.slice(0, 6)}...${accessToken.slice(-4)}` : '****';
            rec.tokenLength = accessToken.length;
            liveCheck = await fetchGoogleTokenInfoAndProfile(accessToken, platform === 'drive' ? 'drive' : 'youtube', safeOutboundFetch);
          }
        }

        if (!liveCheck.valid) {
          rec.status = 'reauth_needed';
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshRegistry[userCode]?.[platform]) {
              freshRegistry[userCode][platform] = {
                ...freshRegistry[userCode][platform],
                status: 'reauth_needed',
              };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
            }
          });
          if (platform === 'drive') {
            await withFileLock(DRIVE_REGISTRY_FILE, () => {
              const freshDrive = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
              if (freshDrive[userCode]) {
                freshDrive[userCode] = { ...freshDrive[userCode], connected: false, status: 'reauth_needed' };
                writeJsonRegistry(DRIVE_REGISTRY_FILE, freshDrive);
              }
            });
          }
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'OAUTH_TOKEN_EXPIRED',
              status: 'reauth_needed',
              error: liveCheck.reason || 'Google OAuth Token đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.',
            })
          );
          return true;
        }

        const p = liveCheck.profile || {};
        rec.status = 'connected';
        rec.grantedScopes = liveCheck.grantedScopes || rec.grantedScopes || [];
        if (liveCheck.expiresIn) {
          rec.expiresAt = new Date(Date.now() + Number(liveCheck.expiresIn) * 1000).toISOString();
        }
        if (p.channelName) rec.channelName = p.channelName;
        if (p.handleOrUrl) rec.handleOrUrl = p.handleOrUrl;
        if (p.avatarUrl) rec.avatarUrl = p.avatarUrl;
        if (p.channelId) {
          rec.channelId = p.channelId;
          rec.hasYouTubeChannel = true;
          rec.stats = {
            subscriberCount: Number(p.subscriberCount || 0),
            hiddenSubscriberCount: Boolean(p.hiddenSubscriberCount),
            videoCount: Number(p.videoCount || 0),
            viewCount: Number(p.viewCount || 0),
          };
        }
        await withFileLock(CHANNELS_REGISTRY_FILE, () => {
          const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
          if (!freshRegistry[userCode]) freshRegistry[userCode] = {};
          freshRegistry[userCode][platform] = rec;
          writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
        });

        const ytScopes = Array.isArray(rec.grantedScopes) ? rec.grantedScopes : [];
        const ytUploadSupported =
          platform !== 'youtube' ||
          ytScopes.length === 0 ||
          ytScopes.some((s) => s.includes('youtube.upload') || s.endsWith('/auth/youtube') || s.includes('youtube.force-ssl'));
        const ytHasChannel = platform !== 'youtube' ? true : rec.hasYouTubeChannel !== false;
        const ytUploadNotice =
          platform === 'youtube' && !ytUploadSupported
            ? 'Tài khoản Google chưa cấp quyền tải video (youtube.upload). Vui lòng Đăng nhập lại YouTube và tích đủ quyền tải video.'
            : platform === 'youtube' && !ytHasChannel
              ? 'Tài khoản Google này chưa tạo Kênh YouTube. Hãy mở youtube.com → Tạo kênh trước khi đăng video.'
              : '';

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: true,
            liveVerified: true,
            uploadSupported: ytUploadSupported && ytHasChannel,
            ...(ytUploadNotice ? { uploadNotice: ytUploadNotice } : {}),
            platform,
            projectId,
            expiresIn: liveCheck.expiresIn || 0,
            ...serializePublicChannelRecord(rec),
            verifiedAt: new Date().toISOString(),
          })
        );
        return true;
      }

      const isFacebookLive =
        platform === 'facebook' &&
        rec.verificationMode === 'meta_graph_verified' &&
        Boolean(rec.encryptedOAuthToken);

      if (isFacebookLive) {
        const accessToken = decryptSecretAes256Gcm(rec.encryptedOAuthToken);
        let fbOk = false;
        let fbProfile = null;
        let fbErrMsg = '';
        if (accessToken) {
          try {
            const verifyAppProof = buildMetaAppSecretProof(accessToken, process.env.META_APP_SECRET || '');
            const verifyQs = new URLSearchParams({
              fields: 'id,name',
              access_token: accessToken,
              ...(verifyAppProof ? { appsecret_proof: verifyAppProof } : {}),
            });
            const fbRes = await safeOutboundFetch(
              `https://graph.facebook.com/v21.0/me?${verifyQs.toString()}`,
              { method: 'GET', timeoutMs: 10000 }
            );
            const fbJson = await fbRes.json().catch(() => ({}));
            if (fbRes.ok && fbJson?.id) {
              fbOk = true;
              fbProfile = fbJson;
            } else {
              fbErrMsg = extractMetaErrorMessage(fbJson, fbRes.status);
            }
          } catch {
            fbErrMsg = 'Không thể kết nối Meta Graph API để xác thực Token.';
          }
        }
        if (!fbOk) {
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshRegistry[userCode]?.facebook) {
              freshRegistry[userCode].facebook = { ...freshRegistry[userCode].facebook, status: 'reauth_needed' };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
            }
          });
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'OAUTH_TOKEN_EXPIRED',
              status: 'reauth_needed',
              error: fbErrMsg || 'Facebook Access Token đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.',
            })
          );
          return true;
        }
        rec.status = 'connected';
        if (fbProfile?.id) rec.channelId = String(fbProfile.id);
        if (fbProfile?.name && !rec.channelName) rec.channelName = String(fbProfile.name);
        await withFileLock(CHANNELS_REGISTRY_FILE, () => {
          const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
          if (!freshRegistry[userCode]) freshRegistry[userCode] = {};
          freshRegistry[userCode].facebook = rec;
          writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
        });
        const fbUploadSupported = rec.isPageToken !== false;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: true,
            liveVerified: true,
            uploadSupported: fbUploadSupported,
            ...(fbUploadSupported
              ? {}
              : {
                  uploadNotice:
                    'Facebook đã xác thực ở chế độ Đăng nhập tiêu chuẩn (chưa có Page Access Token để đăng video lên Fanpage).',
                }),
            platform,
            projectId,
            ...serializePublicChannelRecord(rec),
            verifiedAt: new Date().toISOString(),
          })
        );
        return true;
      }

      const isTikTokLive =
        platform === 'tiktok' &&
        rec.verificationMode === 'tiktok_openapi_verified' &&
        Boolean(rec.encryptedOAuthToken);

      if (isTikTokLive) {
        let accessToken = decryptSecretAes256Gcm(rec.encryptedOAuthToken);
        const checkTikTokToken = async (tok) => {
          if (!tok) return { ok: false, status: 401, error: 'Không giải mã được TikTok Access Token.' };
          try {
            const ttRes = await safeOutboundFetch(
              'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url',
              {
                method: 'GET',
                headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json' },
                timeoutMs: 10000,
              }
            );
            const ttJson = await ttRes.json().catch(() => ({}));
            const ttErrCode = String(ttJson?.error?.code || '').trim();
            if (ttRes.ok && (!ttErrCode || ttErrCode === 'ok')) {
              return { ok: true, user: ttJson?.data?.user || {} };
            }
            return {
              ok: false,
              status: ttRes.status,
              errorCode: ttErrCode,
              error: extractTikTokErrorMessage(ttJson, ttRes.status),
            };
          } catch {
            return { ok: false, status: 502, error: 'Không thể kết nối TikTok Open API để xác thực Token.' };
          }
        };

        let ttCheck = await checkTikTokToken(accessToken);
        const effectiveTtClientKey = String(process.env.TIKTOK_CLIENT_KEY || rec.oauthClientKey || '').trim();
        const effectiveTtClientSecret = String(
          process.env.TIKTOK_CLIENT_SECRET ||
            (rec.encryptedClientSecret ? decryptSecretAes256Gcm(rec.encryptedClientSecret) : '')
        ).trim();
        if (
          !ttCheck.ok &&
          rec.encryptedRefreshToken &&
          effectiveTtClientKey &&
          effectiveTtClientSecret
        ) {
          const refreshTok = decryptSecretAes256Gcm(rec.encryptedRefreshToken);
          const refreshed = await refreshTikTokOAuthAccessToken({
            refreshToken: refreshTok,
            clientKey: effectiveTtClientKey,
            clientSecret: effectiveTtClientSecret,
            fetchFn: safeOutboundFetch,
          });
          if (refreshed.ok && refreshed.access_token) {
            accessToken = refreshed.access_token;
            rec.encryptedOAuthToken = encryptSecretAes256Gcm(accessToken);
            rec.encryptedRefreshToken = encryptSecretAes256Gcm(refreshed.refresh_token);
            rec.hasRefreshToken = true;
            rec.maskedToken =
              accessToken.length > 10 ? `${accessToken.slice(0, 6)}...${accessToken.slice(-4)}` : '****';
            rec.tokenLength = accessToken.length;
            rec.expiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
            ttCheck = await checkTikTokToken(accessToken);
          }
        }

        if (!ttCheck.ok) {
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshRegistry[userCode]?.tiktok) {
              freshRegistry[userCode].tiktok = { ...freshRegistry[userCode].tiktok, status: 'reauth_needed' };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
            }
          });
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'OAUTH_TOKEN_EXPIRED',
              status: 'reauth_needed',
              error: ttCheck.error || 'TikTok Access Token đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.',
            })
          );
          return true;
        }

        rec.status = 'connected';
        if (ttCheck.user?.open_id) rec.channelId = String(ttCheck.user.open_id);
        if (ttCheck.user?.display_name) rec.channelName = String(ttCheck.user.display_name);
        if (ttCheck.user?.avatar_url) rec.avatarUrl = String(ttCheck.user.avatar_url);
        await withFileLock(CHANNELS_REGISTRY_FILE, () => {
          const freshRegistry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
          if (!freshRegistry[userCode]) freshRegistry[userCode] = {};
          freshRegistry[userCode].tiktok = rec;
          writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshRegistry);
        });
        const ttScopes = Array.isArray(rec.grantedScopes) ? rec.grantedScopes : [];
        const ttUploadSupported =
          ttScopes.length === 0 || ttScopes.includes('video.upload') || ttScopes.includes('video.publish');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: true,
            liveVerified: true,
            uploadSupported: ttUploadSupported,
            ...(ttUploadSupported
              ? {}
              : {
                  uploadNotice:
                    'TikTok đã xác thực ở chế độ cơ bản (user.info.basic). Để đăng video, cần bật quyền video.upload/video.publish.',
                }),
            platform,
            projectId,
            ...serializePublicChannelRecord(rec),
            verifiedAt: new Date().toISOString(),
          })
        );
        return true;
      }

      if (rec.status !== 'connected') {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'OAUTH_TOKEN_EXPIRED',
            error: `Kênh ${platform.toUpperCase()} cần xác thực lại OAuth Token.`,
          })
        );
        return true;
      }

      const uploadSupported = platform === 'youtube' || platform === 'facebook' || platform === 'tiktok';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          liveVerified: false,
          uploadSupported,
          uploadNotice: uploadSupported
            ? `Kênh ${platform.toUpperCase()} sẵn sàng tải video trực tiếp qua API.`
            : `Nền tảng ${platform.toUpperCase()} hiện chỉ xác thực kết nối kênh.`,
          platform,
          projectId,
          channelName: rec.channelName,
          handleOrUrl: rec.handleOrUrl,
          maskedToken: rec.maskedToken,
          verifiedAt: new Date().toISOString(),
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // SHARED VIDEO BINARY RESOLVER FOR SOCIAL PUBLISH (Base64 / Saved Job / HTTPS URL)
  // --------------------------------------------------------------------------
  const resolvePublishVideoBuffer = async ({ body, userCode, defaultMime = 'video/mp4', platformLabel = 'MXH' }) => {
    const rawVideo = String(body?.videoBase64 || '').trim();
    const base64Match = /^data:(video\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawVideo);
    const rawMime = String(body?.mimeType || (base64Match ? base64Match[1] : defaultMime))
      .split(';')[0]
      .trim()
      .toLowerCase();
    let mimeType = /^video\/[a-z0-9.+-]+$/i.test(rawMime) ? rawMime : defaultMime;
    const base64Payload = (base64Match ? base64Match[2] : rawVideo).replace(/\s+/g, '');

    if (base64Payload && base64Payload.length >= 128) {
      const videoBuffer = Buffer.from(base64Payload, 'base64');
      if (videoBuffer.length < 512 || videoBuffer.length > 48 * 1024 * 1024) {
        return {
          ok: false,
          statusCode: 400,
          code: 'INVALID_VIDEO_SIZE',
          error: `Kích thước tệp video không hợp lệ (${videoBuffer.length} bytes, tối đa 48MB).`,
        };
      }
      return { ok: true, videoBuffer, mimeType };
    }

    let rawUrlSource = String(body?.videoUrl || '').trim();
    let jobId = String(body?.savedJobId || '').trim();
    if (!jobId && rawUrlSource.startsWith('/api/render-jobs/saved')) {
      try {
        const u = new URL(rawUrlSource, 'http://localhost');
        jobId = String(u.searchParams.get('jobId') || '').trim();
      } catch {
        jobId = '';
      }
    }
    if (rawUrlSource.startsWith('/api/video-proxy')) {
      try {
        const u = new URL(rawUrlSource, 'http://localhost');
        rawUrlSource = String(u.searchParams.get('url') || '').trim();
      } catch {
        rawUrlSource = '';
      }
    }

    if (jobId) {
      let record = globalThis.__SYNAPES_RENDER_JOBS instanceof Map ? globalThis.__SYNAPES_RENDER_JOBS.get(jobId) : null;
      if (!record) {
        const jobsFile = path.join(effectiveDataDir, 'render_jobs.json');
        const list = readJsonRegistry(jobsFile, []);
        if (Array.isArray(list)) {
          record = list.find((j) => j && String(j.jobId || '').trim() === jobId) || null;
        }
      }
      if (!record) {
        return {
          ok: false,
          statusCode: 404,
          code: 'SAVED_VIDEO_NOT_FOUND',
          error: 'Không tìm thấy tệp video đã lưu trên máy chủ cho dự án này.',
        };
      }
      if (record.ownerUserCode && String(record.ownerUserCode).trim().toUpperCase() !== userCode.toUpperCase()) {
        return {
          ok: false,
          statusCode: 403,
          code: 'FORBIDDEN_CROSS_USER',
          error: 'Không có quyền xuất bản tệp video thuộc tài khoản khác.',
        };
      }
      if (record.savedFilePath) {
        const videosRoot = path.resolve(effectiveDataDir, 'rendered_videos');
        const resolvedPath = path.resolve(String(record.savedFilePath));
        const rel = path.relative(videosRoot, resolvedPath);
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(resolvedPath)) {
          const videoBuffer = fs.readFileSync(resolvedPath);
          if (videoBuffer.length >= 512 && videoBuffer.length <= 48 * 1024 * 1024) {
            return {
              ok: true,
              videoBuffer,
              mimeType: String(record.savedContentType || mimeType || 'video/mp4').toLowerCase(),
            };
          }
          return {
            ok: false,
            statusCode: 400,
            code: 'INVALID_VIDEO_SIZE',
            error: `Kích thước tệp video đã lưu không hợp lệ (${videoBuffer.length} bytes, tối đa 48MB).`,
          };
        }
      }
      const fallbackRemote = String(record.upstreamVideoUrl || record.videoUrl || '').trim();
      if (/^https:\/\//i.test(fallbackRemote)) {
        rawUrlSource = fallbackRemote;
      }
    }

    if (/^https:\/\//i.test(rawUrlSource)) {
      if (typeof resolveAndValidateSafeUrl === 'function') {
        const safety = await resolveAndValidateSafeUrl(rawUrlSource);
        if (!safety.ok) {
          return {
            ok: false,
            statusCode: 403,
            code: 'SSRF_BLOCKED_VIDEO_URL',
            error: `URL video bị chặn bởi chính sách bảo mật SSRF (${safety.reason || 'unsafe_url'}).`,
          };
        }
      }
      const vidRes = await safeOutboundFetch(rawUrlSource, {
        method: 'GET',
        headers: { Accept: 'video/*,application/octet-stream,*/*' },
        timeoutMs: 45000,
        maxBytes: 48 * 1024 * 1024,
      });
      if (!vidRes.ok) {
        return {
          ok: false,
          statusCode: 400,
          code: 'VIDEO_URL_FETCH_FAILED',
          error: `Không thể tải video từ URL dự án (HTTP ${vidRes.status}).`,
        };
      }
      const ab = await vidRes.arrayBuffer();
      const videoBuffer = Buffer.from(ab);
      if (videoBuffer.length < 512 || videoBuffer.length > 48 * 1024 * 1024) {
        return {
          ok: false,
          statusCode: 400,
          code: 'INVALID_VIDEO_SIZE',
          error: `Kích thước tệp video tải về không hợp lệ (${videoBuffer.length} bytes, tối đa 48MB).`,
        };
      }
      const hdrCt = String(vidRes.headers?.get?.('content-type') || '').toLowerCase();
      if (hdrCt.includes('webm') || /\.webm(\?|$)/i.test(rawUrlSource)) mimeType = 'video/webm';
      else if (hdrCt.includes('quicktime') || /\.mov(\?|$)/i.test(rawUrlSource)) mimeType = 'video/quicktime';
      else if (hdrCt.startsWith('video/')) mimeType = hdrCt.split(';')[0].trim();
      return { ok: true, videoBuffer, mimeType };
    }

    return {
      ok: false,
      statusCode: 400,
      code: 'MISSING_VIDEO_BINARY',
      error: `Thiếu dữ liệu video (.webm/.mp4) hợp lệ để tải lên ${platformLabel}.`,
    };
  };

  // --------------------------------------------------------------------------
  // REAL YOUTUBE DATA API V3 RESUMABLE UPLOAD & SCHEDULED PUBLISH (/api/channels/publish-youtube)
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/channels/publish-youtube' && req.method === 'POST') {
    const preAuth = requireUserAuth(req, res, '', rawUrl);
    if (!preAuth) return true;
    if (activeLargeMediaUploads >= MAX_CONCURRENT_MEDIA_UPLOADS) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'UPLOAD_BUSY', error: 'Máy chủ đang xử lý nhiều video đồng thời. Vui lòng thử lại sau giây lát.' }));
      return true;
    }
    activeLargeMediaUploads += 1;
    try {
      const body = (await readJsonBody(req, MAX_MEDIA_JSON_BYTES)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requestedUserCode ? requireUserAuth(req, res, requestedUserCode, rawUrl) : preAuth;
      if (!auth) return true;
      const userCode = auth.userCode;

      const title = String(body.title || '').trim().slice(0, 100);
      const description = String(body.description || '').trim().slice(0, 5000);
      const tags = Array.isArray(body.tags)
        ? body.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 15)
        : [];
      const rawPrivacy = String(body.privacyStatus || 'private').trim().toLowerCase();
      const privacyStatus = ['public', 'unlisted', 'private'].includes(rawPrivacy) ? rawPrivacy : 'private';
      const rawPublishAt = String(body.publishAt || '').trim();
      let publishAtIso = '';
      if (rawPublishAt) {
        const parsedMs = Date.parse(rawPublishAt);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now() + 60 * 1000) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'INVALID_PUBLISH_AT',
              error: 'Thời điểm hẹn giờ YouTube (publishAt) phải là mốc ISO UTC ở tương lai.',
            })
          );
          return true;
        }
        publishAtIso = new Date(parsedMs).toISOString();
      }

      if (!title) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu tiêu đề video YouTube.' }));
        return true;
      }

      const resolvedVid = await resolvePublishVideoBuffer({
        body,
        userCode,
        defaultMime: 'video/webm',
        platformLabel: 'YouTube Data API v3',
      });
      if (!resolvedVid.ok) {
        res.writeHead(resolvedVid.statusCode || 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: resolvedVid.code, error: resolvedVid.error }));
        return true;
      }
      const { videoBuffer, mimeType } = resolvedVid;

      const tokenRes = await resolveValidGoogleOAuthToken(userCode, 'youtube');
      if (!tokenRes.ok) {
        res.writeHead(tokenRes.statusCode || 401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'YOUTUBE_OAUTH_REQUIRED',
            error: tokenRes.reason,
          })
        );
        return true;
      }

      const metadata = {
        snippet: {
          title,
          description: description || `${title}\n\nXuất bản từ SYNAPES Studio`,
          tags,
          categoryId: '22',
        },
        status: publishAtIso
          ? { privacyStatus: 'private', publishAt: publishAtIso }
          : { privacyStatus },
      };

      const initRes = await safeOutboundFetch(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenRes.accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': String(videoBuffer.length),
            'X-Upload-Content-Type': mimeType,
          },
          body: JSON.stringify(metadata),
          timeoutMs: 20000,
        }
      );

      if (!initRes.ok) {
        const initErr = await initRes.json().catch(() => ({}));
        const ytReason = String(initErr?.error?.errors?.[0]?.reason || '').trim();
        const rawErrMsg = String(initErr?.error?.message || `YouTube Resumable Init HTTP ${initRes.status}`);
        let friendlyErr = rawErrMsg;
        if (ytReason === 'youtubeSignupRequired' || /youtubeSignupRequired/i.test(rawErrMsg)) {
          friendlyErr =
            'Tài khoản Google này chưa tạo Kênh YouTube (youtubeSignupRequired). Hãy truy cập https://www.youtube.com/create_channel để tạo kênh rồi đăng lại.';
        } else if (ytReason === 'quotaExceeded' || /quota/i.test(rawErrMsg)) {
          friendlyErr =
            'YouTube Data API v3 trên Google Cloud Project đã hết hạn mức quota trong ngày (quotaExceeded). Vui lòng thử lại sau 0h PST hoặc tăng quota trên Google Cloud Console.';
        } else if (initRes.status === 403 || ytReason === 'forbidden' || ytReason === 'insufficientPermissions') {
          friendlyErr = `Tài khoản Google thiếu quyền youtube.upload hoặc chưa cấp phép tải video (${rawErrMsg}). Hãy vào Trung Tâm Kênh → Đăng nhập lại YouTube và tích đủ quyền.`;
        }
        res.writeHead(initRes.status >= 400 ? initRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: ytReason === 'youtubeSignupRequired' ? 'YOUTUBE_CHANNEL_REQUIRED' : 'YOUTUBE_UPLOAD_INIT_FAILED',
            error: friendlyErr,
          })
        );
        return true;
      }

      const uploadUrl = initRes.headers.get('location');
      if (!uploadUrl) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'YouTube API không trả về Resumable Upload Location.' }));
        return true;
      }

      const putRes = await safeOutboundFetch(uploadUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenRes.accessToken}`,
          'Content-Type': mimeType,
          'Content-Length': String(videoBuffer.length),
        },
        body: videoBuffer,
        timeoutMs: 60000,
      });
      const ytVideoData = await putRes.json().catch(() => ({}));
      if (!putRes.ok || !ytVideoData?.id) {
        res.writeHead(putRes.status >= 400 ? putRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'YOUTUBE_UPLOAD_PUT_FAILED',
            error: String(ytVideoData?.error?.message || `YouTube Upload thất bại (HTTP ${putRes.status})`),
          })
        );
        return true;
      }

      const videoId = String(ytVideoData.id);
      const uploadStatus = String(ytVideoData?.status?.uploadStatus || 'uploaded').toLowerCase();
      const rejectionReason = String(
        ytVideoData?.status?.rejectionReason || ytVideoData?.status?.failureReason || ''
      ).trim();
      if (uploadStatus === 'rejected' || uploadStatus === 'failed') {
        res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'YOUTUBE_VIDEO_REJECTED',
            videoId,
            uploadStatus,
            rejectionReason,
            error: `YouTube từ chối video sau khi tải lên (${rejectionReason || uploadStatus}).`,
          })
        );
        return true;
      }

      const requestedPrivacy = publishAtIso ? 'private' : privacyStatus;
      const actualPrivacyStatus = String(ytVideoData?.status?.privacyStatus || requestedPrivacy).toLowerCase();
      const lockedPrivateByUnverifiedApp =
        !publishAtIso && requestedPrivacy === 'public' && actualPrivacyStatus === 'private';
      const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const studioUrl = `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/edit`;
      const appLocationHint = lockedPrivateByUnverifiedApp
        ? 'YouTube tự động khóa video ở chế độ Riêng tư (Private) vì Google Cloud OAuth App chưa qua YouTube API Audit. Video KHÔNG hiện trên trang kênh công khai — hãy mở YouTube Studio → Nội dung → Riêng tư để xem.'
        : actualPrivacyStatus === 'private'
          ? publishAtIso
            ? 'Video đã lên lịch phát sóng (Riêng tư cho tới giờ hẹn). Mở YouTube Studio → Nội dung để kiểm tra.'
            : 'Video đang ở chế độ Riêng tư (Private). Mở YouTube Studio → Nội dung để xem hoặc chuyển Công khai.'
          : 'Video đã đăng lên YouTube (đang xử lý HD trong 1–3 phút). Bạn có thể xem trực tiếp hoặc quản lý trong YouTube Studio → Nội dung.';

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          platform: 'youtube',
          videoId,
          watchUrl,
          studioUrl,
          uploadStatus,
          privacyStatus: actualPrivacyStatus,
          lockedPrivateByUnverifiedApp,
          appLocationHint,
          ...(lockedPrivateByUnverifiedApp ? { notice: appLocationHint } : {}),
          scheduledPublishAt: publishAtIso || null,
          publishedAt: new Date().toISOString(),
        })
      );
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      res.writeHead(msg.includes('Payload Too Large') ? 413 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: msg }));
      return true;
    } finally {
      activeLargeMediaUploads = Math.max(0, activeLargeMediaUploads - 1);
    }
  }

  // --------------------------------------------------------------------------
  // REAL META GRAPH API V21.0 VIDEO UPLOAD (/api/channels/publish-facebook)
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/channels/publish-facebook' && req.method === 'POST') {
    const preAuth = requireUserAuth(req, res, '', rawUrl);
    if (!preAuth) return true;
    if (activeLargeMediaUploads >= MAX_CONCURRENT_MEDIA_UPLOADS) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'UPLOAD_BUSY', error: 'Máy chủ đang xử lý nhiều video đồng thời. Vui lòng thử lại sau giây lát.' }));
      return true;
    }
    activeLargeMediaUploads += 1;
    try {
      const body = (await readJsonBody(req, MAX_MEDIA_JSON_BYTES)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requestedUserCode ? requireUserAuth(req, res, requestedUserCode, rawUrl) : preAuth;
      if (!auth) return true;
      const userCode = auth.userCode;

      const title = String(body.title || '').trim().slice(0, 255);
      const description = String(body.description || '').trim().slice(0, 5000);
      if (!title) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'MISSING_TITLE', error: 'Thiếu tiêu đề video để tải lên Meta Graph API.' }));
        return true;
      }
      const resolvedVid = await resolvePublishVideoBuffer({
        body,
        userCode,
        defaultMime: 'video/mp4',
        platformLabel: 'Meta Graph API',
      });
      if (!resolvedVid.ok) {
        res.writeHead(resolvedVid.statusCode || 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: resolvedVid.code, error: resolvedVid.error }));
        return true;
      }
      const { videoBuffer, mimeType } = resolvedVid;

      const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
      const fbRec = registry[userCode]?.facebook;
      if (!fbRec || fbRec.status !== 'connected' || !fbRec.encryptedOAuthToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FACEBOOK_OAUTH_REQUIRED', error: 'Chưa kết nối Meta/Facebook Page Access Token hợp lệ.' }));
        return true;
      }
      const requestedPageId = String(body.pageId || '').trim().replace(/[^a-zA-Z0-9_]/g, '');
      const targetPageId = requestedPageId || String(fbRec.channelId || 'me').trim().replace(/[^a-zA-Z0-9_]/g, '') || 'me';
      const pageSpecificEncToken = requestedPageId ? fbRec.encryptedManagedPageTokens?.[requestedPageId] : '';
      const hasEffectivePageToken = Boolean(pageSpecificEncToken) || fbRec.isPageToken !== false;
      if (!hasEffectivePageToken) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'FACEBOOK_PAGE_TOKEN_REQUIRED',
            error:
              'Tài khoản Facebook hiện chỉ mới đăng nhập ở chế độ cơ bản (public_profile), chưa có Page Access Token. Vui lòng vào Trung Tâm Kênh → Facebook → chọn chế độ "Đầy đủ Đăng Video" (hoặc dán Page Access Token tại Tab 2) để đăng video lên Fanpage.',
          })
        );
        return true;
      }
      const accessToken = decryptSecretAes256Gcm(pageSpecificEncToken || fbRec.encryptedOAuthToken);
      if (!accessToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không thể giải mã Facebook Access Token trên máy chủ.' }));
        return true;
      }
      const rawPublishAt = String(body.publishAt || '').trim();
      let scheduledUnix = 0;
      if (rawPublishAt) {
        const ms = Date.parse(rawPublishAt);
        if (!Number.isFinite(ms) || ms <= Date.now() + 10 * 60 * 1000) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'INVALID_PUBLISH_AT',
              error:
                'Facebook Graph API yêu cầu thời gian hẹn giờ (publishAt) lớn hơn thời điểm hiện tại ít nhất 10 phút.',
            })
          );
          return true;
        }
        scheduledUnix = Math.floor(ms / 1000);
      }

      const form = new FormData();
      form.append('title', title);
      form.append('description', description || title);
      if (scheduledUnix > 0) {
        form.append('published', 'false');
        form.append('scheduled_publish_time', String(scheduledUnix));
      }
      const ext = mimeType.includes('webm') ? 'webm' : 'mp4';
      form.append('source', new Blob([videoBuffer], { type: mimeType }), `synapes_video.${ext}`);

      const fbPublishProof = buildMetaAppSecretProof(accessToken, process.env.META_APP_SECRET || '');
      const fbPublishQs = fbPublishProof ? `?appsecret_proof=${encodeURIComponent(fbPublishProof)}` : '';
      const fbRes = await safeOutboundFetch(
        `https://graph-video.facebook.com/v21.0/${encodeURIComponent(targetPageId)}/videos${fbPublishQs}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
          body: form,
          timeoutMs: 60000,
        }
      );
      const fbData = await fbRes.json().catch(() => ({}));
      if (!fbRes.ok || !fbData?.id) {
        if (fbRes.status === 401 || fbData?.error?.code === 190) {
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshReg[userCode]?.facebook) {
              freshReg[userCode].facebook = { ...freshReg[userCode].facebook, status: 'reauth_needed' };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshReg);
            }
          });
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'OAUTH_TOKEN_EXPIRED',
              status: 'reauth_needed',
              error: 'Facebook Access Token đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại kênh.',
            })
          );
          return true;
        }
        res.writeHead(fbRes.status >= 400 ? fbRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'FACEBOOK_UPLOAD_FAILED',
            error: String(fbData?.error?.message || `Meta Graph Video Upload thất bại (HTTP ${fbRes.status})`),
          })
        );
        return true;
      }

      const videoId = String(fbData.id);
      const postUrl = `https://www.facebook.com/watch/?v=${encodeURIComponent(videoId)}`;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          platform: 'facebook',
          videoId,
          postUrl,
          scheduledPublishAt: scheduledUnix > 0 ? new Date(scheduledUnix * 1000).toISOString() : null,
          publishedAt: new Date().toISOString(),
        })
      );
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      res.writeHead(msg.includes('Payload Too Large') ? 413 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: msg }));
      return true;
    } finally {
      activeLargeMediaUploads = Math.max(0, activeLargeMediaUploads - 1);
    }
  }

  // --------------------------------------------------------------------------
  // REAL TIKTOK CONTENT POSTING API V2 UPLOAD (/api/channels/publish-tiktok)
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/channels/publish-tiktok' && req.method === 'POST') {
    const preAuth = requireUserAuth(req, res, '', rawUrl);
    if (!preAuth) return true;
    if (activeLargeMediaUploads >= MAX_CONCURRENT_MEDIA_UPLOADS) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'UPLOAD_BUSY', error: 'Máy chủ đang xử lý nhiều video đồng thời. Vui lòng thử lại sau giây lát.' }));
      return true;
    }
    activeLargeMediaUploads += 1;
    try {
      const body = (await readJsonBody(req, MAX_MEDIA_JSON_BYTES)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requestedUserCode ? requireUserAuth(req, res, requestedUserCode, rawUrl) : preAuth;
      if (!auth) return true;
      const userCode = auth.userCode;

      const title = String(body.title || '').trim().slice(0, 150);
      if (!title) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'MISSING_TITLE', error: 'Thiếu tiêu đề video để tải lên TikTok Content Posting API.' }));
        return true;
      }
      const resolvedVid = await resolvePublishVideoBuffer({
        body,
        userCode,
        defaultMime: 'video/mp4',
        platformLabel: 'TikTok Content Posting API',
      });
      if (!resolvedVid.ok) {
        res.writeHead(resolvedVid.statusCode || 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: resolvedVid.code, error: resolvedVid.error }));
        return true;
      }
      const { videoBuffer, mimeType } = resolvedVid;

      const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
      const ttRec = registry[userCode]?.tiktok;
      if (!ttRec || ttRec.status !== 'connected' || !ttRec.encryptedOAuthToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'TIKTOK_OAUTH_REQUIRED', error: 'Chưa kết nối TikTok OAuth Access Token hợp lệ.' }));
        return true;
      }
      let accessToken = decryptSecretAes256Gcm(ttRec.encryptedOAuthToken);
      if (!accessToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không thể giải mã TikTok Access Token trên máy chủ.' }));
        return true;
      }

      const grantedTtScopes = Array.isArray(ttRec.grantedScopes) ? ttRec.grantedScopes : [];
      const hasTtPublishScope = grantedTtScopes.length === 0 || grantedTtScopes.includes('video.publish');
      const hasTtUploadScope = grantedTtScopes.length === 0 || grantedTtScopes.includes('video.upload');
      if (grantedTtScopes.length > 0 && !hasTtPublishScope && !hasTtUploadScope) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'TIKTOK_UPLOAD_SCOPE_REQUIRED',
            error:
              'Tài khoản TikTok chỉ mới kết nối ở chế độ cơ bản (user.info.basic), chưa cấp quyền video.upload / video.publish. Vui lòng vào Trung Tâm Kênh → Đổi tài khoản TikTok → chọn chế độ Đầy đủ Đăng Video.',
          })
        );
        return true;
      }

      const requestedMode =
        String(body.publishMode || '').trim().toLowerCase() === 'inbox' || (!hasTtPublishScope && hasTtUploadScope)
          ? 'inbox'
          : 'direct';
      const allowedPrivacy = new Set(['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR']);
      const rawPrivacy = String(body.privacyLevel || 'SELF_ONLY').trim().toUpperCase();
      let effectivePrivacy = allowedPrivacy.has(rawPrivacy) ? rawPrivacy : 'SELF_ONLY';

      const callTikTokDirectInit = async (tok, privacy) =>
        safeOutboundFetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tok}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify({
            post_info: {
              title,
              privacy_level: privacy,
              disable_duet: false,
              disable_comment: false,
              disable_stitch: false,
            },
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: videoBuffer.length,
              chunk_size: videoBuffer.length,
              total_chunk_count: 1,
            },
          }),
          timeoutMs: 25000,
        });

      const callTikTokInboxInit = async (tok) =>
        safeOutboundFetch('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tok}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify({
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: videoBuffer.length,
              chunk_size: videoBuffer.length,
              total_chunk_count: 1,
            },
          }),
          timeoutMs: 25000,
        });

      const callTikTokInit = async (tok, mode = requestedMode, privacy = effectivePrivacy) =>
        mode === 'inbox' ? callTikTokInboxInit(tok) : callTikTokDirectInit(tok, privacy);

      // Bước 1: Khởi tạo phiên upload FILE_UPLOAD với TikTok Content Posting API v2 (tự refresh nếu 401 hoặc HTTP 200 access_token_invalid)
      let activePublishMode = requestedMode;
      let fallbackNotice = '';
      let initRes = await callTikTokInit(accessToken, activePublishMode, effectivePrivacy);
      let initData = await initRes.json().catch(() => ({}));
      let initErrCode = String(initData?.error?.code || '').trim().toLowerCase();
      const effectivePubTtKey = String(process.env.TIKTOK_CLIENT_KEY || ttRec.oauthClientKey || '').trim();
      const effectivePubTtSecret = String(
        process.env.TIKTOK_CLIENT_SECRET ||
          (ttRec.encryptedClientSecret ? decryptSecretAes256Gcm(ttRec.encryptedClientSecret) : '')
      ).trim();
      if (
        (initRes.status === 401 || initErrCode === 'access_token_invalid') &&
        ttRec.encryptedRefreshToken &&
        effectivePubTtKey &&
        effectivePubTtSecret
      ) {
        const refreshTok = decryptSecretAes256Gcm(ttRec.encryptedRefreshToken);
        const refreshed = await refreshTikTokOAuthAccessToken({
          refreshToken: refreshTok,
          clientKey: effectivePubTtKey,
          clientSecret: effectivePubTtSecret,
          fetchFn: safeOutboundFetch,
        });
        if (refreshed.ok && refreshed.access_token) {
          accessToken = refreshed.access_token;
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshReg[userCode]?.tiktok) {
              freshReg[userCode].tiktok = {
                ...freshReg[userCode].tiktok,
                encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
                encryptedRefreshToken: encryptSecretAes256Gcm(refreshed.refresh_token),
                expiresAt: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
                status: 'connected',
              };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshReg);
            }
          });
          initRes = await callTikTokInit(accessToken, activePublishMode, effectivePrivacy);
          initData = await initRes.json().catch(() => ({}));
          initErrCode = String(initData?.error?.code || '').trim().toLowerCase();
        }
      }

      // Tự động xử lý ứng dụng TikTok Sandbox / chưa qua Audit:
      // 1) Nếu yêu cầu PUBLIC nhưng app chưa audit -> thử lại Direct Post ở chế độ SELF_ONLY
      if (
        activePublishMode === 'direct' &&
        effectivePrivacy !== 'SELF_ONLY' &&
        initErrCode === 'unaudited_client_can_only_post_to_private_accounts'
      ) {
        effectivePrivacy = 'SELF_ONLY';
        initRes = await callTikTokDirectInit(accessToken, 'SELF_ONLY');
        initData = await initRes.json().catch(() => ({}));
        initErrCode = String(initData?.error?.code || '').trim().toLowerCase();
        fallbackNotice = 'Ứng dụng TikTok đang ở chế độ Sandbox/chưa duyệt Public nên video được chuyển sang chế độ Riêng tư (SELF_ONLY).';
      }

      // 2) Nếu Direct Post thiếu quyền video.publish hoặc bị chặn bởi giới hạn Sandbox -> tự động chuyển sang TikTok Inbox/Draft (chỉ cần video.upload)
      const uploadUrlCheck = String(initData?.data?.upload_url || '').trim();
      if (
        activePublishMode === 'direct' &&
        (!initRes.ok || !uploadUrlCheck) &&
        (initErrCode === 'scope_not_authorized' ||
          initErrCode === 'unaudited_client_can_only_post_to_private_accounts' ||
          initErrCode === 'access_denied' ||
          initErrCode === 'privacy_level_option_mismatch' ||
          initErrCode === 'spam_risk_too_many_posts' ||
          initErrCode === 'spam_risk_user_banned_from_posting')
      ) {
        const inboxRes = await callTikTokInboxInit(accessToken);
        const inboxData = await inboxRes.json().catch(() => ({}));
        if (inboxRes.ok && inboxData?.data?.upload_url && inboxData?.data?.publish_id) {
          initRes = inboxRes;
          initData = inboxData;
          activePublishMode = 'inbox';
          fallbackNotice =
            'Đã tự động chuyển sang luồng TikTok Inbox/Bản nháp (video.upload). Hãy mở ứng dụng TikTok trên điện thoại → Hộp thư (Inbox) → Thông báo hệ thống để hoàn tất đăng video.';
        }
      }

      const uploadUrl = String(initData?.data?.upload_url || '').trim();
      const publishId = String(initData?.data?.publish_id || '').trim();
      const finalErrCode = String(initData?.error?.code || '').trim().toLowerCase();
      if (!initRes.ok || (finalErrCode && finalErrCode !== 'ok') || !uploadUrl || !publishId) {
        if (initRes.status === 401 || finalErrCode === 'access_token_invalid') {
          await withFileLock(CHANNELS_REGISTRY_FILE, () => {
            const freshReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
            if (freshReg[userCode]?.tiktok) {
              freshReg[userCode].tiktok = { ...freshReg[userCode].tiktok, status: 'reauth_needed' };
              writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshReg);
            }
          });
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              code: 'OAUTH_TOKEN_EXPIRED',
              status: 'reauth_needed',
              error: 'TikTok Access Token đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại kênh.',
            })
          );
          return true;
        }
        res.writeHead(initRes.status >= 400 ? initRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'TIKTOK_INIT_FAILED',
            error: extractTikTokErrorMessage(initData, initRes.status),
          })
        );
        return true;
      }

      // Bước 2: Đẩy nhị phân video lên upload_url được TikTok cấp (kiểm tra HTTPS + SSRF)
      const putRes = await safeOutboundFetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(videoBuffer.length),
          'Content-Range': `bytes 0-${videoBuffer.length - 1}/${videoBuffer.length}`,
        },
        body: videoBuffer,
        timeoutMs: 60000,
      });
      if (!putRes.ok) {
        res.writeHead(putRes.status >= 400 ? putRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'TIKTOK_UPLOAD_PUT_FAILED', error: `TikTok binary upload thất bại (HTTP ${putRes.status})` }));
        return true;
      }

      // Bước 3: Kiểm tra trạng thái xử lý bất đồng bộ trên TikTok (/v2/post/publish/status/fetch/) để không báo thành công giả khi TikTok từ chối video
      let tiktokPublishStatus = activePublishMode === 'inbox' ? 'PROCESSING_UPLOAD' : 'PROCESSING_UPLOAD';
      let tiktokFailReason = '';
      let tiktokPublicPostIds = [];
      try {
        const stRes = await safeOutboundFetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify({ publish_id: publishId }),
          timeoutMs: 10000,
        });
        const stData = await stRes.json().catch(() => ({}));
        const stErrCode = String(stData?.error?.code || '').trim().toLowerCase();
        if (stRes.ok && (!stErrCode || stErrCode === 'ok') && stData?.data?.status) {
          tiktokPublishStatus = String(stData.data.status).trim().toUpperCase();
          tiktokFailReason = String(stData.data.fail_reason || '').trim();
          if (Array.isArray(stData.data.publicaly_available_post_id)) {
            tiktokPublicPostIds = stData.data.publicaly_available_post_id;
          }
        }
      } catch {
        // Non-fatal: giữ trạng thái PROCESSING_UPLOAD để người dùng có thể bấm Kiểm tra trạng thái sau vài giây
      }

      if (tiktokPublishStatus === 'FAILED') {
        const failReasonMap = {
          file_format_check_failed: 'Định dạng tệp video không được TikTok chấp nhận (hãy xuất MP4 H.264/AAC chuẩn).',
          duration_check_failed: 'Thời lượng video không đạt chuẩn TikTok (quá ngắn hoặc vượt giới hạn).',
          frame_rate_check_failed: 'Tốc độ khung hình (FPS) không hợp lệ với TikTok (khuyến nghị 24–60fps).',
          picture_size_check_failed: 'Độ phân giải video không đạt chuẩn TikTok (tối thiểu 360px).',
          unaudited_client_can_only_post_to_private_accounts:
            'App TikTok Sandbox/chưa Audit chỉ được đăng trực tiếp lên tài khoản TikTok đang bật chế độ Riêng tư (Private Account). Hãy bật Private Account hoặc dùng chế độ Hộp thư nháp (Inbox).',
          spam_risk_too_many_pending_share:
            'Hộp thư nháp TikTok đang có quá nhiều video chưa duyệt (tối đa 5 video/24h). Hãy mở app TikTok duyệt/xóa bớt bản nháp cũ.',
        };
        const humanFail = failReasonMap[tiktokFailReason] || tiktokFailReason || 'TikTok từ chối xử lý video sau khi tải lên.';
        res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'TIKTOK_PUBLISH_FAILED',
            publishId,
            publishMode: activePublishMode,
            tiktokPublishStatus,
            failReason: tiktokFailReason,
            error: `TikTok đã từ chối video (FAILED): ${humanFail}`,
          })
        );
        return true;
      }

      const scheduleNote = String(body.publishAt || '').trim()
        ? 'Lưu ý: TikTok API v2 không hỗ trợ hẹn giờ tự động qua API, video đã được đẩy trực tiếp sang TikTok để bạn hoàn tất/hẹn giờ trên app.'
        : '';
      const combinedNotice = [fallbackNotice, scheduleNote].filter(Boolean).join(' ');
      const appLocationHint =
        activePublishMode === 'inbox' || tiktokPublishStatus === 'SEND_TO_USER_INBOX'
          ? 'Mở ứng dụng TikTok trên điện thoại → Hộp thư (Inbox) → Thông báo hệ thống (System Notifications) → chạm thông báo video từ SYNAPES để đăng (lưu ý: TikTok Web/Studio không hiển thị thông báo Inbox này).'
          : effectivePrivacy === 'SELF_ONLY'
            ? 'Video được đăng ở chế độ Riêng tư (SELF_ONLY). Mở ứng dụng TikTok → Hồ sơ (Profile) → chọn Tab biểu tượng Ổ khóa 🔒 (Video riêng tư) để xem và chuyển sang Công khai.'
            : 'Video đang được TikTok xử lý đăng lên Hồ sơ (Profile) trong 1–3 phút.';

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          platform: 'tiktok',
          publishId,
          publishMode: activePublishMode,
          privacyLevel: activePublishMode === 'direct' ? effectivePrivacy : 'INBOX_DRAFT',
          status: activePublishMode === 'inbox' ? 'sent_to_tiktok_inbox' : 'uploaded_to_tiktok',
          tiktokPublishStatus,
          publicPostIds: tiktokPublicPostIds,
          appLocationHint,
          ...(combinedNotice ? { notice: combinedNotice } : {}),
          handleOrUrl: ttRec.handleOrUrl || '',
          publishedAt: new Date().toISOString(),
        })
      );
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      res.writeHead(msg.includes('Payload Too Large') ? 413 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: msg }));
      return true;
    } finally {
      activeLargeMediaUploads = Math.max(0, activeLargeMediaUploads - 1);
    }
  }

  if (cleanUrl === '/api/channels/tiktok/publish-status' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const publishId = String(body.publishId || '').trim();
      if (!publishId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu publishId để kiểm tra trạng thái đăng TikTok.' }));
        return true;
      }
      const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
      const ttRec = registry[userCode]?.tiktok;
      if (!ttRec || !ttRec.encryptedOAuthToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Chưa kết nối tài khoản TikTok.' }));
        return true;
      }
      let accessToken = decryptSecretAes256Gcm(ttRec.encryptedOAuthToken);
      if (!accessToken) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không giải mã được TikTok Access Token.' }));
        return true;
      }
      const fetchTtPublishStatus = async (tok) =>
        safeOutboundFetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tok}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify({ publish_id: publishId }),
          timeoutMs: 15000,
        });

      let stRes = await fetchTtPublishStatus(accessToken);
      let stData = await stRes.json().catch(() => ({}));
      let errCode = String(stData?.error?.code || '').trim().toLowerCase();
      if ((stRes.status === 401 || errCode === 'access_token_invalid') && ttRec.encryptedRefreshToken) {
        const effectiveStTtKey = String(process.env.TIKTOK_CLIENT_KEY || ttRec.oauthClientKey || '').trim();
        const effectiveStTtSecret = String(
          process.env.TIKTOK_CLIENT_SECRET ||
            (ttRec.encryptedClientSecret ? decryptSecretAes256Gcm(ttRec.encryptedClientSecret) : '')
        ).trim();
        if (effectiveStTtKey && effectiveStTtSecret) {
          const refreshTok = decryptSecretAes256Gcm(ttRec.encryptedRefreshToken);
          const refreshed = await refreshTikTokOAuthAccessToken({
            refreshToken: refreshTok,
            clientKey: effectiveStTtKey,
            clientSecret: effectiveStTtSecret,
            fetchFn: safeOutboundFetch,
          });
          if (refreshed.ok && refreshed.access_token) {
            accessToken = refreshed.access_token;
            await withFileLock(CHANNELS_REGISTRY_FILE, () => {
              const freshReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
              if (freshReg[userCode]?.tiktok) {
                freshReg[userCode].tiktok = {
                  ...freshReg[userCode].tiktok,
                  encryptedOAuthToken: encryptSecretAes256Gcm(accessToken),
                  encryptedRefreshToken: encryptSecretAes256Gcm(refreshed.refresh_token),
                  expiresAt: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
                  status: 'connected',
                };
                writeJsonRegistry(CHANNELS_REGISTRY_FILE, freshReg);
              }
            });
            stRes = await fetchTtPublishStatus(accessToken);
            stData = await stRes.json().catch(() => ({}));
            errCode = String(stData?.error?.code || '').trim().toLowerCase();
          }
        }
      }
      if (!stRes.ok || (errCode && errCode !== 'ok')) {
        res.writeHead(stRes.status >= 400 ? stRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: extractTikTokErrorMessage(stData, stRes.status) }));
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          publishId,
          status: String(stData?.data?.status || 'UNKNOWN'),
          failReason: String(stData?.data?.fail_reason || ''),
          publicPostIds: Array.isArray(stData?.data?.publicaly_available_post_id)
            ? stData.data.publicaly_available_post_id
            : [],
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/drive/status' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
    const rec = driveReg[auth.userCode];
    const chanDrive = readJsonRegistry(CHANNELS_REGISTRY_FILE, {})?.[auth.userCode]?.drive;
    const resolvedStatus =
      chanDrive?.status === 'reauth_needed' || rec?.status === 'reauth_needed'
        ? 'reauth_needed'
        : (rec && rec.connected) || chanDrive?.status === 'connected'
          ? 'connected'
          : 'disconnected';
    const connected = resolvedStatus === 'connected';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        success: true,
        connected,
        status: resolvedStatus,
        email: rec?.email || chanDrive?.emailOrId || '',
        accountName: rec?.accountName || chanDrive?.channelName || '',
        folderUrl: rec?.folderUrl || chanDrive?.handleOrUrl || '',
        avatarUrl: chanDrive?.avatarUrl || '',
        grantedScopes: Array.isArray(chanDrive?.grantedScopes) ? chanDrive.grantedScopes : [],
        maskedToken: rec?.maskedToken || chanDrive?.maskedToken || '',
        verificationMode: rec?.verificationMode || chanDrive?.verificationMode || '',
        hasRefreshToken: Boolean(rec?.hasRefreshToken || chanDrive?.hasRefreshToken),
        connectedAt: rec?.connectedAt || chanDrive?.connectedAt || '',
      })
    );
    return true;
  }

  if (cleanUrl === '/api/drive/connect' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const email = String(body.email || '').trim();
      const accountName = String(body.accountName || '').trim() || email.split('@')[0];
      const folderUrl = String(body.folderUrl || '').trim();
      const tokenCheck = await validateOAuthCredentialToken(body.oauthToken, 'drive');

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Email Google Drive không đúng định dạng.' }));
        return true;
      }
      if (!tokenCheck.valid) {
        res.writeHead(tokenCheck.statusCode || 401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'INVALID_OAUTH_TOKEN', error: tokenCheck.reason }));
        return true;
      }
      if (folderUrl && !/^https:\/\/drive\.google\.com\//i.test(folderUrl)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'URL thư mục Google Drive phải bắt đầu bằng https://drive.google.com/.' }));
        return true;
      }

      const nowIso = new Date().toISOString();
      const encryptedToken = encryptSecretAes256Gcm(tokenCheck.token);
      await withFileLock(DRIVE_REGISTRY_FILE, () => {
        const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
        driveReg[userCode] = {
          email,
          accountName,
          folderUrl,
          maskedToken: tokenCheck.masked,
          encryptedOAuthToken: encryptedToken,
          verificationMode: tokenCheck.verificationMode,
          connectedAt: nowIso,
          connected: true,
        };
        writeJsonRegistry(DRIVE_REGISTRY_FILE, driveReg);
      });
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (!registry[userCode]) registry[userCode] = {};
        const prevDrive = registry[userCode].drive || {};
        registry[userCode].drive = {
          ...prevDrive,
          platform: 'drive',
          channelName: accountName,
          handleOrUrl: folderUrl || email,
          emailOrId: email,
          grantedScopes: tokenCheck.grantedScopes || prevDrive.grantedScopes || [],
          maskedToken: tokenCheck.masked,
          encryptedOAuthToken: encryptedToken,
          verificationMode: tokenCheck.verificationMode,
          tokenLength: tokenCheck.token.length,
          connectedAt: nowIso,
          status: 'connected',
        };
        writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
      });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          connected: true,
          email,
          accountName,
          folderUrl,
          maskedToken: tokenCheck.masked,
          verificationMode: tokenCheck.verificationMode,
          encryptedAtRest: true,
          connectedAt: nowIso,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/drive/disconnect' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      await withFileLock(DRIVE_REGISTRY_FILE, () => {
        const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
        if (driveReg[userCode]) {
          delete driveReg[userCode];
          writeJsonRegistry(DRIVE_REGISTRY_FILE, driveReg);
        }
      });
      await withFileLock(CHANNELS_REGISTRY_FILE, () => {
        const registry = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        if (registry[userCode]?.drive) {
          delete registry[userCode].drive;
          writeJsonRegistry(CHANNELS_REGISTRY_FILE, registry);
        }
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, disconnected: true }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/drive/sync-project' && req.method === 'POST') {
    try {
      const body = (await readJsonBody(req)) || {};
      const requestedUserCode = String(body.userCode || '').trim().toUpperCase();
      const auth = requireUserAuth(req, res, requestedUserCode, rawUrl);
      if (!auth) return true;
      const userCode = auth.userCode;
      const project = body.project || {};
      const rawId = String(project.id || '').trim();
      const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Thiếu ID dự án hợp lệ để đồng bộ lưu trữ.' }));
        return true;
      }

      const archiveFilePath = path.join(DRIVE_ARCHIVES_DIR, `${safeId}.json`);
      const checkArchiveOwnership = () => {
        if (!fs.existsSync(archiveFilePath)) return true;
        try {
          const prev = JSON.parse(fs.readFileSync(archiveFilePath, 'utf8'));
          const prevOwner = String(prev?.ownerUserCode || '').trim().toUpperCase();
          return Boolean(prevOwner) && prevOwner === userCode.toUpperCase();
        } catch {
          return false;
        }
      };
      if (!checkArchiveOwnership()) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền ghi đè gói lưu trữ của tài khoản khác.' }));
        return true;
      }

      const driveReg = readJsonRegistry(DRIVE_REGISTRY_FILE, {});
      const userDrive = driveReg[userCode];
      const scenes = Array.isArray(project.storyboard) ? project.storyboard : [];
      const padSrt = (n) => String(Math.floor(n)).padStart(2, '0');
      const formatSrtTime = (sec) => {
        const s = Math.max(0, Number(sec) || 0);
        const hrs = Math.floor(s / 3600);
        const mins = Math.floor((s % 3600) / 60);
        const secs = Math.floor(s % 60);
        const ms = Math.round((s - Math.floor(s)) * 1000);
        return `${padSrt(hrs)}:${padSrt(mins)}:${padSrt(secs)},${String(ms).padStart(3, '0')}`;
      };

      const srtBlocks = scenes.map((sc, idx) => {
        const start = Number(sc.startSec ?? sc.startTime ?? idx * 8);
        const end = Number(sc.endSec ?? sc.endTime ?? start + 8);
        const text = String(sc.voiceover || sc.dialogue || sc.visualPrompt || sc.visualNotes || sc.headline || `Phân cảnh ${idx + 1}`).trim();
        return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}`;
      });

      const plainArchive = {
        projectId: safeId,
        ownerUserCode: userCode,
        title: String(project.title || safeId),
        format: project.platformFormat || project.videoGenre || project.templateId || project.format || 'youtube',
        aspectRatio: project.aspectRatio || '16:9',
        syncedAt: new Date().toISOString(),
        driveEmail: userDrive?.email || body.driveEmail || '',
        externalFolderUrl: '',
        thumbnailUrl: project.thumbnailUrl || '',
        hasCustomAudio: Boolean(project.customAudioUrl),
        sceneCount: scenes.length,
        srtContent: srtBlocks.join('\n\n'),
        storyboard: scenes.map((sc, idx) => ({
          sceneNumber: sc.sceneNumber || idx + 1,
          startTime: Number(sc.startSec ?? sc.startTime ?? idx * 8),
          endTime: Number(sc.endSec ?? sc.endTime ?? (idx + 1) * 8),
          dialogue: sc.voiceover || sc.dialogue || '',
          visualNotes: sc.visualPrompt || sc.visualNotes || sc.headline || '',
          imageUrl: sc.imageUrl || '',
        })),
      };

      // Thử upload thật lên Google Drive API v3 khi tài khoản đã cấp quyền OAuth drive.file/drive
      let isCloudDriveSynced = false;
      let googleDriveFileId = '';
      let externalFolderUrl = '';
      let cloudSyncNote = '';
      const driveTokenCheck = await resolveValidGoogleOAuthToken(userCode, 'drive');
      if (driveTokenCheck.ok) {
        const uploadRes = await uploadJsonToGoogleDriveV3(
          driveTokenCheck.accessToken,
          `${safeId}_synapes_backup.json`,
          JSON.stringify(plainArchive, null, 2),
          { folderUrl: userDrive?.folderUrl || '', safeOutboundFetch }
        );
        if (uploadRes.ok) {
          isCloudDriveSynced = true;
          googleDriveFileId = uploadRes.fileId;
          externalFolderUrl = uploadRes.webViewLink;
        } else {
          cloudSyncNote = uploadRes.error;
        }
      } else {
        cloudSyncNote = driveTokenCheck.reason;
      }

      const storageMode = isCloudDriveSynced ? 'google_drive_api_v3' : 'local_server_json_encrypted';
      plainArchive.storageMode = storageMode;
      plainArchive.externalFolderUrl = externalFolderUrl;
      if (googleDriveFileId) plainArchive.googleDriveFileId = googleDriveFileId;

      const encryptedEnvelope = {
        projectId: safeId,
        ownerUserCode: userCode,
        storageMode,
        encrypted: true,
        algorithm: 'aes-256-gcm',
        syncedAt: plainArchive.syncedAt,
        encryptedPayload: encryptSecretAes256Gcm(JSON.stringify(plainArchive)),
      };
      const writeAllowed = await withFileLock(archiveFilePath, () => {
        if (!checkArchiveOwnership()) return false;
        writeJsonAtomic(archiveFilePath, encryptedEnvelope);
        return true;
      });
      if (!writeAllowed) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền ghi đè gói lưu trữ của tài khoản khác.' }));
        return true;
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          storageMode,
          isCloudDriveSynced,
          encryptedAtRest: true,
          googleDriveFileId: googleDriveFileId || undefined,
          cloudSyncNote: !isCloudDriveSynced ? cloudSyncNote : undefined,
          archiveUrl: `/api/drive/archive/${encodeURIComponent(safeId)}`,
          externalFolderUrl,
          syncedAt: plainArchive.syncedAt,
          archive: plainArchive,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl.startsWith('/api/drive/archive/') && req.method === 'GET') {
    try {
      const auth = requireUserAuth(req, res, '', rawUrl);
      if (!auth) return true;

      const rawSegment = cleanUrl.slice('/api/drive/archive/'.length);
      let decodedSegment = rawSegment;
      try {
        decodedSegment = decodeURIComponent(rawSegment);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'INVALID_ARCHIVE_ID', error: 'Mã Archive URL không hợp lệ.' }));
        return true;
      }
      if (!decodedSegment || decodedSegment.includes('..') || decodedSegment.includes('/') || decodedSegment.includes('\\') || decodedSegment.includes('\0')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'PATH_TRAVERSAL_BLOCKED', error: 'Từ chối truy vấn chứa ký tự điều hướng đường dẫn bất hợp pháp.' }));
        return true;
      }

      const safeId = decodedSegment.replace(/[^a-zA-Z0-9_-]/g, '');
      const baseDir = path.resolve(DRIVE_ARCHIVES_DIR);
      const archivePath = path.resolve(baseDir, `${safeId}.json`);
      if (!archivePath.startsWith(baseDir + path.sep) || !safeId || !fs.existsSync(archivePath)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không tìm thấy gói lưu trữ cho dự án này.' }));
        return true;
      }
      const rawRecord = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      if (!rawRecord.ownerUserCode || String(rawRecord.ownerUserCode).toUpperCase() !== auth.userCode) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền truy cập gói lưu trữ của tài khoản khác.' }));
        return true;
      }

      let archive = rawRecord;
      if (rawRecord.encrypted && rawRecord.encryptedPayload) {
        const decryptedText = decryptSecretAes256Gcm(rawRecord.encryptedPayload);
        if (!decryptedText) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Không giải mã được bản lưu trữ AES-256-GCM.' }));
          return true;
        }
        archive = JSON.parse(decryptedText);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          encryptedAtRest: Boolean(rawRecord.encrypted),
          storageMode: rawRecord.storageMode || archive.storageMode || 'local_server_json_encrypted',
          archive,
        })
      );
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // PERSISTENT SCHEDULED PUBLISH QUEUE (/api/schedule/jobs) — PER-USER ISOLATED
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/schedule/jobs' && (req.method === 'GET' || req.method === 'POST' || req.method === 'DELETE')) {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    const userCode = auth.userCode;
    const SCHEDULE_JOBS_FILE = path.join(effectiveDataDir, 'scheduled_jobs.json');

    try {
      if (req.method === 'GET') {
        const reg = readJsonRegistry(SCHEDULE_JOBS_FILE, {});
        const jobs = Array.isArray(reg[userCode]) ? reg[userCode] : [];
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, jobs }));
        return true;
      }

      if (req.method === 'POST') {
        const body = (await readJsonBody(req)) || {};
        const projectId = String(body.projectId || '').trim().slice(0, 80);
        const title = String(body.title || '').trim().slice(0, 180);
        const scheduledAtIso = String(body.scheduledAtIso || '').trim();
        const platforms = Array.isArray(body.platforms)
          ? body.platforms.map((p) => String(p || '').toLowerCase()).filter((p) => ['youtube', 'tiktok', 'facebook', 'instagram', 'threads'].includes(p))
          : ['youtube'];
        if (!projectId || !scheduledAtIso || Number.isNaN(Date.parse(scheduledAtIso))) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Thiếu projectId hoặc thời điểm hẹn giờ ISO hợp lệ.' }));
          return true;
        }
        const jobId = String(body.id || `sched_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`).replace(/[^a-zA-Z0-9_-]/g, '');
        const entry = {
          id: jobId,
          ownerUserCode: userCode,
          projectId,
          title: title || projectId,
          description: String(body.description || title || projectId).trim().slice(0, 5000),
          tags: Array.isArray(body.tags)
            ? body.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 15)
            : [],
          privacyStatus: ['public', 'unlisted', 'private'].includes(String(body.privacyStatus || '').trim().toLowerCase())
            ? String(body.privacyStatus).trim().toLowerCase()
            : 'public',
          platforms: platforms.length > 0 ? platforms : ['youtube'],
          scheduledAtIso: new Date(Date.parse(scheduledAtIso)).toISOString(),
          savedVideoJobId: String(body.savedVideoJobId || '').trim().slice(0, 80),
          videoUrl: String(body.videoUrl || '').trim().slice(0, 600),
          status: 'scheduled',
          updatedAt: new Date().toISOString(),
        };
        const updatedJobs = await withFileLock(SCHEDULE_JOBS_FILE, () => {
          const reg = readJsonRegistry(SCHEDULE_JOBS_FILE, {});
          const list = Array.isArray(reg[userCode]) ? reg[userCode] : [];
          const idx = list.findIndex((j) => j.id === jobId || j.projectId === projectId);
          if (idx >= 0) list[idx] = entry;
          else list.push(entry);
          reg[userCode] = list.slice(-200);
          writeJsonRegistry(SCHEDULE_JOBS_FILE, reg);
          return reg[userCode];
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, job: entry, jobs: updatedJobs }));
        return true;
      }

      if (req.method === 'DELETE') {
        const parsed = new URL(rawUrl, 'http://localhost');
        const targetId = String(parsed.searchParams.get('id') || '').trim();
        if (!targetId) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Thiếu id lịch phát sóng cần xóa.' }));
          return true;
        }
        const result = await withFileLock(SCHEDULE_JOBS_FILE, () => {
          const reg = readJsonRegistry(SCHEDULE_JOBS_FILE, {});
          const list = Array.isArray(reg[userCode]) ? reg[userCode] : [];
          const next = list.filter((j) => j.id !== targetId);
          const removed = next.length !== list.length;
          reg[userCode] = next;
          writeJsonRegistry(SCHEDULE_JOBS_FILE, reg);
          return { removed, jobs: next };
        });
        res.writeHead(result.removed ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: result.removed, jobs: result.jobs }));
        return true;
      }
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  return false;
}

/**
 * Background Scheduler Worker: sweeps `scheduled_jobs.json`, executes due video publishes
 * against YouTube / Facebook / TikTok, and persists per-platform outcomes.
 */
export async function processDueScheduledJobs({
  dataDir,
  CHANNELS_REGISTRY_FILE,
  DRIVE_REGISTRY_FILE,
  readJsonRegistry,
  writeJsonRegistry,
  withFileLock,
  encryptSecretAes256Gcm,
  decryptSecretAes256Gcm,
  resolveAndValidateSafeUrl,
  safeOutboundFetch = fetch,
}) {
  const effectiveDataDir = dataDir || path.resolve(process.cwd(), 'data');
  const scheduleFile = path.join(effectiveDataDir, 'scheduled_jobs.json');
  if (!fs.existsSync(scheduleFile)) {
    return { processedCount: 0, results: [] };
  }

  const nowMs = Date.now();
  const dueJobs = [];

  await withFileLock(scheduleFile, () => {
    const reg = readJsonRegistry(scheduleFile, {});
    let changed = false;
    for (const [uCode, list] of Object.entries(reg)) {
      if (!Array.isArray(list)) continue;
      for (const job of list) {
        if (job && job.status === 'scheduled' && Date.parse(job.scheduledAtIso) <= nowMs) {
          job.status = 'publishing';
          job.updatedAt = new Date().toISOString();
          dueJobs.push({ userCode: String(job.ownerUserCode || uCode).toUpperCase(), job: { ...job } });
          changed = true;
        }
      }
    }
    if (changed) writeJsonRegistry(scheduleFile, reg);
  });

  if (dueJobs.length === 0) {
    return { processedCount: 0, results: [] };
  }

  const results = [];
  for (const { userCode, job } of dueJobs) {
    const platformOutcomes = [];
    let videoBuffer = null;
    let mimeType = 'video/mp4';
    let mediaErr = '';

    // Resolve saved video binary from savedVideoJobId or videoUrl
    let jobId = String(job.savedVideoJobId || '').trim();
    const rawUrlSource = String(job.videoUrl || '').trim();
    if (!jobId && rawUrlSource.startsWith('/api/render-jobs/saved')) {
      try {
        jobId = String(new URL(rawUrlSource, 'http://localhost').searchParams.get('jobId') || '').trim();
      } catch {
        jobId = '';
      }
    }
    if (jobId) {
      let rec = globalThis.__SYNAPES_RENDER_JOBS instanceof Map ? globalThis.__SYNAPES_RENDER_JOBS.get(jobId) : null;
      if (!rec) {
        const list = readJsonRegistry(path.join(effectiveDataDir, 'render_jobs.json'), []);
        if (Array.isArray(list)) rec = list.find((j) => j && String(j.jobId || '') === jobId) || null;
      }
      if (rec && (!rec.ownerUserCode || String(rec.ownerUserCode).toUpperCase() === userCode)) {
        if (rec.savedFilePath) {
          const videosRoot = path.resolve(effectiveDataDir, 'rendered_videos');
          const resolvedPath = path.resolve(String(rec.savedFilePath));
          const rel = path.relative(videosRoot, resolvedPath);
          if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(resolvedPath)) {
            videoBuffer = fs.readFileSync(resolvedPath);
            mimeType = String(rec.savedContentType || 'video/mp4');
          }
        }
      }
    } else if (/^https:\/\//i.test(rawUrlSource)) {
      try {
        if (typeof resolveAndValidateSafeUrl !== 'function' || (await resolveAndValidateSafeUrl(rawUrlSource)).ok) {
          const vidRes = await safeOutboundFetch(rawUrlSource, { method: 'GET', timeoutMs: 30000 });
          if (vidRes.ok) {
            videoBuffer = Buffer.from(await vidRes.arrayBuffer());
            mimeType = String(vidRes.headers?.get?.('content-type') || 'video/mp4').split(';')[0];
          }
        }
      } catch (err) {
        mediaErr = String(err?.message || err);
      }
    }

    if (!videoBuffer || videoBuffer.length < 256) {
      mediaErr = mediaErr || 'Thiếu tệp video hợp lệ (savedVideoJobId hoặc videoUrl) để tự động xuất bản theo lịch.';
      await withFileLock(scheduleFile, () => {
        const reg = readJsonRegistry(scheduleFile, {});
        const list = Array.isArray(reg[userCode]) ? reg[userCode] : [];
        const target = list.find((j) => j && j.id === job.id);
        if (target) {
          target.status = 'failed';
          target.lastError = mediaErr;
          target.updatedAt = new Date().toISOString();
          writeJsonRegistry(scheduleFile, reg);
        }
      });
      results.push({ id: job.id, userCode, status: 'failed', error: mediaErr });
      continue;
    }

    const targets = Array.isArray(job.platforms) ? job.platforms : ['youtube'];
    for (const pf of targets) {
      if (pf === 'youtube') {
        const tokRes = await resolveValidGoogleOAuthTokenForUser({
          userCode,
          platform: 'youtube',
          CHANNELS_REGISTRY_FILE,
          DRIVE_REGISTRY_FILE,
          readJsonRegistry,
          writeJsonRegistry,
          withFileLock,
          encryptSecretAes256Gcm,
          decryptSecretAes256Gcm,
          safeOutboundFetch,
        });
        if (!tokRes.ok) {
          platformOutcomes.push({ platform: 'youtube', ok: false, error: tokRes.reason });
          continue;
        }
        try {
          const initRes = await safeOutboundFetch(
            'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${tokRes.accessToken}`,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Length': String(videoBuffer.length),
                'X-Upload-Content-Type': mimeType,
              },
              body: JSON.stringify({
                snippet: {
                  title: String(job.title || 'SYNAPES Video').slice(0, 100),
                  description: String(job.description || job.title || 'Xuất bản tự động theo lịch').slice(0, 5000),
                  tags: Array.isArray(job.tags) ? job.tags : [],
                  categoryId: '22',
                },
                status: { privacyStatus: job.privacyStatus || 'public' },
              }),
              timeoutMs: 20000,
            }
          );
          const loc = initRes.headers?.get?.('location');
          if (!initRes.ok || !loc) {
            platformOutcomes.push({ platform: 'youtube', ok: false, error: `YouTube Init HTTP ${initRes.status}` });
            continue;
          }
          const putRes = await safeOutboundFetch(loc, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${tokRes.accessToken}`,
              'Content-Type': mimeType,
              'Content-Length': String(videoBuffer.length),
            },
            body: videoBuffer,
            timeoutMs: 60000,
          });
          const putData = await putRes.json().catch(() => ({}));
          if (putRes.ok && putData?.id) {
            platformOutcomes.push({ platform: 'youtube', ok: true, videoId: String(putData.id) });
          } else {
            platformOutcomes.push({ platform: 'youtube', ok: false, error: `YouTube Upload HTTP ${putRes.status}` });
          }
        } catch (err) {
          platformOutcomes.push({ platform: 'youtube', ok: false, error: String(err?.message || err) });
        }
      } else if (pf === 'facebook') {
        const channelsReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        const fbRec = channelsReg[userCode]?.facebook;
        const accessToken = fbRec?.encryptedOAuthToken ? decryptSecretAes256Gcm(fbRec.encryptedOAuthToken) : '';
        const pageId = String(fbRec?.channelId || 'me').trim();
        if (!accessToken || fbRec?.status !== 'connected') {
          platformOutcomes.push({ platform: 'facebook', ok: false, error: 'Chưa kết nối Facebook Page Token.' });
          continue;
        }
        try {
          const form = new FormData();
          form.append('title', String(job.title || 'SYNAPES Video').slice(0, 255));
          form.append('description', String(job.description || job.title || '').slice(0, 5000));
          form.append('source', new Blob([videoBuffer], { type: mimeType }), 'synapes_scheduled.mp4');
          const proof = buildMetaAppSecretProof(accessToken, process.env.META_APP_SECRET || '');
          const qs = proof ? `?appsecret_proof=${encodeURIComponent(proof)}` : '';
          const fbRes = await safeOutboundFetch(
            `https://graph-video.facebook.com/v21.0/${encodeURIComponent(pageId)}/videos${qs}`,
            { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: form, timeoutMs: 60000 }
          );
          const fbData = await fbRes.json().catch(() => ({}));
          platformOutcomes.push(
            fbRes.ok && fbData?.id
              ? { platform: 'facebook', ok: true, videoId: String(fbData.id) }
              : { platform: 'facebook', ok: false, error: extractMetaErrorMessage(fbData, fbRes.status) }
          );
        } catch (err) {
          platformOutcomes.push({ platform: 'facebook', ok: false, error: String(err?.message || err) });
        }
      } else if (pf === 'tiktok') {
        const channelsReg = readJsonRegistry(CHANNELS_REGISTRY_FILE, {});
        const ttRec = channelsReg[userCode]?.tiktok;
        let accessToken = ttRec?.encryptedOAuthToken ? decryptSecretAes256Gcm(ttRec.encryptedOAuthToken) : '';
        if (!accessToken || ttRec?.status !== 'connected') {
          platformOutcomes.push({ platform: 'tiktok', ok: false, error: 'Chưa kết nối TikTok OAuth Token.' });
          continue;
        }
        try {
          const callInit = (tok) =>
            safeOutboundFetch('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/', {
              method: 'POST',
              headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json; charset=UTF-8' },
              body: JSON.stringify({
                source_info: {
                  source: 'FILE_UPLOAD',
                  video_size: videoBuffer.length,
                  chunk_size: videoBuffer.length,
                  total_chunk_count: 1,
                },
              }),
              timeoutMs: 25000,
            });
          let initRes = await callInit(accessToken);
          let initData = await initRes.json().catch(() => ({}));
          let ttErr = String(initData?.error?.code || '').trim().toLowerCase();
          if ((initRes.status === 401 || ttErr === 'access_token_invalid') && ttRec?.encryptedRefreshToken) {
            const cKey = String(process.env.TIKTOK_CLIENT_KEY || ttRec.oauthClientKey || '').trim();
            const cSec = String(
              process.env.TIKTOK_CLIENT_SECRET ||
                (ttRec.encryptedClientSecret ? decryptSecretAes256Gcm(ttRec.encryptedClientSecret) : '')
            ).trim();
            if (cKey && cSec) {
              const ref = await refreshTikTokOAuthAccessToken({
                refreshToken: decryptSecretAes256Gcm(ttRec.encryptedRefreshToken),
                clientKey: cKey,
                clientSecret: cSec,
                fetchFn: safeOutboundFetch,
              });
              if (ref.ok && ref.access_token) {
                accessToken = ref.access_token;
                initRes = await callInit(accessToken);
                initData = await initRes.json().catch(() => ({}));
                ttErr = String(initData?.error?.code || '').trim().toLowerCase();
              }
            }
          }
          const uploadUrl = String(initData?.data?.upload_url || '').trim();
          const publishId = String(initData?.data?.publish_id || '').trim();
          if (!initRes.ok || (ttErr && ttErr !== 'ok') || !uploadUrl || !publishId) {
            platformOutcomes.push({
              platform: 'tiktok',
              ok: false,
              error: extractTikTokErrorMessage(initData, initRes.status),
            });
            continue;
          }
          const putRes = await safeOutboundFetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Range': `bytes 0-${videoBuffer.length - 1}/${videoBuffer.length}`,
              'Content-Length': String(videoBuffer.length),
            },
            body: videoBuffer,
            timeoutMs: 60000,
          });
          platformOutcomes.push(
            putRes.ok
              ? { platform: 'tiktok', ok: true, publishId }
              : { platform: 'tiktok', ok: false, error: `TikTok PUT HTTP ${putRes.status}` }
          );
        } catch (err) {
          platformOutcomes.push({ platform: 'tiktok', ok: false, error: String(err?.message || err) });
        }
      } else {
        platformOutcomes.push({
          platform: pf,
          ok: false,
          error: `${String(pf).toUpperCase()} chưa hỗ trợ xuất bản tự động qua API.`,
        });
      }
    }

    const anySuccess = platformOutcomes.some((o) => o.ok);
    const failedErrs = platformOutcomes.filter((o) => !o.ok).map((o) => `${o.platform}: ${o.error}`).join('; ');
    await withFileLock(scheduleFile, () => {
      const reg = readJsonRegistry(scheduleFile, {});
      const list = Array.isArray(reg[userCode]) ? reg[userCode] : [];
      const target = list.find((j) => j && j.id === job.id);
      if (target) {
        target.status = anySuccess ? 'published' : 'failed';
        target.publishResults = platformOutcomes;
        target.publishedAt = anySuccess ? new Date().toISOString() : undefined;
        target.lastError = failedErrs || '';
        target.updatedAt = new Date().toISOString();
        writeJsonRegistry(scheduleFile, reg);
      }
    });
    results.push({ id: job.id, userCode, status: anySuccess ? 'published' : 'failed', platformOutcomes });
  }

  return { processedCount: dueJobs.length, results };
}
