import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

let pgPool = null;
let pgInitialized = false;
let pgInitPromise = null;
let pgDataDir = path.resolve(process.cwd(), 'data');

const SYNCED_FILE_ALLOWLIST = new Set([
  'social_channels_registry.json',
  'drive_connection_registry.json',
  'auth_directory.json',
  'runtime_sync_state.json',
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
  pgPool = new Pool({
    connectionString: connStr,
    max: 4,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 8000,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  });
  pgPool.on('error', (err) => {
    console.warn('[SYNAPES PG Vault] Pool warning:', err?.message || err);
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
      console.log(`[SYNAPES PG Vault] Connected PostgreSQL & hydrated ${hydratedCount} persisted state files.`);
      return { enabled: true, hydratedCount };
    } catch (err) {
      console.warn('[SYNAPES PG Vault] Falling back to local disk:', err?.message || err);
      return { enabled: false, hydratedCount: 0, error: String(err?.message || err) };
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

  const runUpsert = async () => {
    if (!pgInitialized) {
      await initPgVaultAndHydrateDataDir(pgDataDir);
    }
    await pool.query(
      `INSERT INTO synapes_kv_store (key, value_json, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [key, String(jsonText ?? '')]
    );
  };

  void runUpsert().catch((err) => {
    console.warn(`[SYNAPES PG Vault] Mirror failed for ${key}:`, err?.message || err);
  });
}

export function getPgVaultStatus() {
  return {
    configured: isPgEnabled(),
    initialized: pgInitialized,
    dataDir: pgDataDir,
  };
}
