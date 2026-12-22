import {
  AIProviderConfig,
  ConnectedChannelAccount,
  Project,
  UserAccount,
} from '../types';
import {
  DEFAULT_AI_CONFIG,
  INITIAL_PROJECTS,
} from '../data/mockData';
import {
  saveAccountProfileToIdb,
  loadAccountProfileFromIdb,
  loadProjectVideoBlobFromIdb,
} from './localAccountVaultIdb';

export interface UserPersonalizationPrefs {
  defaultAspectRatio?: '16:9' | '9:16';
  defaultPlatform?: 'youtube' | 'tiktok' | 'facebook';
  preferredVoiceGender?: 'male' | 'female';
  autoCloudBackup?: boolean;
  lastServerBackupAt?: string;
  lastBackupChecksum?: string;
}

export interface UserProfileData {
  code: string;
  name: string;
  email: string;
  aiConfig: AIProviderConfig;
  channels: ConnectedChannelAccount[];
  driveEmail: string;
  driveConnected: boolean;
  projects: Project[];
  customVoices?: unknown[];
  coreVideoRepos?: unknown[];
  preferences?: UserPersonalizationPrefs;
}

const ACTIVE_SESSION_KEY = 'synapes_active_user_session';
const USER_DATA_PREFIX = 'synapes_user_profile_';
const CLIENT_VAULT_PREFIX = 'enc:cli:v1:';

// Per-session ephemeral entropy kept strictly in RAM (never written to localStorage/IndexedDB)
const SESSION_RUNTIME_SALT = (() => {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const buf = new Uint8Array(32);
      globalThis.crypto.getRandomValues(buf);
      return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback below
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
})();

// RAM-only store for decrypted BYOK API keys/tokens during active tab session
const MEMORY_AI_SECRETS = new Map<string, AIProviderConfig>();

function deriveClientVaultStream(seedStr: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seedStr.length; i += 1) {
    h1 ^= seedStr.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= seedStr.charCodeAt(i) + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  for (let i = 0; i < length; i += 1) {
    h1 = Math.imul(h1 ^ (h1 >>> 13), 0x5bd1e995);
    h2 = Math.imul(h2 ^ (h2 >>> 15), 0x27d4eb2d);
    out[i] = ((h1 ^ h2 ^ (i * 31)) >>> 0) & 0xff;
  }
  return out;
}

export function sealClientSecret(plain: string | undefined, userCode: string): string {
  const raw = String(plain || '').trim();
  if (!raw || raw.startsWith(CLIENT_VAULT_PREFIX)) return raw;
  const bytes = new TextEncoder().encode(raw);
  const stream = deriveClientVaultStream(
    `SYNAPES_CLI_VAULT::${SESSION_RUNTIME_SALT}::${userCode.trim().toUpperCase()}`,
    bytes.length
  );
  const masked = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    masked[i] = bytes[i] ^ stream[i];
  }
  let bin = '';
  for (let i = 0; i < masked.length; i += 1) bin += String.fromCharCode(masked[i]);
  return `${CLIENT_VAULT_PREFIX}${btoa(bin)}`;
}

export function unsealClientSecret(stored: string | undefined, userCode: string): string {
  const raw = String(stored || '').trim();
  if (!raw.startsWith(CLIENT_VAULT_PREFIX)) return raw;
  try {
    const b64 = raw.slice(CLIENT_VAULT_PREFIX.length);
    const bin = atob(b64);
    const masked = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) masked[i] = bin.charCodeAt(i);
    const stream = deriveClientVaultStream(
      `SYNAPES_CLI_VAULT::${SESSION_RUNTIME_SALT}::${userCode.trim().toUpperCase()}`,
      masked.length
    );
    const plain = new Uint8Array(masked.length);
    for (let i = 0; i < masked.length; i += 1) {
      plain[i] = masked[i] ^ stream[i];
    }
    return new TextDecoder().decode(plain);
  } catch {
    return '';
  }
}

function stripAiConfigSecretsForDisk(aiConfig: AIProviderConfig | undefined): AIProviderConfig {
  const base = aiConfig ? JSON.parse(JSON.stringify(aiConfig)) : { ...EMPTY_AI_CONFIG };
  for (const [, v] of Object.entries(base)) {
    if (v && typeof v === 'object') {
      const rec = v as Record<string, unknown>;
      if (typeof rec.apiKey === 'string') {
        rec.apiKey = '';
      }
      if (typeof rec.apiToken === 'string') {
        rec.apiToken = '';
      }
    }
  }
  return base as AIProviderConfig;
}

function mergeAiConfigWithMemorySecrets(
  codeClean: string,
  aiConfig: AIProviderConfig | undefined
): AIProviderConfig {
  const base = aiConfig ? JSON.parse(JSON.stringify(aiConfig)) : { ...EMPTY_AI_CONFIG };
  const mem = MEMORY_AI_SECRETS.get(codeClean);
  if (!mem) return base as AIProviderConfig;
  const baseRec = base as Record<string, unknown>;
  for (const [k, memVal] of Object.entries(mem)) {
    if (memVal && typeof memVal === 'object') {
      const memProvider = memVal as Record<string, unknown>;
      const target =
        baseRec[k] && typeof baseRec[k] === 'object'
          ? (baseRec[k] as Record<string, unknown>)
          : {};
      if (typeof memProvider.apiKey === 'string' && memProvider.apiKey.trim()) {
        target.apiKey = memProvider.apiKey;
      }
      if (typeof memProvider.apiToken === 'string' && memProvider.apiToken.trim()) {
        target.apiToken = memProvider.apiToken;
      }
      baseRec[k] = target;
    }
  }
  return base as AIProviderConfig;
}

function transformAiConfigSecrets(
  aiConfig: AIProviderConfig | undefined,
  userCode: string,
  fn: (val: string | undefined, code: string) => string
): AIProviderConfig {
  const base = aiConfig ? JSON.parse(JSON.stringify(aiConfig)) : { ...EMPTY_AI_CONFIG };
  for (const [, v] of Object.entries(base)) {
    if (v && typeof v === 'object') {
      const rec = v as Record<string, unknown>;
      if (typeof rec.apiKey === 'string' && rec.apiKey.trim()) {
        rec.apiKey = fn(rec.apiKey, userCode);
      }
      if (typeof rec.apiToken === 'string' && rec.apiToken.trim()) {
        rec.apiToken = fn(rec.apiToken, userCode);
      }
    }
  }
  return base as AIProviderConfig;
}

