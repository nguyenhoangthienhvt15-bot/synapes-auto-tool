// Zero-Trust AES-GCM 256-bit BYOK Vault (PBKDF2 100,000 iterations)
// Plaintext API keys stay encrypted in chrome.storage.local and never leave the browser unencrypted.

const VAULT_STORAGE_KEY = 'synapes_encrypted_byok_vault_v1';
const PBKDF2_ITERATIONS = 600000;
const LEGACY_PBKDF2_ITERATIONS = 100000;
const MIN_PASSPHRASE_LENGTH = 12;

async function deriveAesKey(passphrase, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function saveEncryptedVault(passphrase, payloadObj) {
  if (!passphrase || String(passphrase).length < MIN_PASSPHRASE_LENGTH) {
    throw new Error('Passphrase must be at least 12 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const encoded = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);

  const record = {
    salt: Array.from(salt),
    iv: Array.from(iv),
    iterations: PBKDF2_ITERATIONS,
    ciphertext: Array.from(new Uint8Array(cipherBuf)),
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [VAULT_STORAGE_KEY]: record });
  return record;
}

export async function unlockEncryptedVault(passphrase) {
  const data = await chrome.storage.local.get(VAULT_STORAGE_KEY);
  const record = data[VAULT_STORAGE_KEY];
  if (!record) return null;

  const salt = new Uint8Array(record.salt);
  const iv = new Uint8Array(record.iv);
  const cipherBytes = new Uint8Array(record.ciphertext);
  const iterations = Number(record.iterations) >= 100000 ? Number(record.iterations) : LEGACY_PBKDF2_ITERATIONS;
  const aesKey = await deriveAesKey(passphrase, salt, iterations);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipherBytes);
  return JSON.parse(new TextDecoder().decode(plainBuf));
}
