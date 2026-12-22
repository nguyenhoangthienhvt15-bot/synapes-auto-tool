import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CIRCUIT_BREAKERS } from './incidentReporter.mjs';
import {
  uploadImageToComfyUiWorker,
  buildComfyUiPixarFlf2vGraph,
  inspectComfyUiCapabilitiesServer,
} from './comfyuiGraphBuilder.mjs';

/**
 * Multi-tier Video AI Orchestrator (Tầng 1 Miễn phí -> Tầng 3 BYOK Thương mại + ComfyUI Worker).
 * Chuẩn hóa submit/poll/media proxy không lộ API Key ra client hay URL.
 */

export const VIDEO_AI_PROVIDER_CATALOG = [
  {
    id: 'zhipu-cogvideox',
    tier: 1,
    name: 'Zhipu AI (CogVideoX-Flash)',
    vendor: 'Zhipu AI BigModel (open.bigmodel.cn)',
    freeAllowance: 'Miễn phí $0/lượt gọi (T2V & I2V tới 10s)',
    requiresCard: false,
    defaultModel: 'cogvideox-flash',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
  },
  {
    id: 'wavespeed',
    tier: 1,
    name: 'WaveSpeedAI (Wan 2.2 / Kling / Hailuo)',
    vendor: 'WaveSpeedAI',
    freeAllowance: '$1.00 Credit miễn phí khi đăng ký mới (~5–15 clip)',
    requiresCard: false,
    defaultModel: 'wavespeed-ai/wan-2.2/i2v-480p',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://wavespeed.ai/accesskey',
  },
  {
    id: 'siliconflow',
    tier: 1,
    name: 'SiliconFlow (Wan 2.2 / Wan 2.1)',
    vendor: 'SiliconFlow',
    freeAllowance: '$1.00 (Global) hoặc ¥16 (CN) dùng thử miễn phí',
    requiresCard: false,
    defaultModel: 'Wan-AI/Wan2.2-I2V-A14B',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://cloud.siliconflow.com/account/ak',
  },
  {
    id: 'comfyui-kaggle-gpu',
    tier: 1,
    name: 'ComfyUI GPU Worker (Kaggle / Colab)',
    vendor: 'Kaggle 30h GPU/tuần • Self-Host HTTPS Tunnel',
    freeAllowance: 'Miễn phí 30 giờ GPU T4×2/tuần qua Cloudflare HTTPS',
    requiresCard: false,
    defaultModel: 'wan2.2-i2v-comfyui',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://www.kaggle.com/code',
  },
  {
    id: 'fal-ai',
    tier: 3,
    name: 'fal.ai (Kling 2.1 / Veo 3 / Hailuo / Wan)',
    vendor: 'fal.ai Queue API (BYOK)',
    freeAllowance: 'Trả phí theo giây (Builder Grant $25–$250)',
    requiresCard: true,
    defaultModel: 'fal-ai/kling-video/v1.6/standard/image-to-video',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://fal.ai/dashboard/keys',
  },
  {
    id: 'google-veo',
    tier: 3,
    name: 'Google Gemini API (Veo 2 / Veo 3)',
    vendor: 'Google AI Studio Paid Tier (BYOK)',
    freeAllowance: 'Yêu cầu gắn Billing Paid Tier',
    requiresCard: true,
    defaultModel: 'veo-2.0-generate-001',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'runway',
    tier: 3,
    name: 'RunwayML (Gen-4 / Gen-3 Turbo)',
    vendor: 'Runway AI Dev API (BYOK)',
    freeAllowance: 'Trả phí API Credits (hoặc Runway Builders)',
    requiresCard: true,
    defaultModel: 'gen4_turbo',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://dev.runwayml.com/',
  },
  {
    id: 'kling-official',
    tier: 3,
    name: 'Kling AI Chính Chủ (AccessKey:SecretKey)',
    vendor: 'Kuaishou Technology API (BYOK)',
    freeAllowance: 'Trả phí Resource Package (ký JWT HS256 tự động)',
    requiresCard: true,
    defaultModel: 'kling-v2-6',
    supportsI2v: true,
    supportsT2v: true,
    consoleUrl: 'https://app.klingai.com/global/dev/api-key',
  },
];

const MANAGED_API_PROVIDERS = new Set([
  'zhipu-cogvideox',
  'wavespeed',
  'siliconflow',
  'fal-ai',
  'google-veo',
  'runway',
  'kling-official',
]);

export function resolveNormalizedVideoProvider(rawProvider = '', endpointUrl = '') {
  const hint = `${String(rawProvider || '').trim().toLowerCase()} ${String(endpointUrl || '').trim().toLowerCase()}`;
  if (hint.includes('zhipu') || hint.includes('cogvideo') || hint.includes('bigmodel.cn')) {
    return 'zhipu-cogvideox';
  }
  if (hint.includes('wavespeed')) return 'wavespeed';
  if (hint.includes('siliconflow')) return 'siliconflow';
  if (hint.includes('comfyui') || hint.includes('trycloudflare')) return 'comfyui-kaggle-gpu';
  if (hint.includes('fal-ai') || hint.includes('fal.run') || /\bfal\b/.test(hint)) return 'fal-ai';
  if (hint.includes('google-veo') || hint.includes('generativelanguage.googleapis.com') || /\bveo\b/.test(hint)) {
    return 'google-veo';
  }
  if (hint.includes('runway')) return 'runway';
  if (hint.includes('kling')) return 'kling-official';
  const cleanRaw = String(rawProvider || '').trim().toLowerCase();
  if (cleanRaw === 'custom' || cleanRaw === 'custom-plugin-url' || /^https:\/\//i.test(String(endpointUrl || '').trim())) {
    return 'custom-plugin-url';
  }
  return cleanRaw || 'async-queue';
}

function escapeJsonInnerString(val) {
  const s = JSON.stringify(String(val ?? ''));
  return s.slice(1, -1);
}

/**
 * Thay thế an toàn placeholder {{prompt}}, {{aspect_ratio}}, {{duration}}, {{image_url}}, {{model}}
 * (hoặc dạng 1 ngoặc nhọn {prompt}...) trong JSON Payload Template của Custom Plugin URL.
 */
export function renderPluginInputTemplate(templateStr, vars = {}) {
  const promptVal = String(vars.prompt || '');
  const ratioVal = String(vars.aspect_ratio || '16:9');
  const durationNum = Math.min(15, Math.max(3, Number(vars.duration) || 5));
  const imageVal = String(vars.image_url || '');
  const modelVal = String(vars.model || '');

  const fallbackPayload = {
    prompt: promptVal,
    aspect_ratio: ratioVal,
    duration: durationNum,
    ...(imageVal ? { image_url: imageVal } : {}),
    ...(modelVal ? { model: modelVal } : {}),
  };

  const raw = String(templateStr || '').trim();
  if (!raw) return fallbackPayload;

  try {
    let interpolated = raw
      .replace(/"\{\{duration\}\}"|"\s*\{duration\}\s*"/g, String(durationNum))
      .replace(/\{\{duration\}\}|\{duration\}/g, String(durationNum))
      .replace(/\{\{prompt\}\}|\{prompt\}/g, () => escapeJsonInnerString(promptVal))
      .replace(/\{\{aspect_ratio\}\}|\{aspect_ratio\}/g, () => escapeJsonInnerString(ratioVal))
      .replace(/\{\{image_url\}\}|\{image_url\}/g, () => escapeJsonInnerString(imageVal))
      .replace(/\{\{model\}\}|\{model\}/g, () => escapeJsonInnerString(modelVal))
      .replace(/\{\{api_key\}\}|\{api_key\}/g, '');

    const parsed = JSON.parse(interpolated);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallbackPayload;
    }
    if (!parsed.prompt && !parsed.promptText && !parsed.text) {
      parsed.prompt = promptVal;
    }
    if (imageVal && !parsed.image_url && !parsed.image && !parsed.promptImage) {
      parsed.image_url = imageVal;
    }
    return parsed;
  } catch {
    return fallbackPayload;
  }
}