export const EMPTY_AI_CONFIG: AIProviderConfig = {
  mode: 'gemini',
  activeProvider: 'gemini',
  gemini: {
    apiKey: '',
    model: 'gemini-2.0-flash',
    ttsVoice: 'vi-VN-Standard-B (Nam Bắc chuẩn)',
  },
  openai: {
    apiKey: '',
    model: 'gpt-4o',
    endpointUrl: 'https://api.openai.com/v1',
  },
  claude: {
    apiKey: '',
    model: 'claude-3-7-sonnet-20250219',
    endpointUrl: 'https://api.anthropic.com/v1',
  },
  deepseek: {
    apiKey: '',
    model: 'deepseek-chat',
    endpointUrl: 'https://api.deepseek.com/v1',
  },
  grok: {
    apiKey: '',
    model: 'grok-2',
    endpointUrl: 'https://api.x.ai/v1',
  },
  plugin: {
    id: 'kling-default',
    name: 'Kling Video Gen v1.5 (URL Plugin)',
    endpointUrl: 'https://api.klingai.com/v1/videos/text2video',
    apiToken: '',
    inputMapping: '{"prompt": "{prompt}", "duration": {duration}, "aspect_ratio": "{aspect_ratio}"}',
    outputMapping: '{"video_url": "data.video_url"}',
    timeoutSeconds: 120,
  },
  threeDEngine: {
    provider: 'huggingface-zerogpu',
    apiKey: '',
    workerUrl: '',
    modelId: 'tencent/Hunyuan3D-2mv',
  },
  videoAiEngine: {
    provider: 'zhipu-cogvideox',
    apiKey: '',
    workerUrl: '',
    endpointUrl: '',
    modelId: 'cogvideox-flash',
    durationSec: 5,
  },
};

export const getDisconnectedChannels = (
  _userName: string = '',
  _userEmail: string = ''
): ConnectedChannelAccount[] => [
  {
    id: 'yt',
    platform: 'youtube',
    name: 'Kênh YouTube',
    handle: 'Chưa liên kết kênh',
    status: 'disconnected',
    apiScope: 'youtube.upload, youtube.readonly (Direct Upload 5–10 phút)',
    tokenExpiry: 'Chưa cấp OAuth Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Người đăng ký',
      metricValue: '0 subs',
      totalPublishedVideos: 0,
    },
  },
  {
    id: 'tt',
    platform: 'tiktok',
    name: 'Tài khoản TikTok Creator',
    handle: 'Chưa liên kết kênh',
    status: 'disconnected',
    apiScope: 'video.upload, video.publish, link.anchor',
    tokenExpiry: 'Chưa cấp OAuth Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Lượt theo dõi',
      metricValue: '0 followers',
      totalPublishedVideos: 0,
    },
  },
  {
    id: 'fb',
    platform: 'facebook',
    name: 'Facebook Fanpage / Reels',
    handle: 'Chưa liên kết Fanpage',
    status: 'disconnected',
    apiScope: 'pages_manage_posts, reels_upload',
    tokenExpiry: 'Chưa cấp Page Access Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Lượt thích trang',
      metricValue: '0 likes',
      totalPublishedVideos: 0,
    },
  },
  {
    id: 'gd',
    platform: 'drive',
    name: 'Google Drive Storage',
    handle: 'Chưa liên kết Google Drive',
    status: 'disconnected',
    apiScope: 'drive.file (Bảo mật thư mục riêng)',
    tokenExpiry: 'Chưa cấp OAuth 2.0 Token',
    connectedAt: '',
    stats: {
      metricLabel: 'Dung lượng đã dùng',
      metricValue: '0 GB / 15 GB',
      totalPublishedVideos: 0,
    },
  },
];

/**
 * Lấy phiên đăng nhập hiện tại từ localStorage
 * Trả về null nếu chưa đăng nhập (không còn mặc định VIP-001)
 */
export function getActiveSession(): UserAccount | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const user: UserAccount = JSON.parse(raw);
    if (user && user.isLoggedIn && user.code) {
      return user;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Lưu phiên đăng nhập của người dùng
 */
export function setActiveSession(user: UserAccount | null): void {
  try {
    if (user && user.isLoggedIn) {
      localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch (err) {
    console.warn('Could not set active session', err);
  }
}

/**
 * Xóa hoàn toàn phiên đăng nhập (Đăng xuất)
 */
export function clearActiveSession(): void {
  try {
    const active = getActiveSession();
    const hdrs = getAuthHeaders(active?.code);
    if (typeof fetch === 'function') {
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...hdrs,
        },
        body: JSON.stringify({ code: active?.code || '' }),
      }).catch(() => {});
    }
    localStorage.removeItem(ACTIVE_SESSION_KEY);
    sessionStorage.removeItem('synapes_auth_token');
    if (active?.code) {
      const codeUp = active.code.trim().toUpperCase();
      sessionStorage.removeItem(`synapes_auth_token_${codeUp}`);
      localStorage.removeItem(`synapes_auth_token_${codeUp}`);
      MEMORY_AI_SECRETS.delete(codeUp);
    }
  } catch (err) {
    console.warn('Could not clear active session', err);
  }
}

/**
 * Lấy toàn bộ dữ liệu hồ sơ cá nhân của người dùng (API Keys, Kênh, Dự án...)
 * Dựa trên Mã Code được cấp
 */
