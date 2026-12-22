/**
 * Single-Source Stub (AUD-22): Loại bỏ nhúng tĩnh ~492KB vào JS Bundle.
 * Toàn bộ mã Google Apps Script được quản lý tập trung tại google-apps-script/Code.js
 * và phân phối qua endpoint /api/system/apps-script-template.
 */
import { getAuthHeaders } from '../services/userProfileService';

export const APPS_SCRIPT_CANONICAL_SOURCE = 'google-apps-script/Code.js';
export const APPS_SCRIPT_TEMPLATE_ENDPOINT = '/api/system/apps-script-template';

export async function fetchAppsScriptTemplate(): Promise<string> {
  const res = await fetch(APPS_SCRIPT_TEMPLATE_ENDPOINT, {
    headers: { ...getAuthHeaders() },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return String(data?.code || '');
}