/**
 * Trích xuất chuỗi URL từ JSON theo Output Mapping (ví dụ: response.data.video_url, output[0], assets.video).
 */
export function extractByDotPath(obj, pathExpr) {
  if (!obj || typeof obj !== 'object') return '';
  let expr = String(pathExpr || '').trim();
  if (!expr) return '';

  // Hỗ trợ cấu hình dạng '{"video_url": "data.video_url"}' từ preset cũ
  if (expr.startsWith('{')) {
    try {
      const parsedMap = JSON.parse(expr);
      if (parsedMap && typeof parsedMap === 'object') {
        const firstVal = Object.values(parsedMap).find((v) => typeof v === 'string');
        if (typeof firstVal === 'string') expr = firstVal.trim();
      }
    } catch {
      /* ignore malformed json output mapping */
    }
  }

  expr = expr.replace(/^response\./i, '');
  const tokens = [];
  const tokenRe = /([^.[\]]+)|\[(\d+)\]/g;
  let match = tokenRe.exec(expr);
  while (match !== null) {
    const key = match[1] !== undefined ? match[1] : match[2];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return '';
    }
    tokens.push(key);
    match = tokenRe.exec(expr);
  }

  let cur = obj;
  for (const tok of tokens) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return '';
    }
    cur = Array.isArray(cur) ? cur[Number(tok)] : Object.prototype.hasOwnProperty.call(cur, tok) ? cur[tok] : undefined;
  }
  return typeof cur === 'string' ? cur.trim() : '';
}