export function getUserProfile(
  code: string,
  fallbackName: string = '',
  fallbackEmail: string = ''
): UserProfileData {
  const codeClean = (code || '').trim().toUpperCase();
  const storageKey = `${USER_DATA_PREFIX}${codeClean}`;

  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed: UserProfileData = JSON.parse(raw);
      const rawCfg = parsed.aiConfig || EMPTY_AI_CONFIG;
      const sanitizedGeminiKey =
        rawCfg.gemini?.apiKey === 'AIzaSyA8B2C9D10E_DEMO_KEY_OFFICIAL'
          ? ''
          : rawCfg.gemini?.apiKey || '';
      const sanitizedAiConfig: AIProviderConfig = {
        ...EMPTY_AI_CONFIG,
        ...rawCfg,
        gemini: {
          ...EMPTY_AI_CONFIG.gemini,
          ...rawCfg.gemini,
          apiKey: sanitizedGeminiKey,
          model: rawCfg.gemini?.model || 'gemini-2.5-flash',
        },
        videoAiEngine: {
          ...EMPTY_AI_CONFIG.videoAiEngine!,
          ...(rawCfg.videoAiEngine || {}),
        },
      };
      const sanitizedChannels = Array.isArray(parsed.channels)
        ? parsed.channels.map((ch) =>
            ch.status === 'disconnected'
              ? {
                  ...ch,
                  handle:
                    ch.platform === 'drive'
                      ? 'Chưa liên kết Google Drive'
                      : ch.platform === 'facebook'
                        ? 'Chưa liên kết Fanpage'
                        : 'Chưa liên kết kênh',
                  email: '',
                  avatarUrl: '',
                }
              : ch
          )
        : getDisconnectedChannels(fallbackName, fallbackEmail);
      return {
        code: codeClean,
        name: parsed.name || fallbackName,
        email: parsed.email || fallbackEmail,
        aiConfig: mergeAiConfigWithMemorySecrets(
          codeClean,
          transformAiConfigSecrets(sanitizedAiConfig, codeClean, unsealClientSecret)
        ),
        channels: sanitizedChannels,
        driveEmail: parsed.driveConnected ? (parsed.driveEmail || '') : '',
        driveConnected: !!parsed.driveConnected,
        projects: parsed.projects || [],
      };
    }
  } catch (err) {
    console.warn(`Error reading profile for ${codeClean}`, err);
  }

  // Tài khoản VIP-001 cũng khởi tạo ở trạng thái chưa liên kết kênh/Drive giả lập
  if (codeClean === 'VIP-001') {
    const demoProfile: UserProfileData = {
      code: 'VIP-001',
      name: fallbackName || 'Anh Hoàng Nam (Studio Media Tech)',
      email: fallbackEmail || 'hoangnam.media@gmail.com',
      aiConfig: DEFAULT_AI_CONFIG,
      channels: getDisconnectedChannels(fallbackName, fallbackEmail),
      driveEmail: fallbackEmail || '',
      driveConnected: false,
      projects: INITIAL_PROJECTS,
    };
    saveUserProfile('VIP-001', demoProfile);
    return demoProfile;
  }

  // Khách hàng thông thường hoặc tài khoản mới cấp (SNP_...)
  const freshProfile: UserProfileData = {
    code: codeClean,
    name: fallbackName,
    email: fallbackEmail,
    aiConfig: { ...EMPTY_AI_CONFIG },
    channels: getDisconnectedChannels(fallbackName, fallbackEmail),
    driveEmail: fallbackEmail,
    driveConnected: false,
    projects: [],
  };

  saveUserProfile(codeClean, freshProfile);
  return freshProfile;
}

/**
 * Lưu hồ sơ người dùng vào LocalStorage + tự động đồng bộ sao lưu lên máy chủ (Cloud Backup)
 */
const syncTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function getAuthHeaders(userCode?: string): Record<string, string> {
  try {
    const code = String(userCode || '').trim().toUpperCase();
    let token = '';
    if (code) {
      token = sessionStorage.getItem(`synapes_auth_token_${code}`) || '';
      localStorage.removeItem(`synapes_auth_token_${code}`);
    }
    if (!token) {
      const activeRaw = localStorage.getItem(ACTIVE_SESSION_KEY) || localStorage.getItem('synapes_active_user_v1');
      if (activeRaw) {
        const activeUser = JSON.parse(activeRaw);
        const activeCode = String(activeUser?.code || '').trim().toUpperCase();
        if (activeCode) {
          token = sessionStorage.getItem(`synapes_auth_token_${activeCode}`) || '';
          localStorage.removeItem(`synapes_auth_token_${activeCode}`);
        }
      }
    }
    if (!token) {
      token = sessionStorage.getItem('synapes_auth_token') || '';
    }
    if (token) {
      return {
        Authorization: `Bearer ${token}`,
        'X-Synapes-Auth-Token': token,
      };
    }
  } catch {
    // ignore storage access issues
  }
  return {};
}

const pendingSyncPayloads = new Map<string, UserProfileData>();
let unloadFlushRegistered = false;

export function flushPendingProfileSync(): void {
  if (pendingSyncPayloads.size === 0) return;
  for (const [codeClean, payload] of Array.from(pendingSyncPayloads.entries())) {
    const t = syncTimers.get(codeClean);
    if (t) {
      clearTimeout(t);
      syncTimers.delete(codeClean);
    }
    pendingSyncPayloads.delete(codeClean);
    void syncUserProfileToServer(codeClean, payload, { keepalive: true });
  }
}

function ensureUnloadFlushHooks(): void {
  if (unloadFlushRegistered || typeof window === 'undefined') return;
  unloadFlushRegistered = true;
  window.addEventListener('pagehide', () => {
    flushPendingProfileSync();
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingProfileSync();
      }
    });
  }
}

const inFlightProfileSyncControllers = new Map<string, AbortController>();

