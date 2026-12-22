import crypto from 'node:crypto';

/**
 * Emits single-line structured JSON logs for production observability & audit trails.
 */
export function buildStructuredLogEntry(level, event, meta = {}) {
  const safeMeta = meta && typeof meta === 'object' ? meta : {};
  return {
    ts: new Date().toISOString(),
    level: String(level || 'info').toLowerCase(),
    event: String(event || 'studio.event'),
    ...safeMeta,
  };
}

export function logStructured(level, event, meta = {}) {
  const entry = buildStructuredLogEntry(level, event, meta);
  const line = JSON.stringify(entry);
  if (entry.level === 'error') {
    console.error(line);
  } else if (entry.level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
  return entry;
}

export function createRequestId() {
  return crypto.randomBytes(6).toString('hex');
}