export function extractCommonVideoUrl(json, outputMapping = '') {
  if (!json || typeof json !== 'object') return '';
  if (outputMapping) {
    const mapped = extractByDotPath(json, outputMapping);
    if (mapped && /^https?:\/\//i.test(mapped)) return mapped;
  }
  const commonPaths = [
    'video_url',
    'url',
    'data.video_url',
    'data.url',
    'video.url',
    'assets.video',
    'output[0]',
    'data[0].url',
    'data.outputs[0]',
    'video_result[0].url',
  ];
  for (const p of commonPaths) {
    const found = extractByDotPath(json, p);
    if (found && /^https?:\/\//i.test(found)) return found;
  }
  return '';
}

function toBase64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Ký JWT chuẩn HS256 cho Kling Official API từ chuỗi `accessKey:secretKey`.
 * Nếu `apiKey` không chứa `:` (đã là JWT sẵn), trả nguyên vẹn.
 */
export function buildKlingJwtToken(apiKey, nowSec = Math.floor(Date.now() / 1000)) {
  const clean = String(apiKey || '').trim();
  if (!clean) return '';
  const colonIdx = clean.indexOf(':');
  if (colonIdx <= 0) return clean;
  const accessKey = clean.slice(0, colonIdx).trim();
  const secretKey = clean.slice(colonIdx + 1).trim();
  if (!accessKey || !secretKey) return clean;

  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = toBase64Url(
    JSON.stringify({
      iss: accessKey,
      exp: Math.floor(nowSec) + 1800,
      nbf: Math.floor(nowSec) - 5,
    })
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = toBase64Url(
    crypto.createHmac('sha256', secretKey).update(signingInput).digest()
  );
  return `${signingInput}.${sigB64}`;
}

/**
 * Chuẩn hóa đầu vào ảnh tham chiếu cho Image-to-Video (I2V).
 * Chỉ chấp nhận URL `https://` hợp lệ hoặc Data URI ảnh `data:image/(png|jpeg|jpg|webp);base64,...`.
 */
export function normalizeMediaInputForProvider(imageUrl) {
  const raw = String(imageUrl || '').trim();
  if (!raw) return null;
  const dataMatch = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(raw);
  if (dataMatch) {
    const mimeType = dataMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataMatch[1].toLowerCase();
    const base64 = dataMatch[2].replace(/[\r\n\s]+/g, '');
    return {
      kind: 'data',
      mimeType,
      base64,
      raw: `data:${mimeType};base64,${base64}`,
    };
  }
  if (/^https:\/\//i.test(raw)) {
    return {
      kind: 'url',
      url: raw,
      raw,
    };
  }
  return null;
}

function sanitizeModelPath(rawModel, fallbackModel) {
  const clean = String(rawModel || fallbackModel || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('..') || !/^[A-Za-z0-9._/-]+$/.test(clean)) {
    return fallbackModel;
  }
  return clean;
}

function extractUpstreamErrorMessage(json, fallbackText, statusCode) {
  if (json && typeof json === 'object') {
    const msg =
      json?.error?.message ||
      json?.message ||
      json?.detail?.message ||
      json?.detail ||
      json?.msg;
    if (typeof msg === 'string' && msg.trim()) {
      return `HTTP ${statusCode}: ${msg.trim().slice(0, 220)}`;
    }
  }
  const cleanTxt = String(fallbackText || '').trim();
  return cleanTxt ? `HTTP ${statusCode}: ${cleanTxt.slice(0, 220)}` : `HTTP ${statusCode}`;
}

function buildRateLimitedRecord(jobId, ownerUserCode, provider, modelId, prompt, retryAfterHeader) {
  const parsedRetry = Number.parseInt(String(retryAfterHeader || ''), 10);
  const retryAfterSec = Number.isFinite(parsedRetry) && parsedRetry > 0 ? Math.min(120, parsedRetry) : 12;
  return {
    jobId,
    ownerUserCode,
    status: 'rate_limited',
    provider,
    modelId,
    prompt,
    retryAfterSec,
    message: `${provider} đang quá tải (HTTP 429). Hệ thống sẽ tự động thử lại sau ${retryAfterSec}s.`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    videoUrl: '',
  };
}

/**
 * Loại bỏ toàn bộ khóa API, Worker URL nội bộ và URI upstream trước khi trả JSON về client.
 */
export function sanitizePublicRenderJobRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const {
    workerUrl: _w,
    _internalAuth,
    _internalVideoUri,
    savedFilePath: _sfp,
    apiKey: _k,
    workerToken: _wt,
    ...publicRecord
  } = record;
  return publicRecord;
}

/**
 * Tự động tải và lưu vĩnh viễn video thành phẩm (.mp4/.webm) về máy chủ SYNAPES STUDIO
 * tại `data/rendered_videos/{userCode}/{jobId}.mp4` để phát & xuất ổn định, không lo link upstream hết hạn.
 */
export async function persistRenderedVideoServer({
  record,
  dataDir = path.resolve(process.cwd(), 'data'),
  resolveAndValidateSafeUrl,
  safeOutboundFetch,
}) {
  if (!record || typeof record !== 'object') return record;
  if (record.status !== 'completed' || record.savedFilePath) {
    return record;
  }

  const sourceUrl = String(record._internalVideoUri || record.videoUrl || '').trim();
  if (!/^https:\/\//i.test(sourceUrl) || typeof safeOutboundFetch !== 'function') {
    return record;
  }

  try {
    if (typeof resolveAndValidateSafeUrl === 'function') {
      const safety = await resolveAndValidateSafeUrl(sourceUrl);
      if (!safety.ok) {
        return record;
      }
    }

    const headers = { Accept: 'video/*,*/*' };
    if (record._internalAuth?.provider === 'google-veo' && record._internalAuth?.apiKey) {
      headers['x-goog-api-key'] = record._internalAuth.apiKey;
    } else if (
      (record._internalAuth?.provider === 'custom-plugin-url' ||
        record._internalAuth?.provider === 'comfyui-kaggle-gpu') &&
      record._internalAuth?.apiKey
    ) {
      headers.Authorization = `Bearer ${record._internalAuth.apiKey}`;
    }

    const upRes = await safeOutboundFetch(sourceUrl, {
      method: 'GET',
      headers,
      timeoutMs: 45000,
      maxBytes: 80 * 1024 * 1024,
    });
    if (!upRes.ok) {
      return record;
    }

    const ab = await upRes.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length < 64) {
      return record;
    }

    const rawCt = String(upRes.headers?.get?.('content-type') || 'video/mp4').toLowerCase();
    const isWebm = rawCt.includes('webm') || /\.webm(\?|$)/i.test(sourceUrl);
    const ext = isWebm ? '.webm' : '.mp4';
    const contentType = isWebm ? 'video/webm' : 'video/mp4';

    const userDirName = String(record.ownerUserCode || 'PUBLIC')
      .trim()
      .toUpperCase()
      .replace(/[^A-Za-z0-9_-]/g, '_') || 'PUBLIC';
    const safeJobFile = String(record.jobId || `job_${Date.now()}`)
      .trim()
      .replace(/[^A-Za-z0-9_-]/g, '_');

    const targetDir = path.resolve(dataDir, 'rendered_videos', userDirName);
    fs.mkdirSync(targetDir, { recursive: true });
    const finalPath = path.join(targetDir, `${safeJobFile}${ext}`);
    const tmpPath = `${finalPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, finalPath);

    record.savedFilePath = finalPath;
    record.savedContentType = contentType;
    record.savedBytes = buf.length;
    record.upstreamVideoUrl = record.videoUrl;
    record.videoUrl = `/api/render-jobs/saved?jobId=${encodeURIComponent(record.jobId)}`;
    record.updatedAt = new Date().toISOString();
  } catch {
    // Giữ nguyên URL upstream nếu tải lưu local tạm thời lỗi mạng
  }

  return record;
}

/**
 * Điều phối tạo Job render video thật đa tầng (Zhipu, WaveSpeedAI, SiliconFlow, fal.ai, Veo, Runway, Kling, ComfyUI).
 */
export async function submitVideoAiJobServer(options) {
  const {
    provider: rawProvider = '',
    modelId: rawModelId = '',
    prompt: rawPrompt = '',
    negativePrompt: rawNegativePrompt = '',
    imageUrl: rawImageUrl = '',
    referenceImageUrls: rawReferenceImageUrls = [],
    endFrameImageUrl: rawEndFrameImageUrl = '',
    generateAudio = false,
    seed: rawSeed,
    takeIndex: rawTakeIndex,
    aspectRatio = '16:9',
    durationSec = 5,
    continuityLinkId: rawContinuityLinkId = '',
    seriesId: rawSeriesId = '',
    episodeIndex: rawEpisodeIndex,
    sealedDurationSec: rawSealedDurationSec,
    multiAi3dDetailTier: rawMultiAi3dDetailTier = '',
    apiKey: rawApiKey = '',
    workerUrl: rawWorkerUrl = '',
    workerToken: rawWorkerToken = '',
    endpointUrl: rawEndpointUrl = '',
    pollUrl: rawPollUrl = '',
    pollMethod: rawPollMethod = 'GET',
    authHeaderName: rawAuthHeaderName = 'Authorization',
    inputMapping = '',
    outputMapping = '',
    workflow,
    jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ownerUserCode = '',
    requireKey = false,
    resolveAndValidateSafeUrl,
    safeOutboundFetch,
  } = options || {};

  const prompt = String(rawPrompt || '').trim();
  if (!prompt) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EMPTY_PROMPT',
      error: 'Prompt render không được để trống.',
    };
  }

  const workerUrl = String(rawWorkerUrl || process.env.COMFYUI_WORKER_URL || '').trim();
  const endpointUrl = String(rawEndpointUrl || '').trim();
  const apiKey = String(rawApiKey || '').trim();
  const workerToken = String(rawWorkerToken || '').trim();
  const normalizedProvider = String(rawProvider || (workerUrl ? 'comfyui-kaggle-gpu' : '')).trim().toLowerCase();
  const resolvedFromEndpoint =
    normalizedProvider === 'custom-plugin-url' && endpointUrl
      ? resolveNormalizedVideoProvider('', endpointUrl)
      : normalizedProvider;
  const provider = resolvedFromEndpoint || (workerUrl ? 'comfyui-kaggle-gpu' : 'async-queue');

  if (workerUrl) {
    if (typeof resolveAndValidateSafeUrl === 'function') {
      const safety = await resolveAndValidateSafeUrl(workerUrl);
      if (!safety.ok) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'SSRF_BLOCKED_WORKER_URL',
          error: `Worker URL bị chặn bởi SSRF Guard (${safety.reason}).`,
        };
      }
    }
  }

  if (endpointUrl) {
    if (!/^https:\/\//i.test(endpointUrl)) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'SSRF_BLOCKED_WORKER_URL',
        error: 'Endpoint URL bắt buộc sử dụng HTTPS công khai.',
      };
    }
    if (typeof resolveAndValidateSafeUrl === 'function') {
      const safety = await resolveAndValidateSafeUrl(endpointUrl);
      if (!safety.ok) {
        return {
          ok: false,
          httpStatus: 403,
          code: 'SSRF_BLOCKED_WORKER_URL',
          error: `Endpoint URL bị chặn bởi SSRF Guard (${safety.reason}).`,
        };
      }
    }
  }

  const negativePrompt = String(rawNegativePrompt || '').trim().slice(0, 800);
  const continuityLinkId = String(rawContinuityLinkId || '').trim().slice(0, 80);
  const seriesId = String(rawSeriesId || '').trim().slice(0, 64);
  const safeEpisodeIndex =
    Number.isFinite(Number(rawEpisodeIndex)) && Number(rawEpisodeIndex) > 0
      ? Math.round(Number(rawEpisodeIndex))
      : undefined;
  const safeSealedDurationSec =
    Number.isFinite(Number(rawSealedDurationSec)) && Number(rawSealedDurationSec) > 0
      ? Math.min(10, Math.max(2, Number(rawSealedDurationSec)))
      : undefined;
  const multiAi3dDetailTier = String(rawMultiAi3dDetailTier || '').trim().slice(0, 32);
  const continuityMeta = {
    ...(continuityLinkId ? { continuityLinkId } : {}),
    ...(seriesId ? { seriesId } : {}),
    ...(safeEpisodeIndex ? { episodeIndex: safeEpisodeIndex } : {}),
    ...(safeSealedDurationSec ? { sealedDurationSec: safeSealedDurationSec } : {}),
    ...(multiAi3dDetailTier ? { multiAi3dDetailTier } : {}),
    ...(negativePrompt ? { negativePromptUsed: true } : {}),
  };

  // Legacy/unkeyed async queue compatibility (bảo toàn P0/P2 tests khi chỉ gửi { prompt })
  if (!requireKey && !apiKey && !workerUrl && !(provider === 'custom-plugin-url' && endpointUrl)) {
    const jobRecord = {
      jobId,
      ownerUserCode,
      status: 'queued',
      provider,
      modelId: rawModelId || '',
      prompt,
      ...continuityMeta,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      videoUrl: '',
    };
    return { ok: true, httpStatus: 202, jobRecord };
  }

  if (MANAGED_API_PROVIDERS.has(provider) && (!apiKey || apiKey.length < 8)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'MISSING_API_KEY',
      error: `Thiếu API Key hợp lệ cho nhà cung cấp "${provider}". Vui lòng gắn Key trong Cài đặt AI Engine.`,
    };
  }

  if (provider === 'comfyui-kaggle-gpu' && requireKey && !workerUrl) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'MISSING_WORKER_URL',
      error: 'Thiếu HTTPS Worker URL cho ComfyUI GPU Worker (ví dụ https://xxx.trycloudflare.com).',
    };
  }

  const parsedImg = normalizeMediaInputForProvider(rawImageUrl);
  const cleanImg = parsedImg ? parsedImg.raw : '';
  const parsedEndImg = normalizeMediaInputForProvider(rawEndFrameImageUrl);
  const cleanEndImg = parsedEndImg ? parsedEndImg.raw : '';
  const parsedRefs = Array.isArray(rawReferenceImageUrls)
    ? rawReferenceImageUrls
        .map((u) => normalizeMediaInputForProvider(u))
        .filter(Boolean)
        .slice(0, 4)
    : [];
  const cleanRefUrls = parsedRefs.map((r) => r.raw);
  const safeDuration = Math.min(10, Math.max(2, Number(durationSec) || 4));
  const safeSeed = Number.isFinite(Number(rawSeed)) && Number(rawSeed) > 0
    ? Math.round(Number(rawSeed))
    : undefined;
  const safeTakeIndex = Number.isFinite(Number(rawTakeIndex)) && Number(rawTakeIndex) > 0
    ? Math.round(Number(rawTakeIndex))
    : undefined;
  const wantAudio = Boolean(generateAudio);

  try {
    // ------------------------------------------------------------------------
    // TẦNG 1A: Zhipu AI BigModel — cogvideox-flash ($0 miễn phí T2V/I2V)
    // ------------------------------------------------------------------------
    if (provider === 'zhipu-cogvideox') {
      const modelId = String(rawModelId || 'cogvideox-flash').trim() || 'cogvideox-flash';
      const targetUrl = 'https://open.bigmodel.cn/api/paas/v4/videos/generations';
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          prompt,
          ...(cleanImg ? { image_url: cleanImg } : {}),
          with_audio: wantAudio,
        }),
        timeoutMs: 30000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `Zhipu CogVideoX lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.id || json?.request_id || '').trim();
      const pollUrl = `https://open.bigmodel.cn/api/paas/v4/async-result/${encodeURIComponent(upstreamId)}`;
      const immediateVideoUrl = String(json?.video_result?.[0]?.url || json?.video_url || '').trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: immediateVideoUrl ? 'completed' : 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: immediateVideoUrl,
        _internalAuth: {
          provider,
          apiKey,
          pollUrl,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 1B: WaveSpeedAI ($1.00 free signup credit)
    // ------------------------------------------------------------------------
    if (provider === 'wavespeed') {
      const defaultWaveModel = cleanImg
        ? 'wavespeed-ai/wan-2.2/i2v-480p'
        : 'wavespeed-ai/wan-2.2/t2v-480p';
      const modelId = sanitizeModelPath(rawModelId, defaultWaveModel);
      const targetUrl = `https://api.wavespeed.ai/api/v3/${modelId}`;
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          prompt,
          ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
          ...(cleanImg ? { image: cleanImg } : {}),
          ...(cleanEndImg ? { last_image: cleanEndImg } : {}),
          ...(safeSeed ? { seed: safeSeed } : {}),
          duration: safeDuration,
        }),
        timeoutMs: 30000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `WaveSpeedAI lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.data?.id || json?.id || '').trim();
      const pollUrl = String(
        json?.data?.urls?.get ||
          `https://api.wavespeed.ai/api/v3/predictions/${encodeURIComponent(upstreamId)}/result`
      ).trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 1C: SiliconFlow ($1 Global / ¥16 CN free trial)
    // ------------------------------------------------------------------------
    if (provider === 'siliconflow') {
      const baseOrigin = endpointUrl
        ? new URL(endpointUrl).origin
        : 'https://api.siliconflow.com';
      const defaultSfModel = cleanImg ? 'Wan-AI/Wan2.2-I2V-A14B' : 'Wan-AI/Wan2.2-T2V-A14B';
      const modelId = String(rawModelId || defaultSfModel).trim() || defaultSfModel;
      const imageSize = aspectRatio === '9:16' ? '720x1280' : '1280x720';
      const upRes = await safeOutboundFetch(`${baseOrigin}/v1/video/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          prompt,
          image_size: imageSize,
          ...(cleanImg ? { image: cleanImg } : {}),
          ...(cleanEndImg ? { last_image: cleanEndImg } : {}),
          ...(safeSeed ? { seed: safeSeed } : {}),
        }),
        timeoutMs: 30000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `SiliconFlow lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.requestId || json?.request_id || '').trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl: `${baseOrigin}/v1/video/status`,
          pollMethod: 'POST',
          upstreamId,
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 3A: fal.ai (BYOK đa model: Kling, Veo 3, Hailuo, Wan 2.2)
    // ------------------------------------------------------------------------
    if (provider === 'fal-ai') {
      const defaultFalModel = cleanImg
        ? 'fal-ai/kling-video/v1.6/standard/image-to-video'
        : 'fal-ai/kling-video/v1.6/standard/text-to-video';
      const modelId = sanitizeModelPath(rawModelId, defaultFalModel);
      const targetUrl = `https://queue.fal.run/${modelId}`;
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Key ${apiKey}`,
        },
        body: JSON.stringify({
          prompt,
          ...(cleanImg ? { image_url: cleanImg } : {}),
          ...(cleanEndImg ? { tail_image_url: cleanEndImg } : {}),
          ...(cleanRefUrls.length > 0 ? { reference_image_urls: cleanRefUrls } : {}),
          ...(wantAudio ? { generate_audio: true } : {}),
          ...(safeSeed ? { seed: safeSeed } : {}),
          duration: String(safeDuration),
          aspect_ratio: aspectRatio || '16:9',
        }),
        timeoutMs: 30000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `fal.ai lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.request_id || '').trim();
      const statusUrl = String(
        json?.status_url || `https://queue.fal.run/${modelId}/requests/${encodeURIComponent(upstreamId)}/status`
      ).trim();
      const responseUrl = String(
        json?.response_url || `https://queue.fal.run/${modelId}/requests/${encodeURIComponent(upstreamId)}`
      ).trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl: statusUrl,
          responseUrl,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 3B: Google Gemini API Veo 2 / Veo 3 (Paid Tier)
    // ------------------------------------------------------------------------
    if (provider === 'google-veo') {
      const modelId = String(rawModelId || 'veo-2.0-generate-001').trim() || 'veo-2.0-generate-001';
      const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:predictLongRunning`;
      const instanceObj = {
        prompt,
        ...(parsedImg?.kind === 'data'
          ? {
              image: {
                bytesBase64Encoded: parsedImg.base64,
                mimeType: parsedImg.mimeType,
              },
            }
          : {}),
        ...(parsedEndImg?.kind === 'data'
          ? {
              lastFrame: {
                bytesBase64Encoded: parsedEndImg.base64,
                mimeType: parsedEndImg.mimeType,
              },
            }
          : {}),
        ...(parsedRefs.length > 0
          ? {
              referenceImages: parsedRefs
                .filter((r) => r.kind === 'data')
                .map((r) => ({
                  image: { bytesBase64Encoded: r.base64, mimeType: r.mimeType },
                  referenceType: 'ASSET',
                })),
            }
          : {}),
      };
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          instances: [instanceObj],
          parameters: {
            aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
            durationSeconds: Math.min(8, Math.max(2, safeDuration)),
            ...(wantAudio ? { generateAudio: true } : {}),
          },
        }),
        timeoutMs: 30000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `Google Veo API lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const opName = String(json?.name || '').trim().replace(/^\/+/, '');
      const pollUrl = `https://generativelanguage.googleapis.com/v1beta/${opName}`;
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId: opName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 3C: RunwayML API (Gen-4 Turbo / Gen-3 Alpha Turbo)
    // ------------------------------------------------------------------------
    if (provider === 'runway') {
      if (CIRCUIT_BREAKERS.runway.isOpen()) {
        return {
          ok: false,
          httpStatus: 503,
          code: 'CIRCUIT_BREAKER_OPEN',
          error: 'RunwayML tạm ngắt mạch bảo vệ do lỗi liên tiếp từ nhà cung cấp. Vui lòng thử lại sau ít phút.',
        };
      }
      const modelId = String(rawModelId || 'gen4_turbo').trim() || 'gen4_turbo';
      const routePath = cleanImg ? 'image_to_video' : 'text_to_video';
      const targetUrl = `https://api.dev.runwayml.com/v1/${routePath}`;
      let upRes;
      try {
        upRes = await safeOutboundFetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'X-Runway-Version': '2024-11-06',
          },
          body: JSON.stringify({
            model: modelId,
            promptText: prompt,
            ...(cleanImg ? { promptImage: cleanImg } : {}),
            ratio: aspectRatio === '9:16' ? '720:1280' : '1280:720',
            duration: 5,
          }),
          timeoutMs: 30000,
        });
      } catch (err) {
        CIRCUIT_BREAKERS.runway.recordFailure();
        throw err;
      }
      if (upRes.status >= 500) {
        CIRCUIT_BREAKERS.runway.recordFailure();
      } else if (upRes.ok) {
        CIRCUIT_BREAKERS.runway.recordSuccess();
      }
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `RunwayML lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.id || '').trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl: `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(upstreamId)}`,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 3D: Kling Official API (AccessKey:SecretKey -> JWT HS256)
    // ------------------------------------------------------------------------
    if (provider === 'kling-official') {
      if (CIRCUIT_BREAKERS.kling.isOpen()) {
        return {
          ok: false,
          httpStatus: 503,
          code: 'CIRCUIT_BREAKER_OPEN',
          error: 'Kling Official tạm ngắt mạch bảo vệ do lỗi liên tiếp từ nhà cung cấp. Vui lòng thử lại sau ít phút.',
        };
      }
      const modelId = String(rawModelId || 'kling-v2-6').trim() || 'kling-v2-6';
      const endpointKind = cleanImg ? 'image2video' : 'text2video';
      const targetUrl = `https://api.klingai.com/v1/videos/${endpointKind}`;
      const jwtToken = buildKlingJwtToken(apiKey);
      let upRes;
      try {
        upRes = await safeOutboundFetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${jwtToken}`,
          },
          body: JSON.stringify({
            model_name: modelId,
            prompt,
            ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            ...(cleanImg ? { image: parsedImg?.kind === 'data' ? parsedImg.base64 : cleanImg } : {}),
            ...(cleanEndImg ? { image_tail: parsedEndImg?.kind === 'data' ? parsedEndImg.base64 : cleanEndImg } : {}),
            ...(wantAudio ? { sound: 'on' } : {}),
            duration: safeDuration >= 8 ? '10' : '5',
            aspect_ratio: aspectRatio === '9:16' ? '9:16' : '16:9',
          }),
          timeoutMs: 30000,
        });
      } catch (err) {
        CIRCUIT_BREAKERS.kling.recordFailure();
        throw err;
      }
      if (upRes.status >= 500) {
        CIRCUIT_BREAKERS.kling.recordFailure();
      } else if (upRes.ok) {
        CIRCUIT_BREAKERS.kling.recordSuccess();
      }
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            modelId,
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `Kling Official API lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }
      const upstreamId = String(json?.data?.task_id || json?.task_id || '').trim();
      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId,
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          pollUrl: `https://api.klingai.com/v1/videos/${endpointKind}/${encodeURIComponent(upstreamId)}`,
          pollMethod: 'GET',
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // CUSTOM PLUGIN URL / EXTERNAL WEB HOOK ADAPTER
    // ------------------------------------------------------------------------
    if (provider === 'custom-plugin-url') {
      const targetEndpoint = endpointUrl || workerUrl;
      if (!targetEndpoint || !/^https:\/\//i.test(targetEndpoint) || targetEndpoint.includes('your-custom-api.com')) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'INVALID_PLUGIN_URL',
          error: 'Vui lòng nhập Plugin Endpoint URL HTTPS thật (không dùng link mẫu your-custom-api.com).',
        };
      }
      if (typeof resolveAndValidateSafeUrl === 'function') {
        const safety = await resolveAndValidateSafeUrl(targetEndpoint);
        if (!safety.ok) {
          return {
            ok: false,
            httpStatus: 403,
            code: 'SSRF_BLOCKED_WORKER_URL',
            error: `Plugin URL bị chặn bởi SSRF Guard (${safety.reason}).`,
          };
        }
      }

      const payloadObj = renderPluginInputTemplate(inputMapping, {
        prompt,
        aspect_ratio: aspectRatio || '16:9',
        duration: safeDuration,
        image_url: cleanImg,
        model: rawModelId || 'custom-video',
      });

      const cleanAuthHeaderName =
        String(rawAuthHeaderName || 'Authorization')
          .replace(/[^a-zA-Z0-9-]/g, '')
          .slice(0, 64) || 'Authorization';
      const normalizedPollMethod = String(rawPollMethod || 'GET').trim().toUpperCase() === 'POST' ? 'POST' : 'GET';
      const reqHeaders = { 'Content-Type': 'application/json' };
      if (apiKey) {
        reqHeaders[cleanAuthHeaderName] =
          cleanAuthHeaderName.toLowerCase() === 'authorization' ? `Bearer ${apiKey}` : apiKey;
      }

      const upRes = await safeOutboundFetch(targetEndpoint, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(payloadObj),
        timeoutMs: 60000,
      });
      if (upRes.status === 429) {
        return {
          ok: true,
          httpStatus: 202,
          jobRecord: buildRateLimitedRecord(
            jobId,
            ownerUserCode,
            provider,
            rawModelId || 'custom-plugin',
            prompt,
            upRes.headers?.get?.('retry-after')
          ),
        };
      }
      const rawTxt = await upRes.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawTxt);
      } catch {
        json = null;
      }
      if (!upRes.ok) {
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_VIDEO_ERROR',
          error: `Custom Plugin URL lỗi (${extractUpstreamErrorMessage(json, rawTxt, upRes.status)})`,
        };
      }

      const syncVideoUrl = extractCommonVideoUrl(json, outputMapping);
      if (syncVideoUrl) {
        const jobRecord = {
          jobId,
          ownerUserCode,
          status: 'completed',
          provider,
          modelId: rawModelId || 'custom-plugin',
          prompt,
          upstreamId: String(json?.jobId || json?.task_id || json?.id || '').trim(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          videoUrl: syncVideoUrl,
          _internalAuth: { provider, apiKey },
        };
        return { ok: true, httpStatus: 202, jobRecord };
      }

      const upstreamId = String(
        json?.jobId || json?.task_id || json?.id || json?.request_id || json?.data?.task_id || json?.data?.id || ''
      ).trim();
      const rawPollCandidate = String(
        rawPollUrl ||
          json?.status_url ||
          json?.poll_url ||
          json?.urls?.get ||
          json?.data?.status_url ||
          json?.data?.poll_url ||
          json?.data?.urls?.get ||
          ''
      ).trim();
      let pollUrl = '';
      if (rawPollCandidate) {
        if (/^https:\/\//i.test(rawPollCandidate)) {
          pollUrl = rawPollCandidate;
        } else if (rawPollCandidate.startsWith('/')) {
          try {
            pollUrl = new URL(rawPollCandidate, targetEndpoint).href;
          } catch {
            pollUrl = '';
          }
        }
      } else if (upstreamId) {
        pollUrl = `${targetEndpoint.replace(/\/+$/, '')}/${encodeURIComponent(upstreamId)}`;
      }

      if (!pollUrl) {
        return {
          ok: false,
          httpStatus: 502,
          code: 'CUSTOM_PLUGIN_MISSING_OUTPUT',
          error:
            'Custom Plugin URL không trả về video_url, status_url/poll_url hoặc task_id để theo dõi tiến độ.',
        };
      }

      const jobRecord = {
        jobId,
        ownerUserCode,
        status: 'processing',
        provider,
        modelId: rawModelId || 'custom-plugin',
        prompt,
        upstreamId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        videoUrl: '',
        _internalAuth: {
          provider,
          apiKey,
          authHeaderName: cleanAuthHeaderName,
          pollUrl,
          pollMethod: normalizedPollMethod,
          outputMapping,
        },
      };
      return { ok: true, httpStatus: 202, jobRecord };
    }

    // ------------------------------------------------------------------------
    // TẦNG 1D: ComfyUI GPU Worker (Kaggle / Colab / Self-Host HTTPS)
    // ------------------------------------------------------------------------
    const jobRecord = {
      jobId,
      ownerUserCode,
      status: 'queued',
      provider,
      modelId: rawModelId || 'wan2.2-i2v-comfyui',
      prompt,
      ...(safeSeed ? { seed: safeSeed } : {}),
      ...(safeTakeIndex ? { takeIndex: safeTakeIndex } : {}),
      ...(cleanEndImg ? { hasEndFrame: true } : {}),
      ...(cleanRefUrls.length > 0 ? { referenceImageCount: cleanRefUrls.length } : {}),
      ...continuityMeta,
      workerUrl,
      ...(workerToken ? { _internalAuth: { provider, apiKey: workerToken, workerToken } } : {}),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      videoUrl: '',
    };

    if (workerUrl && /^https:\/\//i.test(workerUrl)) {
      try {
        let graphToSend = workflow;
        const uploadedFiles = [];

        if (!graphToSend) {
          const capabilities = await inspectComfyUiCapabilitiesServer({
            workerUrl,
            workerToken,
            resolveAndValidateSafeUrl,
            safeOutboundFetch,
          }).catch(() => null);

          let startImageName = '';
          let endImageName = '';
          const referenceImageNames = [];

          if (cleanImg) {
            const upStart = await uploadImageToComfyUiWorker({
              workerUrl,
              workerToken,
              imageInput: cleanImg,
              filenamePrefix: 'synapes_start',
              resolveAndValidateSafeUrl,
              safeOutboundFetch,
            });
            if (upStart.ok && upStart.name) {
              startImageName = upStart.name;
              uploadedFiles.push(upStart.name);
            } else if (String(upStart.error || '').includes('SSRF_BLOCKED')) {
              return {
                ok: false,
                httpStatus: 403,
                code: 'SSRF_BLOCKED_WORKER_URL',
                error: upStart.error,
              };
            }
          }

          if (cleanEndImg) {
            const upEnd = await uploadImageToComfyUiWorker({
              workerUrl,
              workerToken,
              imageInput: cleanEndImg,
              filenamePrefix: 'synapes_end',
              resolveAndValidateSafeUrl,
              safeOutboundFetch,
            });
            if (upEnd.ok && upEnd.name) {
              endImageName = upEnd.name;
              uploadedFiles.push(upEnd.name);
            }
          }

          for (let rIdx = 0; rIdx < Math.min(2, cleanRefUrls.length); rIdx += 1) {
            const upRef = await uploadImageToComfyUiWorker({
              workerUrl,
              workerToken,
              imageInput: cleanRefUrls[rIdx],
              filenamePrefix: `synapes_char${rIdx + 1}`,
              resolveAndValidateSafeUrl,
              safeOutboundFetch,
            });
            if (upRef.ok && upRef.name) {
              referenceImageNames.push(upRef.name);
              uploadedFiles.push(upRef.name);
            }
          }

          graphToSend = buildComfyUiPixarFlf2vGraph({
            prompt,
            ...(negativePrompt ? { negativePrompt } : {}),
            startImageName,
            endImageName,
            referenceImageNames,
            durationSec: safeDuration,
            aspectRatio: aspectRatio || '16:9',
            seed: safeSeed || 6122026,
            enableMmaudio: wantAudio,
            capabilities,
          });
          if (capabilities?.discoveredWanModel) {
            jobRecord.comfyAdaptedModel = capabilities.discoveredWanModel;
          }
          if (capabilities) {
            jobRecord.comfyCapabilitiesUsed = capabilities;
          }
        }

        const graphNodeCount =
          graphToSend && typeof graphToSend === 'object' ? Object.keys(graphToSend).length : 0;
        jobRecord.comfyUploadedFiles = uploadedFiles;
        jobRecord.comfyGraphNodesCount = graphNodeCount;

        const wRes = await safeOutboundFetch(`${workerUrl.replace(/\/+$/, '')}/prompt`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
          },
          body: JSON.stringify({
            prompt: graphToSend,
            client_id: jobId,
            extra_data: {
              extra_pnginfo: {
                synapes: {
                  duration_sec: safeDuration,
                  enable_mmaudio: wantAudio,
                  ...(cleanEndImg ? { end_image: cleanEndImg } : {}),
                  ...(cleanRefUrls.length > 0 ? { reference_images: cleanRefUrls } : {}),
                },
              },
            },
          }),
          timeoutMs: 30000,
        });
        if (wRes.ok) {
          const wJson = await wRes.json().catch(() => ({}));
          jobRecord.status = 'processing';
          jobRecord.upstreamPromptId = String(wJson?.prompt_id || '');
        }
      } catch (workerErr) {
        const errMsg = String(workerErr?.message || workerErr);
        if (errMsg.includes('SSRF_BLOCKED')) {
          return {
            ok: false,
            httpStatus: 403,
            code: 'SSRF_BLOCKED_WORKER_URL',
            error: errMsg,
          };
        }
        jobRecord.workerError = errMsg;
      }
    }

    return { ok: true, httpStatus: 202, jobRecord };
  } catch (err) {
    const errMsg = String(err?.message || err);
    if (errMsg.includes('SSRF_BLOCKED')) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'SSRF_BLOCKED_WORKER_URL',
        error: errMsg,
      };
    }
    return {
      ok: false,
      httpStatus: 502,
      code: 'UPSTREAM_NETWORK_ERROR',
      error: `Lỗi kết nối tới Video AI Provider (${provider}): ${errMsg}`,
    };
  }
}