export async function syncUserProfileToServer(
  code: string,
  explicitData?: UserProfileData,
  opts?: { keepalive?: boolean }
): Promise<{ success: boolean; updatedAt?: string; sha256Checksum?: string; error?: string }> {
  const codeClean = (code || '').trim().toUpperCase();
  if (!codeClean) return { success: false, error: 'Missing user code' };
  const payload = explicitData || getUserProfile(codeClean);
  pendingSyncPayloads.delete(codeClean);

  const prevController = inFlightProfileSyncControllers.get(codeClean);
  if (prevController && !opts?.keepalive) {
    prevController.abort();
  }
  const controller = new AbortController();
  if (!opts?.keepalive) {
    inFlightProfileSyncControllers.set(codeClean, controller);
  }
  const timeoutId =
    !opts?.keepalive && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), 15000)
      : null;

  try {
    const resp = await fetch('/api/user/profile-backup', {
      method: 'POST',
      credentials: 'include',
      ...(opts?.keepalive ? { keepalive: true } : { signal: controller.signal }),
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(codeClean),
      },
      body: JSON.stringify({ userCode: codeClean, profile: payload }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success) {
      try {
        const storageKey = `${USER_DATA_PREFIX}${codeClean}`;
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed: UserProfileData = JSON.parse(raw);
          parsed.preferences = {
            ...(parsed.preferences || {}),
            lastServerBackupAt: data.updatedAt,
            lastBackupChecksum: data.sha256Checksum,
          };
          localStorage.setItem(storageKey, JSON.stringify(parsed));
        }
      } catch {
        // ignore localStorage metadata write error
      }
      return {
        success: true,
        updatedAt: data.updatedAt,
        sha256Checksum: data.sha256Checksum,
      };
    }
    return { success: false, error: data?.error || `HTTP ${resp.status}` };
  } catch (err) {
    return { success: false, error: String(err) };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
    if (inFlightProfileSyncControllers.get(codeClean) === controller) {
      inFlightProfileSyncControllers.delete(codeClean);
    }
  }
}

export function mergeProjectsServerFirst(
  serverProjects: Project[] = [],
  localProjects: Project[] = []
): Project[] {
  const localById = new Map<string, Project>();
  for (const lp of localProjects) {
    if (lp?.id) localById.set(lp.id, lp);
  }

  const merged: Project[] = [];
  const seenIds = new Set<string>();

  for (const sp of serverProjects) {
    if (!sp || !sp.id || seenIds.has(sp.id)) continue;
    seenIds.add(sp.id);
    const lp = localById.get(sp.id);
    if (!lp) {
      merged.push(sp);
    } else {
      merged.push({
        ...sp,
        videoUrl: sp.videoUrl && !sp.videoUrl.startsWith('blob:') ? sp.videoUrl : (lp.videoUrl || sp.videoUrl),
        customAudioUrl: sp.customAudioUrl || lp.customAudioUrl,
        storyboard: (sp.storyboard || []).map((sc, idx) => {
          const lsc = (lp.storyboard || [])[idx];
          if (!lsc) return sc;
          return {
            ...sc,
            imageUrl: sc.imageUrl || lsc.imageUrl,
            customAudioUrl: sc.customAudioUrl || lsc.customAudioUrl,
            customMediaUrl: sc.customMediaUrl || lsc.customMediaUrl,
            clipUrl: sc.clipUrl || lsc.clipUrl,
          };
        }),
      });
    }
  }

  // Non-destructive union: preserve any local IndexedDB projects that are not yet on the server
  for (const lp of localProjects) {
    if (!lp || !lp.id || seenIds.has(lp.id)) continue;
    seenIds.add(lp.id);
    merged.push(lp);
  }
  return merged;
}

