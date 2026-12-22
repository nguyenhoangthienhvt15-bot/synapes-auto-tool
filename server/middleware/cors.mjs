/**
 * Centralized CORS policy helpers for Synapes Backend API & Media Proxies.
 */

function normalizeOrigin(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(clean);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : '';
  } catch {
    return '';
  }
}

export function buildAllowedOriginSet() {
  const platformSelfOrigins = [
    process.env.RENDER_EXTERNAL_URL,
    process.env.PUBLIC_APP_URL,
    process.env.SPACE_HOST ? `https://${String(process.env.SPACE_HOST).trim()}` : '',
    process.env.KOYEB_PUBLIC_DOMAIN ? `https://${String(process.env.KOYEB_PUBLIC_DOMAIN).trim()}` : '',
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${String(process.env.RAILWAY_PUBLIC_DOMAIN).trim()}` : '',
    process.env.FLY_APP_NAME ? `https://${String(process.env.FLY_APP_NAME).trim()}.fly.dev` : '',
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  const defaultAllowedOrigins = [
    'https://synapes-auto-tool-web-service.onrender.com',
    ...platformSelfOrigins,
    ...(process.env.NODE_ENV !== 'production'
      ? [
          'http://localhost:5173',
          'http://localhost:3000',
          'http://localhost:10000',
          'http://127.0.0.1:5173',
          'http://127.0.0.1:3000',
          'http://127.0.0.1:10000',
        ]
      : []),
  ];
  const envAllowedOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => normalizeOrigin(s) || s.trim())
    .filter(Boolean);
  return new Set([...defaultAllowedOrigins, ...envAllowedOrigins]);
}

export function applyCorsHeaders(req, res, allowedOriginSet = buildAllowedOriginSet()) {
  const origin = String(req?.headers?.origin || '').trim();
  const isAllowedOrigin = Boolean(origin && allowedOriginSet.has(origin));
  if (isAllowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Synapes-Auth-Token, X-Requested-With, X-Synapes-Sync-Secret'
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Origin not allowed by CORS policy.' }));
      return { handled: true, allowedOriginSet };
    }
    res.writeHead(204);
    res.end();
    return { handled: true, allowedOriginSet };
  }

  const isStateChangingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
    String(req.method || 'GET').toUpperCase()
  );
  if (isStateChangingMethod && origin && !isAllowedOrigin) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        success: false,
        code: 'CSRF_ORIGIN_BLOCKED',
        error: 'Origin not allowed by CORS/CSRF policy.',
      })
    );
    return { handled: true, allowedOriginSet };
  }

  return { handled: false, allowedOriginSet };
}

export function getProxyCorsHeaders(req, allowedOriginSet = buildAllowedOriginSet()) {
  const origin = String(req?.headers?.origin || '').trim();
  if (origin && allowedOriginSet.has(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    };
  }
  return { Vary: 'Origin' };
}
