const DB_NAME = 'synapes_account_vault_v1';
const DB_VERSION = 1;
const STORE_PROFILES = 'profiles';
const STORE_MEDIA_BLOBS = 'mediaBlobs';

interface StoredIdbProfileRecord {
  userCode: string;
  profile: unknown;
  byteLength: number;
  updatedAt: string;
}

interface StoredIdbMediaRecord {
  key: string;
  userCode: string;
  projectId: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  updatedAt: string;
}

export interface LocalAccountVaultStats {
  supported: boolean;
  userCode: string;
  profileBytes: number;
  localStorageBytes: number;
  cachedVideoCount: number;
  cachedVideoBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

function isIdbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (!isIdbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROFILES)) {
          db.createObjectStore(STORE_PROFILES, { keyPath: 'userCode' });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA_BLOBS)) {
          const mediaStore = db.createObjectStore(STORE_MEDIA_BLOBS, { keyPath: 'key' });
          mediaStore.createIndex('byUserCode', 'userCode', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAccountProfileToIdb(userCode: string, sealedProfile: unknown): Promise<boolean> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  if (!codeClean) return false;
  const db = await openVaultDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROFILES, 'readwrite');
      const store = tx.objectStore(STORE_PROFILES);
      const serializedSize = new Blob([JSON.stringify(sealedProfile ?? {})]).size;
      const rec: StoredIdbProfileRecord = {
        userCode: codeClean,
        profile: sealedProfile,
        byteLength: serializedSize,
        updatedAt: new Date().toISOString(),
      };
      store.put(rec);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadAccountProfileFromIdb<T = unknown>(userCode: string): Promise<T | null> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  if (!codeClean) return null;
  const db = await openVaultDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROFILES, 'readonly');
      const store = tx.objectStore(STORE_PROFILES);
      const req = store.get(codeClean);
      req.onsuccess = () => {
        const res = req.result as StoredIdbProfileRecord | undefined;
        db.close();
        resolve((res?.profile as T) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveProjectVideoBlobToIdb(
  userCode: string,
  projectId: string,
  blob: Blob
): Promise<boolean> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  const projClean = String(projectId || '').trim();
  if (!codeClean || !projClean || !blob || blob.size <= 0) return false;
  const db = await openVaultDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_BLOBS, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA_BLOBS);
      const rec: StoredIdbMediaRecord = {
        key: `${codeClean}::${projClean}`,
        userCode: codeClean,
        projectId: projClean,
        mimeType: blob.type || 'video/mp4',
        sizeBytes: blob.size,
        blob,
        updatedAt: new Date().toISOString(),
      };
      store.put(rec);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadProjectVideoBlobFromIdb(
  userCode: string,
  projectId: string
): Promise<Blob | null> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  const projClean = String(projectId || '').trim();
  if (!codeClean || !projClean) return null;
  const db = await openVaultDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_BLOBS, 'readonly');
      const store = tx.objectStore(STORE_MEDIA_BLOBS);
      const req = store.get(`${codeClean}::${projClean}`);
      req.onsuccess = () => {
        const res = req.result as StoredIdbMediaRecord | undefined;
        db.close();
        resolve(res?.blob instanceof Blob ? res.blob : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteProjectVideoBlobFromIdb(
  userCode: string,
  projectId: string
): Promise<void> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  const projClean = String(projectId || '').trim();
  if (!codeClean || !projClean) return;
  const db = await openVaultDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_BLOBS, 'readwrite');
      tx.objectStore(STORE_MEDIA_BLOBS).delete(`${codeClean}::${projClean}`);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearUserVideoBlobsFromIdb(userCode: string): Promise<number> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  if (!codeClean) return 0;
  const db = await openVaultDb();
  if (!db) return 0;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_BLOBS, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA_BLOBS);
      const idx = store.index('byUserCode');
      const req = idx.openCursor(IDBKeyRange.only(codeClean));
      let removed = 0;
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          removed++;
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(removed);
      };
      tx.onerror = () => {
        db.close();
        resolve(removed);
      };
    } catch {
      db.close();
      resolve(0);
    }
  });
}

export async function getAccountLocalVaultStats(userCode: string): Promise<LocalAccountVaultStats> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  let localStorageBytes = 0;
  try {
    const raw = localStorage.getItem(`synapes_user_profile_${codeClean}`) || '';
    localStorageBytes = new Blob([raw]).size;
  } catch {
    localStorageBytes = 0;
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') browserUsageBytes = est.usage;
      if (typeof est.quota === 'number') browserQuotaBytes = est.quota;
    }
  } catch {
    // ignore quota API error
  }

  const db = await openVaultDb();
  if (!db || !codeClean) {
    return {
      supported: isIdbAvailable(),
      userCode: codeClean,
      profileBytes: 0,
      localStorageBytes,
      cachedVideoCount: 0,
      cachedVideoBytes: 0,
      browserUsageBytes,
      browserQuotaBytes,
    };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_PROFILES, STORE_MEDIA_BLOBS], 'readonly');
      let profileBytes = 0;
      let cachedVideoCount = 0;
      let cachedVideoBytes = 0;

      const profReq = tx.objectStore(STORE_PROFILES).get(codeClean);
      profReq.onsuccess = () => {
        const rec = profReq.result as StoredIdbProfileRecord | undefined;
        profileBytes = Number(rec?.byteLength || 0);
      };

      const idx = tx.objectStore(STORE_MEDIA_BLOBS).index('byUserCode');
      const mediaReq = idx.openCursor(IDBKeyRange.only(codeClean));
      mediaReq.onsuccess = () => {
        const cursor = mediaReq.result;
        if (cursor) {
          const val = cursor.value as StoredIdbMediaRecord;
          cachedVideoCount++;
          cachedVideoBytes += Number(val?.sizeBytes || 0);
          cursor.continue();
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve({
          supported: true,
          userCode: codeClean,
          profileBytes,
          localStorageBytes,
          cachedVideoCount,
          cachedVideoBytes,
          browserUsageBytes,
          browserQuotaBytes,
        });
      };
      tx.onerror = () => {
        db.close();
        resolve({
          supported: true,
          userCode: codeClean,
          profileBytes,
          localStorageBytes,
          cachedVideoCount,
          cachedVideoBytes,
          browserUsageBytes,
          browserQuotaBytes,
        });
      };
    } catch {
      db.close();
      resolve({
        supported: isIdbAvailable(),
        userCode: codeClean,
        profileBytes: 0,
        localStorageBytes,
        cachedVideoCount: 0,
        cachedVideoBytes: 0,
        browserUsageBytes,
        browserQuotaBytes,
      });
    }
  });
}
