import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'synapes_session';

export function constantTimeVerify(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const bufProvided = crypto.createHash('sha256').update(String(provided)).digest();
  const bufExpected = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(bufProvided, bufExpected);
}

export function hashPasswordScrypt(plainPassword) {
  const passNorm = String(plainPassword || '').trim();
  if (!passNorm) throw new Error('EMPTY_PASSWORD');
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derivedHex = crypto.scryptSync(passNorm, Buffer.from(saltHex, 'hex'), 64).toString('hex');
  return `scrypt$v1$${saltHex}$${derivedHex}`;
}

export function computeLegacySha256Internal(code, plainPassword) {
  const codeNorm = String(code || '').trim().toUpperCase();
  const passNorm = String(plainPassword || '').trim();
  const digest = crypto
    .createHash('sha256')
    .update(`SYNAPES_BCRYPT_V2::${codeNorm}::${passNorm}::PRIVATE_KEY_SALT`)
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();
  return `BCRYPT$${digest}`;
}

export function computeServerPasswordHash(code, plainPassword) {
  const passNorm = String(plainPassword || '').trim();
  if (!passNorm) throw new Error('EMPTY_PASSWORD');
  if (/^(?:BCRYPT|scrypt)\$/i.test(passNorm)) {
    throw new Error('PASS_THE_HASH_REJECTED: Cannot supply precomputed password hash as password.');
  }
  return hashPasswordScrypt(passNorm);
}

export function verifyServerPasswordHash(code, plainInput, storedHash, storedHashUpper = null) {
  const passNorm = String(plainInput || '').trim();
  const target = String(storedHash || '').trim();
  if (!passNorm || !target) return { valid: false, needsRehash: false };
  if (/^(?:BCRYPT|scrypt)\$/i.test(passNorm)) {
    return { valid: false, needsRehash: false, rejectedHashInput: true };
  }

  if (target.startsWith('scrypt$v1$')) {
    const parts = target.split('$');
    if (parts.length !== 4) return { valid: false, needsRehash: false };
    const [, , saltHex, expectedHex] = parts;
    if (!/^[a-f0-9]{32}$/i.test(saltHex) || !/^[a-f0-9]{128}$/i.test(expectedHex)) {
      return { valid: false, needsRehash: false };
    }
    try {
      const derived = crypto.scryptSync(passNorm, Buffer.from(saltHex, 'hex'), 64);
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (derived.length === expectedBuf.length && crypto.timingSafeEqual(derived, expectedBuf)) {
        return { valid: true, needsRehash: false };
      }
      if (storedHashUpper && typeof storedHashUpper === 'string' && storedHashUpper.startsWith('scrypt$v1$')) {
        const upperRes = verifyServerPasswordHash(code, passNorm.toUpperCase(), storedHashUpper, null);
        if (upperRes.valid) return { valid: true, needsRehash: false };
      }
    } catch {
      return { valid: false, needsRehash: false };
    }
    return { valid: false, needsRehash: false };
  }

  if (/^BCRYPT\$[A-F0-9]{16,64}$/i.test(target)) {
    const legacyExact = computeLegacySha256Internal(code, passNorm);
    if (constantTimeVerify(legacyExact, target.toUpperCase())) {
      return { valid: true, needsRehash: true };
    }
    if (storedHashUpper) {
      const legacyUpper = computeLegacySha256Internal(code, passNorm.toUpperCase());
      if (constantTimeVerify(legacyUpper, String(storedHashUpper).toUpperCase())) {
        return { valid: true, needsRehash: true };
      }
    }
  }

  return { valid: false, needsRehash: false };
}

export function parseCookies(cookieHeader) {
  const out = {};
  const raw = String(cookieHeader || '');
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function buildSessionCookieHeader(token, req, maxAgeSec = 7 * 24 * 60 * 60) {
  const safeTok = encodeURIComponent(String(token || '').trim());
  const isHttpsProto =
    process.env.NODE_ENV === 'production' ||
    String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase().includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${safeTok}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(Number(maxAgeSec) || 0))}`,
  ];
  if (isHttpsProto) attrs.push('Secure');
  return attrs.join('; ');
}
