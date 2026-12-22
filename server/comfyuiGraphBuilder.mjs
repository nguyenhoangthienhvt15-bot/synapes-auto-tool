import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const COMFYUI_REQUIRED_NODES = [
  'CheckpointLoaderSimple',
  'IPAdapterFaceID',
  'WanVideoModelLoader',
  'WanVideoFirstLastFrameEncode',
  'MMAudioSampler',
  'VHS_VideoCombine',
];

const COMFY_CAPABILITIES_CACHE = new Map();

function pickFirstMatchingModel(list, preferredPatterns = []) {
  if (!Array.isArray(list) || list.length === 0) return '';
  const cleanList = list.map((x) => String(x || '').trim()).filter(Boolean);
  for (const pat of preferredPatterns) {
    const found = cleanList.find((item) => pat.test(item));
    if (found) return found;
  }
  return cleanList[0] || '';
}

export function extractComfyCapabilitiesFromObjectInfo(objJson) {
  if (!objJson || typeof objJson !== 'object' || Object.keys(objJson).length === 0) {
    return null;
  }
  const keys = Object.keys(objJson);
  const hasComfyNodeSchema = keys.some((k) =>
    /Loader|Sampler|Encode|Combine|LoadImage|CLIP|KSampler/i.test(k)
  );
  if (!hasComfyNodeSchema) {
    return null;
  }
  const wanChoices = objJson?.WanVideoModelLoader?.input?.required?.model?.[0];
  const ckptChoices = objJson?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];

  const discoveredWanModel = pickFirstMatchingModel(wanChoices, [
    /flf2v/i,
    /wan.*2.*i2v/i,
    /wan.*i2v/i,
    /wan/i,
  ]);
  const discoveredCheckpoint = pickFirstMatchingModel(ckptChoices, [
    /flux.*schnell/i,
    /flux/i,
  ]);

  return {
    discoveredWanModel,
    discoveredCheckpoint,
    hasFlf2vEncode: keys.includes('WanVideoFirstLastFrameEncode'),
    hasI2vEncode: keys.includes('WanVideoImageToVideoEncode'),
    hasIpAdapter: keys.includes('IPAdapterFaceID'),
    hasMmaudio: keys.includes('MMAudioSampler'),
    hasVhsCombine: keys.includes('VHS_VideoCombine'),
    totalNodes: keys.length,
  };
}

/**
 * Inspects a live ComfyUI worker's `/object_info` (with 60s cache per URL) so Synapes can
 * automatically adapt model filenames and gracefully degrade optional custom nodes.
 */
export async function inspectComfyUiCapabilitiesServer({
  workerUrl,
  workerToken = '',
  resolveAndValidateSafeUrl,
  safeOutboundFetch,
  bypassCache = false,
}) {
  const cleanWorker = String(workerUrl || '').trim().replace(/\/+$/, '');
  if (!cleanWorker || !/^https:\/\//i.test(cleanWorker) || typeof safeOutboundFetch !== 'function') {
    return null;
  }

  const cached = COMFY_CAPABILITIES_CACHE.get(cleanWorker);
  if (!bypassCache && cached && Date.now() - cached.ts < 60000) {
    return cached.capabilities;
  }

  if (typeof resolveAndValidateSafeUrl === 'function') {
    const safety = await resolveAndValidateSafeUrl(cleanWorker);
    if (!safety.ok) return null;
  }

  try {
    const res = await safeOutboundFetch(`${cleanWorker}/object_info`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
      },
      timeoutMs: 6000,
    });
    if (!res?.ok) return null;
    const objJson = await res.json().catch(() => null);
    const capabilities = extractComfyCapabilitiesFromObjectInfo(objJson);
    if (capabilities) {
      COMFY_CAPABILITIES_CACHE.set(cleanWorker, { ts: Date.now(), capabilities });
    }
    return capabilities;
  } catch {
    return null;
  }
}

function snapToMultipleOf16(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(256, Math.min(1280, Math.round(n / 16) * 16));
}

