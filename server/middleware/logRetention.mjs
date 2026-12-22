import fs from 'node:fs';
import path from 'node:path';

/**
 * Asynchronous TTL & max-count log rotation for data/incidents and data/mail_outbox.
 * Prevents unbounded inode/disk growth on long-running cloud containers.
 */
export async function pruneExpiredDataFiles(
  dirPath,
  { maxAgeDays = 30, maxFiles = 200, nowMs = Date.now() } = {}
) {
  const resolvedDir = path.resolve(String(dirPath || ''));
  try {
    await fs.promises.access(resolvedDir);
  } catch {
    return { scanned: 0, deleted: 0 };
  }

  let entries;
  try {
    entries = await fs.promises.readdir(resolvedDir, { withFileTypes: true });
  } catch {
    return { scanned: 0, deleted: 0 };
  }

  const maxAgeMs = Math.max(1, Number(maxAgeDays) || 30) * 24 * 60 * 60 * 1000;
  const maxKeep = Math.max(0, Number(maxFiles) || 0);
  const fileItems = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(resolvedDir, entry.name);
    try {
      const st = await fs.promises.stat(fullPath);
      fileItems.push({ fullPath, mtimeMs: st.mtimeMs });
    } catch {
      // skip vanished file
    }
  }

  fileItems.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let deleted = 0;
  const remaining = [];

  for (const item of fileItems) {
    if (nowMs - item.mtimeMs > maxAgeMs) {
      try {
        await fs.promises.unlink(item.fullPath);
        deleted += 1;
      } catch {
        remaining.push(item);
      }
    } else {
      remaining.push(item);
    }
  }

  while (maxKeep >= 0 && remaining.length > maxKeep) {
    const oldest = remaining.shift();
    if (!oldest) break;
    try {
      await fs.promises.unlink(oldest.fullPath);
      deleted += 1;
    } catch {
      // ignore unlink error
    }
  }

  return { scanned: fileItems.length, deleted };
}