export async function restoreUserProfileFromServer(
  code: string
): Promise<{ success: boolean; profile?: UserProfileData; checksumValid?: boolean; updatedAt?: string; error?: string }> {
  const codeClean = (code || '').trim().toUpperCase();
  if (!codeClean) return { success: false, error: 'Thiếu mã tài khoản.' };
  try {
    const resp = await fetch(`/api/user/profile-backup?code=${encodeURIComponent(codeClean)}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(codeClean),
      },
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success && data.profile) {
      const storageKey = `${USER_DATA_PREFIX}${codeClean}`;
      const localProfile = getUserProfile(codeClean);
      const serverProfile = data.profile as UserProfileData;
      const mergedProjects = mergeProjectsServerFirst(
        Array.isArray(serverProfile.projects) ? serverProfile.projects : [],
        Array.isArray(localProfile.projects) ? localProfile.projects : []
      );
      const pickNonEmpty = (localVal?: string, serverVal?: string, fallback = '') =>
        (localVal && localVal.trim()) || (serverVal && serverVal.trim()) || fallback;
      const mergeLlmConfig = <T extends { apiKey: string; model: string; endpointUrl?: string }>(
        baseCfg: T,
        localCfg?: Partial<T>,
        serverCfg?: Partial<T>
      ): T => ({
        ...baseCfg,
        ...(localCfg || {}),
        ...(serverCfg || {}),
        apiKey: pickNonEmpty(localCfg?.apiKey, serverCfg?.apiKey, baseCfg.apiKey),
        model: pickNonEmpty(serverCfg?.model, localCfg?.model, baseCfg.model),
        ...(baseCfg.endpointUrl !== undefined || localCfg?.endpointUrl !== undefined || serverCfg?.endpointUrl !== undefined
          ? { endpointUrl: pickNonEmpty(localCfg?.endpointUrl, serverCfg?.endpointUrl, baseCfg.endpointUrl || '') }
          : {}),
      });

      const mergedAiConfig: AIProviderConfig = {
        ...EMPTY_AI_CONFIG,
        ...localProfile.aiConfig,
        ...(serverProfile.aiConfig || {}),
        gemini: mergeLlmConfig(EMPTY_AI_CONFIG.gemini, localProfile.aiConfig?.gemini, serverProfile.aiConfig?.gemini),
        openai: mergeLlmConfig(
          EMPTY_AI_CONFIG.openai || { apiKey: '', model: 'gpt-4o', endpointUrl: 'https://api.openai.com/v1' },
          localProfile.aiConfig?.openai,
          serverProfile.aiConfig?.openai
        ),
        claude: mergeLlmConfig(
          EMPTY_AI_CONFIG.claude || { apiKey: '', model: 'claude-3-7-sonnet-20250219', endpointUrl: 'https://api.anthropic.com/v1' },
          localProfile.aiConfig?.claude,
          serverProfile.aiConfig?.claude
        ),
        deepseek: mergeLlmConfig(
          EMPTY_AI_CONFIG.deepseek || { apiKey: '', model: 'deepseek-chat', endpointUrl: 'https://api.deepseek.com/v1' },
          localProfile.aiConfig?.deepseek,
          serverProfile.aiConfig?.deepseek
        ),
        grok: mergeLlmConfig(
          EMPTY_AI_CONFIG.grok || { apiKey: '', model: 'grok-2', endpointUrl: 'https://api.x.ai/v1' },
          localProfile.aiConfig?.grok,
          serverProfile.aiConfig?.grok
        ),
        plugin: {
          ...EMPTY_AI_CONFIG.plugin,
          ...(localProfile.aiConfig?.plugin || {}),
          ...(serverProfile.aiConfig?.plugin || {}),
          apiToken: pickNonEmpty(localProfile.aiConfig?.plugin?.apiToken, serverProfile.aiConfig?.plugin?.apiToken),
          endpointUrl: pickNonEmpty(
            localProfile.aiConfig?.plugin?.endpointUrl,
            serverProfile.aiConfig?.plugin?.endpointUrl,
            EMPTY_AI_CONFIG.plugin.endpointUrl
          ),
        },
        threeDEngine: {
          ...EMPTY_AI_CONFIG.threeDEngine!,
          ...(localProfile.aiConfig?.threeDEngine || {}),
          ...(serverProfile.aiConfig?.threeDEngine || {}),
          apiKey: pickNonEmpty(localProfile.aiConfig?.threeDEngine?.apiKey, serverProfile.aiConfig?.threeDEngine?.apiKey),
          workerUrl: pickNonEmpty(localProfile.aiConfig?.threeDEngine?.workerUrl, serverProfile.aiConfig?.threeDEngine?.workerUrl),
        },
        videoAiEngine: {
          ...EMPTY_AI_CONFIG.videoAiEngine!,
          ...(localProfile.aiConfig?.videoAiEngine || {}),
          ...(serverProfile.aiConfig?.videoAiEngine || {}),
          apiKey: pickNonEmpty(localProfile.aiConfig?.videoAiEngine?.apiKey, serverProfile.aiConfig?.videoAiEngine?.apiKey),
          workerUrl: pickNonEmpty(
            localProfile.aiConfig?.videoAiEngine?.workerUrl,
            serverProfile.aiConfig?.videoAiEngine?.workerUrl
          ),
          endpointUrl: pickNonEmpty(
            localProfile.aiConfig?.videoAiEngine?.endpointUrl,
            serverProfile.aiConfig?.videoAiEngine?.endpointUrl
          ),
        },
        elevenlabs: {
          ...(localProfile.aiConfig?.elevenlabs || {}),
          ...(serverProfile.aiConfig?.elevenlabs || {}),
          apiKey: pickNonEmpty(
            localProfile.aiConfig?.elevenlabs?.apiKey,
            serverProfile.aiConfig?.elevenlabs?.apiKey
          ),
          voiceId: pickNonEmpty(
            localProfile.aiConfig?.elevenlabs?.voiceId,
            serverProfile.aiConfig?.elevenlabs?.voiceId,
            '21m00Tcm4TlvDq8ikWAM'
          ),
        },
      };
      const merged: UserProfileData = {
        ...localProfile,
        ...serverProfile,
        code: codeClean,
        aiConfig: mergedAiConfig,
        projects: mergedProjects,
        preferences: {
          ...(localProfile.preferences || {}),
          ...(serverProfile.preferences || {}),
          lastServerBackupAt: data.updatedAt,
          lastBackupChecksum: data.sha256Checksum,
        },
      };
      MEMORY_AI_SECRETS.set(codeClean, JSON.parse(JSON.stringify(merged.aiConfig)));
      const diskSafeForStorage: UserProfileData = {
        ...merged,
        aiConfig: stripAiConfigSecretsForDisk(merged.aiConfig),
      };
      void saveAccountProfileToIdb(codeClean, diskSafeForStorage);
      try {
        localStorage.setItem(storageKey, JSON.stringify(diskSafeForStorage));
      } catch {
        // IndexedDB holds the full unpruned copy; ignore localStorage 5MB limit on restore
      }
      try {
        if (Array.isArray(merged.customVoices) && merged.customVoices.length > 0) {
          localStorage.setItem('synapes_voicestudio_custom_voices', JSON.stringify(merged.customVoices));
        }
        if (Array.isArray(merged.coreVideoRepos) && merged.coreVideoRepos.length > 0) {
          localStorage.setItem('synapes_core_video_repos_v1', JSON.stringify(merged.coreVideoRepos));
        }
      } catch {
        // ignore storage quota errors during extras hydration
      }
      return {
        success: true,
        profile: merged,
        checksumValid: Boolean(data.checksumValid),
        updatedAt: data.updatedAt,
      };
    }
    return { success: false, error: data?.error || 'Không tìm thấy bản sao lưu máy chủ.' };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}

export function exportUserProfileBackupFile(code: string): boolean {
  const codeClean = (code || '').trim().toUpperCase();
  if (!codeClean) return false;
  try {
    const profile = getUserProfile(codeClean);
    const exportObj = {
      schema: 'SYNAPES_STUDIO_BACKUP_V2',
      exportedAt: new Date().toISOString(),
      userCode: codeClean,
      profile,
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SYNAPES_Backup_${codeClean}_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export function saveUserProfile(
  code: string,
  data: Partial<UserProfileData>
): void {
  if (!code) return;
  const codeClean = code.trim().toUpperCase();
  const storageKey = `${USER_DATA_PREFIX}${codeClean}`;

  // Đọc trực tiếp từ localStorage thay vì gọi getUserProfile() để tránh đệ quy vô hạn khi chưa có bản ghi
  let existing: UserProfileData = {
    code: codeClean,
    name: '',
    email: '',
    aiConfig: { ...EMPTY_AI_CONFIG },
    channels: getDisconnectedChannels(),
    driveEmail: '',
    driveConnected: false,
    projects: [],
  };
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        existing = {
          ...existing,
          ...parsed,
          aiConfig: mergeAiConfigWithMemorySecrets(
            codeClean,
            transformAiConfigSecrets(parsed.aiConfig, codeClean, unsealClientSecret)
          ),
        };
      }
    }
  } catch {
    // ignore corrupt stored JSON and overwrite cleanly
  }

  const updated: UserProfileData = {
    ...existing,
    ...data,
    code: codeClean,
  };
  MEMORY_AI_SECRETS.set(codeClean, JSON.parse(JSON.stringify(updated.aiConfig || EMPTY_AI_CONFIG)));
  const diskSafeUpdated: UserProfileData = {
    ...updated,
    aiConfig: stripAiConfigSecretsForDisk(updated.aiConfig),
  };

  // Lưu bản đã làm sạch khóa API (zero client-side secret on disk) vào IndexedDB & localStorage; khóa thật đồng bộ lên Vault server AES-256-GCM
  void saveAccountProfileToIdb(codeClean, diskSafeUpdated);

  try {
    localStorage.setItem(storageKey, JSON.stringify(diskSafeUpdated));
  } catch (err) {
    console.warn(`LocalStorage quota exceeded for ${codeClean}, keeping full media in IndexedDB & pruning localStorage mirror`, err);
    const pruneTransientMedia = (p: Project): Project => ({
      ...p,
      customAudioUrl: p.customAudioUrl?.startsWith('data:') ? '' : p.customAudioUrl,
      storyboard: (p.storyboard || []).map((s) => ({
        ...s,
        imageUrl: s.imageUrl?.startsWith('data:') ? '' : s.imageUrl,
        customAudioUrl: s.customAudioUrl?.startsWith('data:') ? '' : s.customAudioUrl,
        customMediaUrl: s.customMediaUrl?.startsWith('data:') ? '' : s.customMediaUrl,
      })),
    });
    try {
      const prunedOlderProjects = (diskSafeUpdated.projects || []).map((p, idx) =>
        idx > 5 ? pruneTransientMedia(p) : p
      );
      localStorage.setItem(storageKey, JSON.stringify({ ...diskSafeUpdated, projects: prunedOlderProjects }));
    } catch {
      try {
        const prunedAllProjects = (diskSafeUpdated.projects || []).map(pruneTransientMedia);
        localStorage.setItem(storageKey, JSON.stringify({ ...diskSafeUpdated, projects: prunedAllProjects }));
      } catch {
        // IndexedDB & server sync already hold the complete profile
      }
    }
    void syncUserProfileToServer(codeClean, updated);
    return;
  }

  ensureUnloadFlushHooks();
  pendingSyncPayloads.set(codeClean, updated);
  const prevTimer = syncTimers.get(codeClean);
  if (prevTimer) clearTimeout(prevTimer);
  syncTimers.set(
    codeClean,
    setTimeout(() => {
      void syncUserProfileToServer(codeClean, updated);
    }, 650)
  );
}

/**
 * Nạp hồ sơ đầy đủ từ IndexedDB (bao gồm media lớn & video MP4 xuất qua WebCodecs)
 * giúp khôi phục nguyên vẹn sau F5/khởi động lại trình duyệt mà không bị giới hạn 5MB của localStorage.
 */
export async function hydrateFullAccountProfileFromLocalVault(
  code: string,
  fallbackName: string = '',
  fallbackEmail: string = ''
): Promise<UserProfileData | null> {
  const codeClean = String(code || '').trim().toUpperCase();
  if (!codeClean) return null;

  const baseProfile = getUserProfile(codeClean, fallbackName, fallbackEmail);
  const idbProfile = await loadAccountProfileFromIdb<UserProfileData>(codeClean);

  let mergedProjects = baseProfile.projects || [];
  let mergedAiConfig = baseProfile.aiConfig;

  if (idbProfile && typeof idbProfile === 'object') {
    const idbProjects = Array.isArray(idbProfile.projects) ? idbProfile.projects : [];
    const byId = new Map<string, Project>();
    for (const p of baseProfile.projects || []) {
      if (p?.id) byId.set(p.id, p);
    }
    for (const ip of idbProjects) {
      if (!ip?.id) continue;
      const existing = byId.get(ip.id);
      if (!existing) {
        byId.set(ip.id, ip);
      } else {
        // Giữ dữ liệu media đầy đủ từ IndexedDB nếu bản localStorage từng bị cắt gọn
        const hydratedStoryboard = (existing.storyboard || []).map((sc, idx) => {
          const idbSc = (ip.storyboard || [])[idx];
          if (!idbSc) return sc;
          return {
            ...sc,
            imageUrl: sc.imageUrl || idbSc.imageUrl,
            customAudioUrl: sc.customAudioUrl || idbSc.customAudioUrl,
            customMediaUrl: sc.customMediaUrl || idbSc.customMediaUrl,
            clipUrl: sc.clipUrl || idbSc.clipUrl,
          };
        });
        byId.set(ip.id, {
          ...ip,
          ...existing,
          customAudioUrl: existing.customAudioUrl || ip.customAudioUrl,
          storyboard: hydratedStoryboard,
        });
      }
    }
    mergedProjects = Array.from(byId.values());
    if (idbProfile.aiConfig) {
      mergedAiConfig = mergeAiConfigWithMemorySecrets(
        codeClean,
        transformAiConfigSecrets(idbProfile.aiConfig, codeClean, unsealClientSecret)
      );
    }
  }

  // Khôi phục URL video MP4 từ IndexedDB Blob cho các dự án có video xuất qua WebCodecs trước khi F5
  const projectsWithHydratedBlobs = await Promise.all(
    mergedProjects.map(async (proj) => {
      if (!proj?.id) return proj;
      const needsBlobRehydrate = !proj.videoUrl || proj.videoUrl.startsWith('blob:');
      if (!needsBlobRehydrate) return proj;
      const cachedBlob = await loadProjectVideoBlobFromIdb(codeClean, proj.id);
      if (cachedBlob && cachedBlob.size > 0 && typeof URL !== 'undefined' && URL.createObjectURL) {
        return {
          ...proj,
          videoUrl: URL.createObjectURL(cachedBlob),
        };
      }
      return proj;
    })
  );

  return {
    ...baseProfile,
    aiConfig: mergedAiConfig,
    projects: projectsWithHydratedBlobs,
  };
}

/**
 * Nhập lại tệp sao lưu .JSON của tài khoản (SYNAPES_STUDIO_BACKUP_V2),
 * nạp vào IndexedDB + localStorage và đồng bộ lên máy chủ.
 */
export async function importUserProfileBackupFile(
  code: string,
  rawJsonText: string
): Promise<{ success: boolean; profile?: UserProfileData; error?: string }> {
  const codeClean = String(code || '').trim().toUpperCase();
  if (!codeClean) return { success: false, error: 'Vui lòng đăng nhập tài khoản trước khi khôi phục.' };

  try {
    const parsed = JSON.parse(String(rawJsonText || ''));
    const candidate = (parsed?.schema === 'SYNAPES_STUDIO_BACKUP_V2' ? parsed.profile : parsed) as
      | Partial<UserProfileData>
      | null;
    if (!candidate || typeof candidate !== 'object') {
      return { success: false, error: 'Tệp sao lưu .JSON không đúng cấu trúc hồ sơ SYNAPES Studio.' };
    }
    if (parsed?.userCode && String(parsed.userCode).trim().toUpperCase() !== codeClean) {
      return {
        success: false,
        error: `Tệp sao lưu thuộc tài khoản ${String(parsed.userCode).toUpperCase()}, không khớp với tài khoản hiện tại (${codeClean}).`,
      };
    }

    const sourceCode = String(candidate.code || codeClean).trim().toUpperCase();
    const unsealedIncomingAi = candidate.aiConfig
      ? transformAiConfigSecrets(candidate.aiConfig, sourceCode, unsealClientSecret)
      : undefined;

    const current = getUserProfile(codeClean);
    const mergedProjects = mergeProjectsServerFirst(
      Array.isArray(candidate.projects) ? candidate.projects : [],
      current.projects || []
    );

    const nextProfile: UserProfileData = {
      ...current,
      ...(unsealedIncomingAi ? { aiConfig: unsealedIncomingAi } : {}),
      projects: mergedProjects,
      customVoices: Array.isArray(candidate.customVoices) ? candidate.customVoices : current.customVoices,
      coreVideoRepos: Array.isArray(candidate.coreVideoRepos) ? candidate.coreVideoRepos : current.coreVideoRepos,
      preferences: {
        ...(current.preferences || {}),
        ...(candidate.preferences || {}),
      },
      code: codeClean,
    };

    saveUserProfile(codeClean, nextProfile);
    await syncUserProfileToServer(codeClean, nextProfile);
    return { success: true, profile: nextProfile };
  } catch (err) {
    return {
      success: false,
      error: 'Không thể đọc tệp sao lưu .JSON: ' + String((err as Error)?.message || err),
    };
  }
}

export interface ServerChannelRecord {
  platform?: string;
  channelName?: string;
  handleOrUrl?: string;
  emailOrId?: string;
  avatarUrl?: string;
  channelId?: string;
  maskedToken?: string;
  status?: 'connected' | 'disconnected' | 'reauth_needed';
  verificationMode?: string;
  grantedScopes?: string[];
  connectedAt?: string;
  hasRefreshToken?: boolean;
  isPageToken?: boolean;
  warning?: string;
  managedPages?: Array<{
    id: string;
    name: string;
    avatarUrl?: string;
    fanCount?: number;
  }>;
  stats?: {
    subscriberCount?: number;
    videoCount?: number;
  };
}

function formatChannelDateDDMMYYYY(isoOrNow?: string): string {
  const d = isoOrNow ? new Date(isoOrNow) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
}

function formatChannelMetricCount(val: unknown): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return '0';
  return n.toLocaleString('vi-VN');
}

function formatChannelScopeList(scopes: unknown, fallback: string): string {
  if (!Array.isArray(scopes) || scopes.length === 0) return fallback;
  return scopes
    .map((s) => String(s).replace('https://www.googleapis.com/auth/', ''))
    .join(', ');
}

export function sanitizeDisconnectedChannels(
  list: ConnectedChannelAccount[],
  defaultsList: ConnectedChannelAccount[] = getDisconnectedChannels()
): ConnectedChannelAccount[] {
  return list.map((c) => {
    if (c.status !== 'disconnected') return c;
    const def = defaultsList.find((d) => d.id === c.id || d.platform === c.platform);
    return {
      ...c,
      handle: def?.handle || 'Chưa liên kết kênh',
      email: '',
      avatarUrl: '',
    };
  });
}

export function mergeServerChannelRecord(
  list: ConnectedChannelAccount[],
  rec: ServerChannelRecord | null | undefined,
  defaultsList: ConnectedChannelAccount[] = getDisconnectedChannels()
): ConnectedChannelAccount[] {
  if (!rec || !rec.platform) return list;
  const targetPf = String(rec.platform).toLowerCase();

  return list.map((c) => {
    if (c.platform !== targetPf) return c;
    if (rec.status === 'disconnected') {
      const def = defaultsList.find((d) => d.id === c.id || d.platform === targetPf);
      return def
        ? { ...def }
        : {
            ...c,
            avatarUrl: '',
            email: '',
            status: 'disconnected' as const,
            tokenExpiry: 'Chưa cấp OAuth Token',
            connectedAt: '',
          };
    }
    const isReauth = rec.status === 'reauth_needed';
    const nextStatus = isReauth ? ('reauth_needed' as const) : ('connected' as const);
    return {
      ...c,
      name: rec.channelName || c.name,
      handle: rec.handleOrUrl || c.handle,
      email: rec.emailOrId || c.email,
      channelId: rec.channelId || c.channelId,
      avatarUrl: rec.avatarUrl !== undefined ? rec.avatarUrl : (c.avatarUrl || ''),
      status: nextStatus,
      verificationMode: rec.verificationMode || c.verificationMode,
      hasRefreshToken: Boolean(rec.hasRefreshToken),
      isPageToken: rec.isPageToken !== undefined ? rec.isPageToken : c.isPageToken,
      warning: rec.warning !== undefined ? rec.warning : c.warning,
      managedPages: Array.isArray(rec.managedPages) ? rec.managedPages : c.managedPages,
      connectedAt: formatChannelDateDDMMYYYY(rec.connectedAt) || c.connectedAt,
      tokenExpiry: isReauth
        ? 'OAuth Token hết hạn / bị thu hồi — cần đăng nhập lại'
        : `Đã xác thực OAuth (${rec.maskedToken || 'Verified'})${rec.hasRefreshToken ? ' • Auto-Refresh' : ''}`,
      apiScope: formatChannelScopeList(rec.grantedScopes, c.apiScope),
      stats: {
        ...c.stats,
        metricValue:
          rec.stats && typeof rec.stats.subscriberCount === 'number'
            ? formatChannelMetricCount(rec.stats.subscriberCount)
            : c.stats.metricValue,
        totalPublishedVideos:
          rec.stats && typeof rec.stats.videoCount === 'number'
            ? rec.stats.videoCount
            : c.stats.totalPublishedVideos,
      },
    };
  });
}

export async function fetchLiveChannelsAndDriveForUser(
  userCode: string,
  baseChannels: ConnectedChannelAccount[],
  defaultsList: ConnectedChannelAccount[] = getDisconnectedChannels()
): Promise<{
  channels: ConnectedChannelAccount[];
  serverChannelsMap: Record<string, ServerChannelRecord>;
  driveEmail: string;
  driveConnected: boolean;
  hasAuthoritativeChannels: boolean;
  hasAuthoritativeDrive: boolean;
}> {
  const codeClean = String(userCode || '').trim().toUpperCase();
  if (!codeClean) {
    return {
      channels: sanitizeDisconnectedChannels(baseChannels, defaultsList),
      serverChannelsMap: {},
      driveEmail: '',
      driveConnected: false,
      hasAuthoritativeChannels: false,
      hasAuthoritativeDrive: false,
    };
  }

  const hdrs = getAuthHeaders(codeClean);
  const [chData, driveData] = await Promise.all([
    fetch('/api/channels/status', {
      credentials: 'include',
      headers: hdrs,
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch('/api/drive/status', {
      credentials: 'include',
      headers: hdrs,
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  let next = sanitizeDisconnectedChannels(baseChannels, defaultsList);
  let hasAuthoritativeChannels = false;
  let hasAuthoritativeDrive = false;
  let driveEmail = '';
  let driveConnected = false;
  const serverChannelsMap: Record<string, ServerChannelRecord> = {};

  if (chData?.success && chData.channels && typeof chData.channels === 'object') {
    hasAuthoritativeChannels = true;
    Object.assign(serverChannelsMap, chData.channels as Record<string, ServerChannelRecord>);
    for (const pf of ['youtube', 'tiktok', 'facebook', 'drive'] as const) {
      const rec = serverChannelsMap[pf];
      next = mergeServerChannelRecord(
        next,
        rec ? rec : { platform: pf, status: 'disconnected' },
        defaultsList
      );
    }
  }

  if (driveData?.success) {
    hasAuthoritativeDrive = true;
    const driveStatus: 'connected' | 'disconnected' | 'reauth_needed' =
      driveData.status === 'reauth_needed'
        ? 'reauth_needed'
        : driveData.connected
          ? 'connected'
          : 'disconnected';
    driveConnected = driveStatus === 'connected';
    driveEmail = driveConnected ? String(driveData.email || '') : '';
    const existingDrive = serverChannelsMap.drive;
    const driveRec: ServerChannelRecord = {
      platform: 'drive',
      channelName:
        driveData.accountName ||
        existingDrive?.channelName ||
        (driveData.email ? `Google Drive (${driveData.email})` : 'Google Drive Storage'),
      handleOrUrl:
        driveData.folderUrl ||
        driveData.email ||
        existingDrive?.handleOrUrl ||
        'Chưa liên kết Google Drive',
      emailOrId: driveData.email || existingDrive?.emailOrId || '',
      avatarUrl: driveData.avatarUrl || existingDrive?.avatarUrl || '',
      grantedScopes:
        Array.isArray(driveData.grantedScopes) && driveData.grantedScopes.length > 0
          ? driveData.grantedScopes
          : existingDrive?.grantedScopes,
      maskedToken: driveData.maskedToken || existingDrive?.maskedToken || '',
      verificationMode: driveData.verificationMode || existingDrive?.verificationMode || '',
      hasRefreshToken: Boolean(driveData.hasRefreshToken || existingDrive?.hasRefreshToken),
      connectedAt: driveData.connectedAt || existingDrive?.connectedAt || '',
      status: driveStatus,
    };
    next = mergeServerChannelRecord(next, driveRec, defaultsList);
  }

  return {
    channels: next,
    serverChannelsMap,
    driveEmail,
    driveConnected,
    hasAuthoritativeChannels,
    hasAuthoritativeDrive,
  };
}

export function persistLiveSocialSnapshotLocally(
  code: string,
  patch: { channels?: ConnectedChannelAccount[]; driveEmail?: string; driveConnected?: boolean }
): void {
  const codeClean = String(code || '').trim().toUpperCase();
  if (!codeClean) return;
  const storageKey = `${USER_DATA_PREFIX}${codeClean}`;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as UserProfileData;
    if (!parsed || typeof parsed !== 'object') return;
    const next: UserProfileData = {
      ...parsed,
      ...(patch.channels !== undefined ? { channels: patch.channels } : {}),
      ...(patch.driveEmail !== undefined ? { driveEmail: patch.driveEmail } : {}),
      ...(patch.driveConnected !== undefined ? { driveConnected: patch.driveConnected } : {}),
    };
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

/**
 * Đồng bộ dữ liệu mở rộng (giọng nhân bản VoiceStudio, kho Core Video Repos) lên Profile máy chủ
 * của tài khoản đang đăng nhập để tránh mất dữ liệu khi đổi trình duyệt / xóa localStorage.
 */
export function syncWorkspaceExtrasToActiveProfile(patch: {
  customVoices?: unknown[];
  coreVideoRepos?: unknown[];
}): void {
  try {
    const rawSession = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!rawSession) return;
    const session = JSON.parse(rawSession) as { code?: string; isLoggedIn?: boolean } | null;
    if (!session?.isLoggedIn || !session?.code) return;
    saveUserProfile(session.code, patch);
  } catch {
    // ignore if no active session
  }
}