function parseImageBufferFromInput(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(
    String(dataUrl || '').trim()
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64 = match[2].replace(/[\r\n\s]+/g, '');
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  return { mimeType, buffer: Buffer.from(base64, 'base64'), ext };
}

/**
 * Uploads an input Data URI or safe HTTPS image URL to a live ComfyUI worker's `/upload/image`
 * endpoint using multipart/form-data so LoadImage nodes receive a valid filename in `input/`.
 */
export async function uploadImageToComfyUiWorker({
  workerUrl,
  workerToken = '',
  imageInput = '',
  filenamePrefix = 'synapes_ref',
  resolveAndValidateSafeUrl,
  safeOutboundFetch,
}) {
  const raw = String(imageInput || '').trim();
  const cleanWorker = String(workerUrl || '').trim().replace(/\/+$/, '');
  if (!raw || !cleanWorker) return { ok: false, error: 'Thiếu ảnh hoặc URL ComfyUI Worker.' };

  if (typeof safeOutboundFetch !== 'function') {
    return { ok: false, error: 'Thiếu safeOutboundFetch để upload ảnh sang ComfyUI.' };
  }

  let imgBuf;
  let mimeType = 'image/png';
  let ext = 'png';

  const parsedData = parseImageBufferFromInput(raw);
  if (parsedData) {
    imgBuf = parsedData.buffer;
    mimeType = parsedData.mimeType;
    ext = parsedData.ext;
  } else if (/^https:\/\//i.test(raw)) {
    if (typeof resolveAndValidateSafeUrl === 'function') {
      const safety = await resolveAndValidateSafeUrl(raw);
      if (!safety.ok) {
        return { ok: false, error: `SSRF_BLOCKED: Ảnh tham chiếu bị chặn (${safety.reason}).` };
      }
    }
    try {
      const dlRes = await safeOutboundFetch(raw, {
        method: 'GET',
        headers: { Accept: 'image/png,image/jpeg,image/webp' },
        timeoutMs: 15000,
      });
      if (!dlRes.ok) {
        return { ok: false, error: `Không tải được ảnh tham chiếu (HTTP ${dlRes.status}).` };
      }
      const ab = await dlRes.arrayBuffer();
      imgBuf = Buffer.from(ab);
      const ct = String(dlRes.headers?.get?.('content-type') || '').toLowerCase();
      if (ct.includes('jpeg') || ct.includes('jpg')) {
        mimeType = 'image/jpeg';
        ext = 'jpg';
      } else if (ct.includes('webp')) {
        mimeType = 'image/webp';
        ext = 'webp';
      }
    } catch (err) {
      return { ok: false, error: `Lỗi tải ảnh tham chiếu: ${String(err?.message || err)}` };
    }
  } else {
    return { ok: false, error: 'Định dạng ảnh upload sang ComfyUI không hợp lệ.' };
  }

  if (!imgBuf || imgBuf.length < 8) {
    return { ok: false, error: 'Tệp ảnh tham chiếu rỗng.' };
  }

  const filename = `${filenamePrefix}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}.${ext}`;
  const form = new FormData();
  form.append('image', new Blob([imgBuf], { type: mimeType }), filename);
  form.append('overwrite', 'true');
  form.append('type', 'input');

  try {
    const upRes = await safeOutboundFetch(`${cleanWorker}/upload/image`, {
      method: 'POST',
      headers: {
        ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
      },
      body: form,
      timeoutMs: 25000,
    });
    if (!upRes.ok) {
      const errTxt = await upRes.text().catch(() => '');
      return {
        ok: false,
        httpStatus: upRes.status,
        error: `ComfyUI /upload/image lỗi HTTP ${upRes.status}: ${errTxt.slice(0, 160)}`,
      };
    }
    const upJson = await upRes.json().catch(() => ({}));
    return {
      ok: true,
      name: String(upJson?.name || filename),
      subfolder: String(upJson?.subfolder || ''),
    };
  } catch (err) {
    return { ok: false, error: `Lỗi upload sang ComfyUI /upload/image: ${String(err?.message || err)}` };
  }
}

function loadDefaultFlf2vTemplate() {
  const wfPath = path.resolve(process.cwd(), 'workflows', 'comfyui_pixar_3d_flf2v_mmaudio_free.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(wfPath, 'utf8'));
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // Fallback minimal template in memory if file read fails
  }
  return {};
}

/**
 * Builds a pure numeric ComfyUI API prompt graph for Pixar 3D Multi-Character FLF2V + MMAudio
 * compatible with real ComfyUI `POST /prompt` validation (no `_meta` / string keys).
 */
export function buildComfyUiPixarFlf2vGraph({
  prompt,
  negativePrompt = 'text overlay, subtitles, watermark, deformed fingers, merged limbs, 2d flat vector',
  startImageName = '',
  endImageName = '',
  referenceImageNames = [],
  durationSec = 4,
  aspectRatio = '16:9',
  seed = 6122026,
  enableMmaudio = true,
  foleyPrompt = 'cartoon slapstick pond water splash, rubbery boing recoil, comedic swamp foley SFX, no speech',
  capabilities = null,
}) {
  const baseTpl = loadDefaultFlf2vTemplate();
  const numericGraph = {};
  for (const [key, val] of Object.entries(baseTpl)) {
    if (/^\d+$/.test(key) && val && typeof val === 'object') {
      numericGraph[key] = structuredClone(val);
    }
  }

  const width =
    aspectRatio === '9:16'
      ? snapToMultipleOf16(544, 544)
      : aspectRatio === '4:3-pillarbox'
        ? snapToMultipleOf16(768, 768)
        : snapToMultipleOf16(832, 832);
  const height =
    aspectRatio === '9:16'
      ? snapToMultipleOf16(960, 960)
      : aspectRatio === '4:3-pillarbox'
        ? snapToMultipleOf16(576, 576)
        : snapToMultipleOf16(480, 480);

  const clampedDuration = Math.max(2, Math.min(10, Number(durationSec) || 4));
  // Wan 2.1/2.2 requires 4k + 1 frame count (e.g. 17, 33, 49, 65, 81)
  const rawFrames = Math.round(clampedDuration * 16) + 1;
  const numFrames = Math.max(17, Math.min(129, Math.round((rawFrames - 1) / 4) * 4 + 1));
  const safeSeed = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Math.round(Number(seed)) : 6122026;

  if (numericGraph['2']?.inputs) {
    numericGraph['2'].inputs.text = String(prompt || '').trim();
  }
  if (numericGraph['3']?.inputs) {
    numericGraph['3'].inputs.text = String(negativePrompt || '').trim();
  }

  if (capabilities?.discoveredCheckpoint && numericGraph['1']?.inputs) {
    numericGraph['1'].inputs.ckpt_name = capabilities.discoveredCheckpoint;
  }
  if (capabilities?.discoveredWanModel && numericGraph['11']?.inputs) {
    numericGraph['11'].inputs.model = capabilities.discoveredWanModel;
  }

  const refs = Array.isArray(referenceImageNames) ? referenceImageNames.filter(Boolean) : [];
  const primaryRefName = refs[0] || startImageName;
  const secondaryRefName = refs[1] || '';
  const allowIpAdapter = capabilities?.hasIpAdapter !== false;

  if (primaryRefName && allowIpAdapter) {
    if (numericGraph['4']?.inputs) numericGraph['4'].inputs.image = primaryRefName;
    if (secondaryRefName && numericGraph['5']?.inputs) {
      numericGraph['5'].inputs.image = secondaryRefName;
    } else {
      delete numericGraph['5'];
      delete numericGraph['6'];
      if (numericGraph['7']?.inputs) {
        numericGraph['7'].inputs.image = ['4', 0];
      }
    }
  } else {
    // Bypass IPAdapter cleanly when unused or node unavailable on worker
    delete numericGraph['4'];
    delete numericGraph['5'];
    delete numericGraph['6'];
    delete numericGraph['7'];
    if (numericGraph['8']?.inputs) {
      numericGraph['8'].inputs.model = ['1', 0];
    }
  }

  if (numericGraph['18']?.inputs) {
    numericGraph['18'].inputs.width = width;
    numericGraph['18'].inputs.height = height;
  }

  if (numericGraph['8']?.inputs) {
    numericGraph['8'].inputs.seed = safeSeed;
  }

  // Start frame node wiring: if an explicit startImageName was uploaded, load it as start image
  // (using node "17") rather than relying solely on Flux output, so I2V locks onto the keyframe.
  let startImageRef = ['9', 0];
  if (startImageName) {
    numericGraph['17'] = {
      class_type: 'LoadImage',
      inputs: { image: startImageName },
    };
    startImageRef = ['17', 0];
  }

  const canUseFlf2v = Boolean(endImageName) && capabilities?.hasFlf2vEncode !== false;
  if (canUseFlf2v) {
    if (numericGraph['10']?.inputs) {
      numericGraph['10'].inputs.image = endImageName;
    }
    if (numericGraph['12']?.inputs) {
      numericGraph['12'].class_type = 'WanVideoFirstLastFrameEncode';
      numericGraph['12'].inputs.start_image = startImageRef;
      numericGraph['12'].inputs.end_image = ['10', 0];
      numericGraph['12'].inputs.width = width;
      numericGraph['12'].inputs.height = height;
      numericGraph['12'].inputs.num_frames = numFrames;
    }
  } else {
    delete numericGraph['10'];
    if (numericGraph['12']?.inputs) {
      numericGraph['12'].class_type = 'WanVideoImageToVideoEncode';
      numericGraph['12'].inputs = {
        vae: ['11', 1],
        start_image: startImageRef,
        width,
        height,
        num_frames: numFrames,
        noise_aug_strength: 0.02,
      };
    }
  }

  if (numericGraph['13']?.inputs) {
    numericGraph['13'].inputs.seed = safeSeed;
  }

  const allowMmaudio = Boolean(enableMmaudio) && capabilities?.hasMmaudio !== false;
  if (allowMmaudio && numericGraph['15']?.inputs) {
    numericGraph['15'].inputs.prompt = String(foleyPrompt || numericGraph['15'].inputs.prompt).trim();
    numericGraph['15'].inputs.duration = clampedDuration;
    numericGraph['15'].inputs.seed = safeSeed;
  } else {
    delete numericGraph['15'];
    if (numericGraph['16']?.inputs) {
      delete numericGraph['16'].inputs.audio;
    }
  }

  return numericGraph;
}

/**
 * Builds a clean numeric ComfyUI API graph for $0 Flux.1-schnell Keyframe generation
 * (+ optional IPAdapter character reference binding).
 */
export function buildComfyUiFluxKeyframeGraph({
  prompt,
  negativePrompt = 'blurry, watermark, random text, subtitles, deformed face, 2d flat vector',
  width = 1280,
  height = 720,
  seed = 6122026,
  referenceImageNames = [],
}) {
  const safeW = snapToMultipleOf16(width, 1024);
  const safeH = snapToMultipleOf16(height, 576);
  const safeSeed = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Math.round(Number(seed)) : 6122026;
  const firstRef = Array.isArray(referenceImageNames) ? referenceImageNames.find(Boolean) : '';

  const graph = {
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: 'flux1-schnell-fp8.safetensors' },
    },
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: { text: String(prompt || '').trim(), clip: ['1', 1] },
    },
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: { text: String(negativePrompt || '').trim(), clip: ['1', 1] },
    },
    '4': {
      class_type: 'EmptyLatentImage',
      inputs: { width: safeW, height: safeH, batch_size: 1 },
    },
    '7': {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['4', 0],
        seed: safeSeed,
        steps: 4,
        cfg: 1.0,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1.0,
      },
    },
    '8': {
      class_type: 'VAEDecode',
      inputs: { samples: ['7', 0], vae: ['1', 2] },
    },
    '9': {
      class_type: 'SaveImage',
      inputs: { images: ['8', 0], filename_prefix: 'synapes_keyframe' },
    },
  };

  if (firstRef) {
    graph['5'] = {
      class_type: 'LoadImage',
      inputs: { image: firstRef },
    };
    graph['6'] = {
      class_type: 'IPAdapterFaceID',
      inputs: {
        model: ['1', 0],
        image: ['5', 0],
        weight: 0.85,
        weight_faceidv2: 0.9,
        start_at: 0.0,
        end_at: 1.0,
      },
    };
    graph['7'].inputs.model = ['6', 0];
  }

  return graph;
}

