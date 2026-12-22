/**
 * Resolves static demo video/media asset URLs.
 * When `VITE_MEDIA_CDN_BASE_URL` is configured (e.g., Cloudflare R2 / S3 CDN),
 * offloads heavy demo MP4/WEBM streams out of the primary container origin.
 */
export function resolveDemoMediaUrl(relativePath: string): string {
  const clean = String(relativePath || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  const normalizedPath = clean.startsWith('/') ? clean : `/${clean}`;
  const cdnBase = String(import.meta.env.VITE_MEDIA_CDN_BASE_URL || '').trim().replace(/\/+$/, '');
  return cdnBase ? `${cdnBase}${normalizedPath}` : normalizedPath;
}
