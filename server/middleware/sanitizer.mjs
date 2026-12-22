/**
 * Recursive JSON payload sanitizer against prototype pollution and HTML/XSS injection.
 */

export function sanitizePayloadValue(val, depth = 0) {
  if (depth > 8) return undefined;
  if (typeof val === 'string') {
    if (/^data:image\/(png|webp|jpeg);base64,/i.test(val)) {
      return val.slice(0, 16000000);
    }
    // Strip ASCII control characters (except \t, \n, \r) that obscure protocol schemes,
    // and decode numeric HTML entities used to smuggle javascript:/vbscript:/data:text/html.
    const decodeNumericEntities = (str) =>
      str
        .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
          const code = Number.parseInt(hex, 16);
          return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
        })
        .replace(/&#(\d+);?/g, (_, dec) => {
          const code = Number.parseInt(dec, 10);
          return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
        });

    const stripCtlAndSpace = (str) => {
      let out = '';
      for (let i = 0; i < str.length; i++) {
        if (str.charCodeAt(i) > 32) out += str[i];
      }
      return out;
    };

    const cleaned = val
      .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
      .replace(/<\s*(iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(iframe|object|embed|svg|math|meta|base|link)[^>]*\/?>/gi, '')
      .replace(/(^|[\s"'</])(on[a-z]+|srcdoc)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '$1')
      .replace(/\b(?:javascript|vbscript)\s*:/gi, '');

    const decodedCheck = stripCtlAndSpace(decodeNumericEntities(cleaned));
    const neutralized =
      /(?:javascript|vbscript):|data:text\/html/i.test(decodedCheck)
        ? cleaned
            .replace(/data\s*:\s*text\s*\/\s*html/gi, 'data:blocked')
            .replace(/(?:j[\s]*(?:&#x61;|&#97;|a)[\s]*(?:&#x76;|&#118;|v)|v[\s]*b[\s]*s)[^:]{0,30}:/gi, 'blocked:')
        : cleaned;
    return neutralized.slice(0, 120000);
  }
  if (typeof val === 'number' || typeof val === 'boolean' || val === null) return val;
  if (Array.isArray(val)) return val.slice(0, 200).map((item) => sanitizePayloadValue(item, depth + 1));
  if (typeof val === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = sanitizePayloadValue(v, depth + 1);
    }
    return clean;
  }
  return undefined;
}