/**
 * Probes a remote ComfyUI Worker's `/system_stats` and `/object_info` to verify GPU VRAM
 * and exact custom node availability (Zero Fake Activity).
 */
export async function checkComfyUiWorkerHealthServer({
  workerUrl,
  workerToken = '',
  resolveAndValidateSafeUrl,
  safeOutboundFetch,
}) {
  const cleanWorker = String(workerUrl || '').trim().replace(/\/+$/, '');
  if (!cleanWorker || !/^https:\/\//i.test(cleanWorker)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_WORKER_URL',
      error: 'Vui lòng nhập ComfyUI Worker HTTPS URL hợp lệ.',
    };
  }
  if (typeof resolveAndValidateSafeUrl === 'function') {
    const safety = await resolveAndValidateSafeUrl(cleanWorker);
    if (!safety.ok) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'SSRF_BLOCKED_WORKER_URL',
        error: `ComfyUI Worker URL bị chặn bởi SSRF Guard (${safety.reason}).`,
      };
    }
  }
  if (typeof safeOutboundFetch !== 'function') {
    return {
      ok: false,
      httpStatus: 500,
      code: 'MISSING_FETCH_CLIENT',
      error: 'Thiếu safeOutboundFetch để kiểm tra Worker.',
    };
  }

  const headers = {
    Accept: 'application/json',
    ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
  };

  try {
    const [statsRes, objRes] = await Promise.all([
      safeOutboundFetch(`${cleanWorker}/system_stats`, { method: 'GET', headers, timeoutMs: 10000 }),
      safeOutboundFetch(`${cleanWorker}/object_info`, { method: 'GET', headers, timeoutMs: 12000 }),
    ]);

    if (!statsRes.ok) {
      return {
        ok: false,
        httpStatus: statsRes.status >= 400 ? statsRes.status : 502,
        code: 'WORKER_UNREACHABLE',
        error: `ComfyUI /system_stats trả lỗi HTTP ${statsRes.status}. Hãy kiểm tra Tunnel Kaggle còn hoạt động không.`,
      };
    }

    const statsJson = await statsRes.json().catch(() => ({}));
    const objJson = objRes.ok ? await objRes.json().catch(() => ({})) : {};
    const devices = Array.isArray(statsJson?.devices) ? statsJson.devices : [];
    const gpuSummary = devices.map((d) => ({
      name: String(d?.name || d?.type || 'GPU'),
      vramTotalGb: d?.vram_total ? Number((Number(d.vram_total) / (1024 ** 3)).toFixed(2)) : 0,
      vramFreeGb: d?.vram_free ? Number((Number(d.vram_free) / (1024 ** 3)).toFixed(2)) : 0,
    }));

    const availableNodeKeys = objJson && typeof objJson === 'object' ? Object.keys(objJson) : [];
    const nodeCapabilities = COMFYUI_REQUIRED_NODES.map((nodeName) => ({
      node: nodeName,
      installed: availableNodeKeys.includes(nodeName),
    }));

    const readyForFlf2v = [
      'CheckpointLoaderSimple',
      'WanVideoModelLoader',
      'WanVideoFirstLastFrameEncode',
      'VHS_VideoCombine',
    ].every((n) => availableNodeKeys.includes(n));
    const readyForMmaudio = availableNodeKeys.includes('MMAudioSampler');

    return {
      ok: true,
      httpStatus: 200,
      workerVersion: String(statsJson?.system?.comfyui_version || ''),
      gpus: gpuSummary,
      totalRegisteredNodes: availableNodeKeys.length,
      nodeCapabilities,
      readyForFlf2v,
      readyForMmaudio,
    };
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes('SSRF_BLOCKED')) {
      return { ok: false, httpStatus: 403, code: 'SSRF_BLOCKED_WORKER_URL', error: msg };
    }
    return {
      ok: false,
      httpStatus: 502,
      code: 'WORKER_CONNECTION_ERROR',
      error: `Không kết nối được tới ComfyUI Worker: ${msg}`,
    };
  }
}
