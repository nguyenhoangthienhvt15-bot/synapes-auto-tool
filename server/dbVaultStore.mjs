import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

let pgPool = null;
let pgInitialized = false;
let pgInitPromise = null;
let pgDataDir = path.resolve(process.cwd(), 'data');
let pgHydratedCount = 0;
let pgLastMirrorAt = '';
let pgLastError = '';
const PG_KEY_CHAINS = new Map();
const PG_INFLIGHT_PROMISES = new Set();

const SYNCED_FILE_ALLOWLIST = new Set([
  'social_channels_registry.json',
  'drive_connection_registry.json',
  'auth_directory.json',
  'runtime_sync_state.json',
  'oauth_pending_states.json',
  'scheduled_jobs.json',
  'registrations.json',
  'platform_traffic.json',
  'render_jobs.json',
  'assets_3d_manifests.json',
]);

function isPgEnabled() {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (!url) return false;
  if (process.env.VITEST === 'true' && process.env.SYNAPES_ENABLE_PG_IN_TEST !== 'true') {
    return false;
  }
  return /^postgres(?:ql)?:\/\//i.test(url);
}

function getOrCreatePool() {
  if (pgPool) return pgPool;
  const connStr = String(process.env.DATABASE_URL || '').trim();
  if (!connStr) return null;
  const isLocal = /@(?:localhost|127\.0\.0\.1)(?::|\/)/i.test(connStr);
  const allowSelfSigned = String(process.env.PG_SSL_ALLOW_SELF_SIGNED || '').trim().toLowerCase() === 'true';
  const sslCa = String(process.env.PG_SSL_CA || '').trim();
  const sslConfig = isLocal
    ? undefined
    : {
        rejectUnauthorized: !allowSelfSigned,
        ...(sslCa ? { ca: sslCa.replace(/\\n/g, '\n') } : {}),
      };
  pgPool = new Pool({
    connectionString: connStr,
    max: 4,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 8000,
    ...(sslConfig ? { ssl: sslConfig } : {}),
  });
  pgPool.on('error', (err) => {
    pgLastError = String(err?.message || err);
    console.warn('[SYNAPES PG Vault] Pool warning:', pgLastError);
  });
  return pgPool;
}

export function resolveVaultKeyForFile(filePath, dataDir = pgDataDir) {
  const resolvedFile = path.resolve(String(filePath || ''));
  const resolvedRoot = path.resolve(String(dataDir || pgDataDir));
  const rel = path.relative(resolvedRoot, resolvedFile).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (SYNCED_FILE_ALLOWLIST.has(rel)) return rel;
  if (rel.startsWith('user_profiles/') && rel.endsWith('.json')) return rel;
  if (rel.startsWith('drive_archives/') && rel.endsWith('.json')) return rel;
  return null;
}

export async function initPgVaultAndHydrateDataDir(dataDir) {
  pgDataDir = path.resolve(String(dataDir || path.resolve(process.cwd(), 'data')));
  if (!isPgEnabled()) {
    return { enabled: false, hydratedCount: 0 };
  }
  if (pgInitPromise) return pgInitPromise;

  pgInitPromise = (async () => {
    try {
      const pool = getOrCreatePool();
      if (!pool) return { enabled: false, hydratedCount: 0 };

      await pool.query(`
        CREATE TABLE IF NOT EXISTS synapes_kv_store (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const res = await pool.query('SELECT key, value_json FROM synapes_kv_store');
      let hydratedCount = 0;
      for (const row of res.rows || []) {
        const relKey = String(row?.key || '').trim();
        if (!relKey || relKey.includes('..') || path.isAbsolute(relKey)) continue;
        const targetPath = path.resolve(pgDataDir, relKey);
        const relCheck = path.relative(pgDataDir, targetPath);
        if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, String(row.value_json ?? ''), 'utf8');
        hydratedCount++;
      }
      pgInitialized = true;
      pgHydratedCount = hydratedCount;
      pgLastError = '';
      console.log(`[SYNAPES PG Vault] Connected PostgreSQL & hydrated ${hydratedCount} persisted state files.`);
      return { enabled: true, hydratedCount };
    } catch (err) {
      pgLastError = String(err?.message || err);
      pgInitPromise = null;
      console.warn('[SYNAPES PG Vault] Falling back to local disk:', pgLastError);
      return { enabled: false, hydratedCount: 0, error: pgLastError };
    }
  })();

  return pgInitPromise;
}

export function scheduleMirrorJsonToPgVault(filePath, jsonText) {
  if (!isPgEnabled()) return;
  const key = resolveVaultKeyForFile(filePath, pgDataDir);
  if (!key) return;
  const pool = getOrCreatePool();
  if (!pool) return;

  const payloadText = String(jsonText ?? '');
  const prevChain = PG_KEY_CHAINS.get(key) || Promise.resolve();

  const runUpsertWithRetry = async () => {
    const delays = [0, 300, 900];
    let lastErr = null;
    for (let i = 0; i < delays.length; i += 1) {
      if (delays[i] > 0) {
        await new Promise((r) => setTimeout(r, delays[i]));
      }
      try {
        if (!pgInitialized) {
          await initPgVaultAndHydrateDataDir(pgDataDir);
        }
        await pool.query(
          `INSERT INTO synapes_kv_store (key, value_json, updated_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
          [key, payloadText]
        );
        pgLastMirrorAt = new Date().toISOString();
        pgLastError = '';
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    pgLastError = String(lastErr?.message || lastErr || 'PG mirror error');
    console.warn(`[SYNAPES PG Vault] Mirror failed after retries for ${key}:`, pgLastError);
  };

  const nextTask = prevChain.catch(() => {}).then(runUpsertWithRetry);
  PG_KEY_CHAINS.set(key, nextTask);
  PG_INFLIGHT_PROMISES.add(nextTask);
  void nextTask.finally(() => {
    PG_INFLIGHT_PROMISES.delete(nextTask);
    if (PG_KEY_CHAINS.get(key) === nextTask) {
      PG_KEY_CHAINS.delete(key);
    }
  });
}

export async function flushPgVaultMirrorQueue(timeoutMs = 4500) {
  if (PG_INFLIGHT_PROMISES.size === 0) return { flushed: 0, timedOut: false };
  const snapshot = Array.from(PG_INFLIGHT_PROMISES);
  let timedOut = false;
  await Promise.race([
    Promise.allSettled(snapshot),
    new Promise((resolve) => {
      setTimeout(() => {
        timedOut = true;
        resolve(null);
      }, Math.max(500, timeoutMs));
    }),
  ]);
  return { flushed: snapshot.length, timedOut };
}

export function getPgVaultStatus() {
  const customDataDir = String(process.env.SYNAPES_DATA_DIR || '').trim();
  const hasPersistentDisk = Boolean(customDataDir);
  const pgConfigured = isPgEnabled();
  return {
    configured: pgConfigured,
    initialized: pgInitialized,
    hydratedCount: pgHydratedCount,
    pendingWrites: PG_INFLIGHT_PROMISES.size,
    lastMirrorAt: pgLastMirrorAt,
    lastError: pgLastError,
    hasPersistentDisk,
    safeAcrossRedeploy: Boolean((pgConfigured && pgInitialized) || hasPersistentDisk),
    storageMode: pgConfigured && pgInitialized
      ? 'postgresql_durable_vault'
      : hasPersistentDisk
        ? 'persistent_disk_mount'
        : 'local_ephemeral_fs',
    dataDir: pgDataDir,
  };
}
