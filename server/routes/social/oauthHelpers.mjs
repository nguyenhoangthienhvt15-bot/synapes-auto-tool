import crypto from 'node:crypto';

export const GOOGLE_OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

export const GOOGLE_OAUTH_SCOPES = {
  youtube: [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
  ],
  drive: [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
  ],
};

export const FACEBOOK_STANDARD_SCOPES = ['public_profile'];
export const FACEBOOK_PAGE_PUBLISH_SCOPES = [
  'public_profile',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
];
export const FACEBOOK_OAUTH_SCOPES = process.env.META_OAUTH_SCOPES
  ? String(process.env.META_OAUTH_SCOPES)
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  : FACEBOOK_STANDARD_SCOPES;

export const TIKTOK_BASIC_SCOPES = ['user.info.basic'];
export const TIKTOK_UPLOAD_SCOPES = ['user.info.basic', 'video.upload'];
export const TIKTOK_FULL_PUBLISH_SCOPES = ['user.info.basic', 'video.upload', 'video.publish'];
export const TIKTOK_HAS_EXPLICIT_SCOPES = Boolean(String(process.env.TIKTOK_OAUTH_SCOPES || '').trim());
export const TIKTOK_OAUTH_SCOPES = TIKTOK_HAS_EXPLICIT_SCOPES
  ? String(process.env.TIKTOK_OAUTH_SCOPES)
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  : TIKTOK_FULL_PUBLISH_SCOPES;

export function pruneOAuthStateCaches(googleOAuthPendingStates, usedOAuthStateNonces, oauthFlowResults) {
  const now = Date.now();
  for (const [k, v] of googleOAuthPendingStates.entries()) {
    if (!v || now - Number(v.createdAt || 0) > GOOGLE_OAUTH_STATE_TTL_MS) {
      googleOAuthPendingStates.delete(k);
    }
  }
  while (googleOAuthPendingStates.size > 500) {
    const oldest = googleOAuthPendingStates.keys().next().value;
    if (oldest !== undefined) googleOAuthPendingStates.delete(oldest);
    else break;
  }
  for (const [k, exp] of usedOAuthStateNonces.entries()) {
    if (now > Number(exp || 0)) usedOAuthStateNonces.delete(k);
  }
  while (usedOAuthStateNonces.size > 2000) {
    const oldest = usedOAuthStateNonces.keys().next().value;
    if (oldest !== undefined) usedOAuthStateNonces.delete(oldest);
    else break;
  }
  for (const [k, v] of oauthFlowResults.entries()) {
    if (!v || now - Number(v.createdAt || 0) > GOOGLE_OAUTH_STATE_TTL_MS) {
      oauthFlowResults.delete(k);
    }
  }
  while (oauthFlowResults.size > 1000) {
    const oldest = oauthFlowResults.keys().next().value;
    if (oldest !== undefined) oauthFlowResults.delete(oldest);
    else break;
  }
}

export function resolveRequestOrigin(req) {
  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
  const rawProto = trustProxy
    ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
    : '';
  const proto = rawProto === 'https' || rawProto === 'http'
    ? rawProto
    : (req.socket?.encrypted ? 'https' : 'http');
  const rawHost = (
    trustProxy
      ? String(req.headers['x-forwarded-host'] || req.headers.host || '')
      : String(req.headers.host || '')
  ).split(',')[0].trim();
  if (!rawHost || !/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(rawHost)) {
    return 'http://localhost:10000';
  }
  return `${proto}://${rawHost}`;
}

export function resolveBrowserOrigin(req, fallbackOrigin) {
  const hdrOrigin = String(req?.headers?.origin || '').trim();
  if (/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(hdrOrigin)) {
    return hdrOrigin;
  }
  return fallbackOrigin;
}

export function extractTikTokTokenPayload(tokenJson) {
  if (!tokenJson || typeof tokenJson !== 'object') return {};
  if (tokenJson.access_token) return tokenJson;
  if (tokenJson.data && typeof tokenJson.data === 'object' && tokenJson.data.access_token) {
    return tokenJson.data;
  }
  return tokenJson;
}

export function extractTikTokErrorMessage(json, httpStatus = 400) {
  if (!json || typeof json !== 'object') return `HTTP ${httpStatus}`;
  const desc = typeof json.error_description === 'string' ? json.error_description.trim() : '';
  const errObj = json.error && typeof json.error === 'object' ? json.error : null;
  const errStr = typeof json.error === 'string' ? json.error.trim() : '';
  const msg = String(
    desc ||
      errObj?.message ||
      errObj?.error_description ||
      json.message ||
      errObj?.code ||
      errStr ||
      json.code ||
      `HTTP ${httpStatus}`
  ).trim();
  const logId = String(json.log_id || errObj?.log_id || '').trim();
  return logId ? `${msg} (log_id: ${logId})` : msg;
}

export function extractMetaErrorMessage(json, httpStatus = 400) {
  if (!json || typeof json !== 'object') return `HTTP ${httpStatus}`;
  const errObj = json.error && typeof json.error === 'object' ? json.error : null;
  const msg = String(
    errObj?.error_user_msg ||
      errObj?.message ||
      (typeof json.error === 'string' ? json.error : '') ||
      json.message ||
      `HTTP ${httpStatus}`
  ).trim();
  const codePart = errObj?.code ? ` [code ${errObj.code}${errObj.error_subcode ? `/${errObj.error_subcode}` : ''}]` : '';
  return `${msg}${codePart}`;
}

export function buildMetaAppSecretProof(accessToken, appSecret) {
  const tok = String(accessToken || '').trim();
  const sec = String(appSecret || '').trim();
  if (!tok || !sec) return '';
  return crypto.createHmac('sha256', sec).update(tok).digest('hex');
}