async function assertSafePollUrl(url, resolveAndValidateSafeUrl) {
  if (!url || !/^https:\/\//i.test(url)) {
    throw new Error('SSRF_BLOCKED: Poll URL phải dùng giao thức HTTPS hợp lệ.');
  }
  if (typeof resolveAndValidateSafeUrl === 'function') {
    const safety = await resolveAndValidateSafeUrl(url);
    if (!safety.ok) {
      throw new Error(`SSRF_BLOCKED: Poll URL bị từ chối (${safety.reason}).`);
    }
  }
}

/**
 * Truy vấn trạng thái thực từ upstream Video AI Provider.
 */
export async function pollVideoAiJobServer({ record, resolveAndValidateSafeUrl, safeOutboundFetch }) {
  if (!record || typeof record !== 'object') return record;
  if (record.status === 'completed' || record.status === 'failed') {
    return record;
  }

  // ComfyUI Worker legacy/Tầng 1D polling
  if (record.workerUrl && record.upstreamPromptId && record.status === 'processing' && /^https:\/\//i.test(record.workerUrl)) {
    try {
      await assertSafePollUrl(record.workerUrl, resolveAndValidateSafeUrl);
      const comfyToken = String(record._internalAuth?.workerToken || record._internalAuth?.apiKey || '').trim();
      const histRes = await safeOutboundFetch(
        `${record.workerUrl.replace(/\/+$/, '')}/history/${encodeURIComponent(record.upstreamPromptId)}`,
        {
          method: 'GET',
          ...(comfyToken ? { headers: { Authorization: `Bearer ${comfyToken}` } } : {}),
          timeoutMs: 5000,
        }
      );
      if (histRes.ok) {
        const histJson = await histRes.json().catch(() => ({}));
        const entry = histJson?.[record.upstreamPromptId];
        const outputs = entry?.outputs && typeof entry.outputs === 'object' ? Object.values(entry.outputs) : [];
        for (const out of outputs) {
          const mediaList = [...(out?.gifs || []), ...(out?.videos || []), ...(out?.images || [])];
          const firstMedia = mediaList[0];
          if (firstMedia?.filename) {
            const q = new URLSearchParams({
              filename: String(firstMedia.filename),
              ...(firstMedia.subfolder ? { subfolder: String(firstMedia.subfolder) } : {}),
              ...(firstMedia.type ? { type: String(firstMedia.type) } : {}),
            });
            record.status = 'completed';
            record.videoUrl = `${record.workerUrl.replace(/\/+$/, '')}/view?${q.toString()}`;
            record.updatedAt = new Date().toISOString();
            break;
          }
        }
      }
    } catch {
      // Keep processing state on transient worker poll error
    }
    return record;
  }

  const authInfo = record._internalAuth;
  if (!authInfo || !authInfo.pollUrl) {
    const provLower = String(record.provider || '').toLowerCase();
    if (
      record.status === 'processing' &&
      (MANAGED_API_PROVIDERS.has(provLower) || provLower === 'custom-plugin-url')
    ) {
      record.status = 'failed';
      record.error =
        'Phiên theo dõi render bị gián đoạn do máy chủ vừa khởi động lại. Vui lòng gửi lại lệnh render cho phân cảnh này.';
      record.updatedAt = new Date().toISOString();
    }
    return record;
  }
  if (record.status !== 'processing' && record.status !== 'rate_limited') {
    return record;
  }

  const provider = authInfo.provider || record.provider;
  const apiKey = String(authInfo.apiKey || '').trim();
  const isFatalPollStatus = (status) =>
    status === 400 || status === 401 || status === 402 || status === 403 || status === 404 || status === 422;
  const failFastPollResponse = async (pRes, label) => {
    const rawTxt = await pRes.text().catch(() => '');
    let errJson;
    try {
      errJson = JSON.parse(rawTxt);
    } catch {
      errJson = null;
    }
    record.status = 'failed';
    record.error = `${label} từ chối kiểm tra tiến độ (${extractUpstreamErrorMessage(errJson, rawTxt, pRes.status)}).`;
    record.updatedAt = new Date().toISOString();
    return record;
  };

  try {
    await assertSafePollUrl(authInfo.pollUrl, resolveAndValidateSafeUrl);

    if (provider === 'custom-plugin-url') {
      const headers = { Accept: 'application/json' };
      const hdrName =
        String(authInfo.authHeaderName || 'Authorization')
          .replace(/[^a-zA-Z0-9-]/g, '')
          .slice(0, 64) || 'Authorization';
      if (apiKey) {
        headers[hdrName] = hdrName.toLowerCase() === 'authorization' ? `Bearer ${apiKey}` : apiKey;
      }
      const pMethod = String(authInfo.pollMethod || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: pMethod,
        headers,
        ...(pMethod === 'POST' && record.upstreamId ? { body: JSON.stringify({ id: record.upstreamId, jobId: record.upstreamId }) } : {}),
        timeoutMs: 12000,
      });
      if (pRes.status === 429) {
        record.status = 'rate_limited';
        record.retryAfterSec = Number.parseInt(String(pRes.headers?.get?.('retry-after') || ''), 10) || 12;
        record.updatedAt = new Date().toISOString();
        return record;
      }
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'Custom Plugin URL');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const rawState = String(json?.status || json?.task_status || json?.state || '').toLowerCase();
      const extractedUrl = extractCommonVideoUrl(json, authInfo.outputMapping);
      if (extractedUrl) {
        record.status = 'completed';
        record.videoUrl = extractedUrl;
      } else if (rawState === 'failed' || rawState === 'error' || rawState === 'cancelled') {
        record.status = 'failed';
        record.error = String(json?.error?.message || json?.message || json?.error || 'Custom Plugin URL xử lý thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'zhipu-cogvideox') {
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        timeoutMs: 12000,
      });
      if (pRes.status === 429) {
        record.status = 'rate_limited';
        record.retryAfterSec = Number.parseInt(String(pRes.headers?.get?.('retry-after') || ''), 10) || 12;
        record.updatedAt = new Date().toISOString();
        return record;
      }
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'Zhipu CogVideoX');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const taskStatus = String(json?.task_status || '').toUpperCase();
      if (taskStatus === 'SUCCESS') {
        const vUrl = String(json?.video_result?.[0]?.url || json?.video_url || '').trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'Zhipu trả về SUCCESS nhưng không có URL video.';
        }
      } else if (taskStatus === 'FAIL' || taskStatus === 'FAILED') {
        record.status = 'failed';
        record.error = String(json?.error?.message || json?.message || 'Zhipu CogVideoX xử lý thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'wavespeed') {
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        timeoutMs: 12000,
      });
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'WaveSpeedAI');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const wsStatus = String(json?.data?.status || json?.status || '').toLowerCase();
      if (wsStatus === 'completed' || wsStatus === 'succeeded') {
        const vUrl = String(json?.data?.outputs?.[0] || json?.outputs?.[0] || '').trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'WaveSpeedAI hoàn tất nhưng thiếu đường dẫn output.';
        }
      } else if (wsStatus === 'failed' || wsStatus === 'error') {
        record.status = 'failed';
        record.error = String(json?.data?.error || json?.error || 'WaveSpeedAI render thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'siliconflow') {
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ requestId: authInfo.upstreamId || record.upstreamId }),
        timeoutMs: 12000,
      });
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'SiliconFlow');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const sfStatus = String(json?.status || '').toLowerCase();
      if (sfStatus === 'succeed' || sfStatus === 'succeeded' || sfStatus === 'completed') {
        const vUrl = String(json?.results?.videos?.[0]?.url || json?.video_url || '').trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'SiliconFlow hoàn tất nhưng không có URL video.';
        }
      } else if (sfStatus === 'failed' || sfStatus === 'error') {
        record.status = 'failed';
        record.error = String(json?.reason || json?.message || 'SiliconFlow render thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'fal-ai') {
      const sRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: { Authorization: `Key ${apiKey}`, Accept: 'application/json' },
        timeoutMs: 12000,
      });
      if (!sRes.ok) {
        if (isFatalPollStatus(sRes.status)) return await failFastPollResponse(sRes, 'fal.ai');
        return record;
      }
      const sJson = await sRes.json().catch(() => null);
      const falStatus = String(sJson?.status || '').toUpperCase();
      if (falStatus === 'COMPLETED') {
        const resultTarget = authInfo.responseUrl || authInfo.pollUrl.replace(/\/status$/, '');
        await assertSafePollUrl(resultTarget, resolveAndValidateSafeUrl);
        const rRes = await safeOutboundFetch(resultTarget, {
          method: 'GET',
          headers: { Authorization: `Key ${apiKey}`, Accept: 'application/json' },
          timeoutMs: 15000,
        });
        const rJson = await rRes.json().catch(() => null);
        const vUrl = String(
          rJson?.video?.url || rJson?.data?.video?.url || rJson?.output?.url || ''
        ).trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'fal.ai hoàn tất nhưng chưa trả về video URL.';
        }
      } else if (falStatus === 'FAILED' || falStatus === 'CANCELLED') {
        record.status = 'failed';
        record.error = String(sJson?.error || 'fal.ai xử lý thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'google-veo') {
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey, Accept: 'application/json' },
        timeoutMs: 15000,
      });
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'Google Veo');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      if (json?.done === true) {
        if (json?.error) {
          record.status = 'failed';
          record.error = String(json.error?.message || 'Google Veo tạo video thất bại.');
        } else {
          const rawUri = String(
            json?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
              json?.response?.generatedSamples?.[0]?.video?.uri ||
              ''
          ).trim();
          if (rawUri && /^https:\/\//i.test(rawUri)) {
            await assertSafePollUrl(rawUri, resolveAndValidateSafeUrl);
            record._internalVideoUri = rawUri;
            record.status = 'completed';
            record.videoUrl = `/api/render-jobs/media?jobId=${encodeURIComponent(record.jobId)}`;
          } else {
            record.status = 'failed';
            record.error = 'Google Veo hoàn tất nhưng thiếu video URI hợp lệ.';
          }
        }
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'runway') {
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-Runway-Version': '2024-11-06',
          Accept: 'application/json',
        },
        timeoutMs: 12000,
      });
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'RunwayML');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const rwStatus = String(json?.status || '').toUpperCase();
      if (rwStatus === 'SUCCEEDED') {
        const vUrl = String(json?.output?.[0] || '').trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'RunwayML hoàn tất nhưng thiếu video output.';
        }
      } else if (rwStatus === 'FAILED' || rwStatus === 'CANCELLED') {
        record.status = 'failed';
        record.error = String(json?.failure || json?.failureCode || 'RunwayML render thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }

    if (provider === 'kling-official') {
      const jwtToken = buildKlingJwtToken(apiKey);
      const pRes = await safeOutboundFetch(authInfo.pollUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${jwtToken}`,
          Accept: 'application/json',
        },
        timeoutMs: 12000,
      });
      if (!pRes.ok) {
        if (isFatalPollStatus(pRes.status)) return await failFastPollResponse(pRes, 'Kling Official');
        return record;
      }
      const json = await pRes.json().catch(() => null);
      const kStatus = String(json?.data?.task_status || '').toLowerCase();
      if (kStatus === 'succeed' || kStatus === 'succeeded') {
        const vUrl = String(json?.data?.task_result?.videos?.[0]?.url || '').trim();
        if (vUrl) {
          record.status = 'completed';
          record.videoUrl = vUrl;
        } else {
          record.status = 'failed';
          record.error = 'Kling Official hoàn tất nhưng thiếu video URL.';
        }
      } else if (kStatus === 'failed') {
        record.status = 'failed';
        record.error = String(json?.data?.task_status_msg || 'Kling Official render thất bại.');
      }
      record.updatedAt = new Date().toISOString();
      return record;
    }
  } catch (pollErr) {
    const errMsg = String(pollErr?.message || pollErr);
    if (errMsg.includes('SSRF_BLOCKED')) {
      record.status = 'failed';
      record.error = errMsg;
      record.updatedAt = new Date().toISOString();
    }
  }

  return record;
}
