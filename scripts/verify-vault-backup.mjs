import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { writeJsonAtomic } from '../server/atomicFileStore.mjs';
import { resolveVaultKeyForFile, getPgVaultStatus } from '../server/dbVaultStore.mjs';

/**
 * Self-contained verification of Atomic JSON Persistence & PostgreSQL KV Vault routing.
 */
async function main() {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapes-vault-verify-'));
  try {
    const allowedFile = path.join(tmpDataDir, 'auth_directory.json');
    const nestedProfile = path.join(tmpDataDir, 'user_profiles', 'SNP_VERIFY.json');
    const outsideFile = path.resolve(tmpDataDir, '..', 'outside.json');

    assert.equal(resolveVaultKeyForFile(allowedFile, tmpDataDir), 'auth_directory.json');
    assert.equal(resolveVaultKeyForFile(nestedProfile, tmpDataDir), 'user_profiles/SNP_VERIFY.json');
    assert.equal(resolveVaultKeyForFile(outsideFile, tmpDataDir), null);

    const samplePayload = { verifiedAt: new Date().toISOString(), status: 'ok', count: 2 };
    writeJsonAtomic(nestedProfile, samplePayload);
    const readBack = JSON.parse(fs.readFileSync(nestedProfile, 'utf8'));
    assert.deepEqual(readBack, samplePayload);

    const pgStatus = getPgVaultStatus();
    console.log(
      JSON.stringify({
        ok: true,
        atomicRoundTrip: true,
        vaultKeyRouting: true,
        storageMode: pgStatus.storageMode,
        pgConfigured: pgStatus.configured,
      })
    );
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
