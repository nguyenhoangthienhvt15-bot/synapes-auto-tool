import crypto from 'node:crypto';
import {
  uploadImageToComfyUiWorker,
  buildComfyUiFluxKeyframeGraph,
} from './comfyuiGraphBuilder.mjs';

/**
 * 100% Free ($0) Storyboard Keyframe & Character Sheet Pre-Pass Service.
 * Zero Fake Activity: returns real HTTP errors on missing prompt/SSRF/upstream outage
 * and never substitutes Unsplash or placeholder stock images.
 */

export const FREE_IMAGE_KEYFRAME_CATALOG = [
  {
    id: 'pollinations-flux',
    tier: 1,
    name: 'Pollinations Flux ($0 Public)',
    freeDetail: 'Miễn phí $0 không cần API Key hoặc đăng ký thẻ (Flux public endpoint)',
    requiresApiKey: false,
    requiresWorkerUrl: false,
    defaultModel: 'flux',
    supportsReferenceImage: false,
  },
  {
    id: 'huggingface-flux',
    tier: 1,
    name: 'HuggingFace Inference (FLUX.1-schnell)',
    freeDetail: 'Miễn phí $0 qua Free HF Token (black-forest-labs/FLUX.1-schnell)',
    requiresApiKey: true,
    requiresWorkerUrl: false,
    defaultModel: 'black-forest-labs/FLUX.1-schnell',
    supportsReferenceImage: false,
  },
  {
    id: 'gemini-free-image',
    tier: 1,
    name: 'Gemini 2.0 Flash Image (AI Studio Free Tier)',
    freeDetail: 'Miễn phí $0 qua Google AI Studio Free Key (hỗ trợ multi-ref ảnh nhân vật)',
    requiresApiKey: true,
    requiresWorkerUrl: false,
    defaultModel: 'gemini-2.0-flash-exp-image-generation',
    supportsReferenceImage: true,
  },
  {
    id: 'comfyui-kaggle-gpu',
    tier: 1,
    name: 'ComfyUI Flux + IP-Adapter (Kaggle Free 30h/tuần)',
    freeDetail: 'Miễn phí $0 trên GPU Kaggle Dual-T4 (hỗ trợ FaceID/IP-Adapter đa nhân vật)',
    requiresApiKey: false,
    requiresWorkerUrl: true,
    defaultModel: 'flux1-schnell-fp8',
    supportsReferenceImage: true,
  },
];

function isValidImageBuffer(buf) {
  if (!buf || buf.length < 16) return false;
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function parseDataUrlImage(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(
    String(dataUrl || '').trim()
  );
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64 = match[2].replace(/[\r\n\s]+/g, '');
  return { mimeType, base64 };
}

export function buildPixarKeyframePrompt({
  prompt,
  characterAnchors = [],
  cameraAngle = '',
  lightingStyle = '',
  isCharacterSheet = false,
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) return '';
  const anchorsText = Array.isArray(characterAnchors)
    ? characterAnchors
        .map((a) => String(a || '').trim())
        .filter(Boolean)
        .slice(0, 4)
        .join('; ')
    : '';
  const parts = [
    cleanPrompt,
    isCharacterSheet
      ? '3D Pixar DreamWorks character turnaround sheet, front and 3/4 view, clean neutral studio backdrop, crisp silhouette, expressive oversized eyes, PBR skin/fur micro-detail'
      : '3D Pixar theatrical animation still, tactile PBR materials, subsurface scattering, volumetric rim lighting, shallow depth of field bokeh, expressive character acting',
    anchorsText ? `Locked characters: ${anchorsText}` : '',
    cameraAngle ? `camera framing: ${cameraAngle}` : '',
    lightingStyle ? `lighting mood: ${lightingStyle}` : '',
    'no text overlay, no subtitles, no watermark',
  ].filter(Boolean);
  return parts.join(', ').replace(/\s{2,}/g, ' ').trim();
}

function resolveDimensionsForAspect(aspectRatio = '16:9') {
  if (aspectRatio === '9:16') return { width: 720, height: 1280 };
  if (aspectRatio === '4:5') return { width: 896, height: 1120 };
  if (aspectRatio === '4:3-pillarbox') return { width: 1024, height: 768 };
  return { width: 1280, height: 720 };
}

export async function generateFreeKeyframeImageServer(options) {
  const {
    provider: rawProvider = 'pollinations-flux',
    prompt: rawPrompt = '',
    aspectRatio = '16:9',
    seed: rawSeed,
    characterAnchors = [],
    referenceImageUrls = [],
    cameraAngle = '',
    lightingStyle = '',
    isCharacterSheet = false,
    apiKey: rawApiKey = '',
    workerUrl: rawWorkerUrl = '',
    resolveAndValidateSafeUrl,
    safeOutboundFetch,
  } = options || {};

  const enrichedPrompt = buildPixarKeyframePrompt({
    prompt: rawPrompt,
    characterAnchors,
    cameraAngle,
    lightingStyle,
    isCharacterSheet,
  });

  if (!enrichedPrompt) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'EMPTY_KEYFRAME_PROMPT',
      error: 'Prompt vẽ Keyframe không được để trống.',
    };
  }

  const provider = String(rawProvider || 'pollinations-flux').trim().toLowerCase();
  const apiKey = String(rawApiKey || '').trim();
  const workerUrl = String(rawWorkerUrl || process.env.COMFYUI_WORKER_URL || '').trim();
  const seed = Number.isFinite(Number(rawSeed)) && Number(rawSeed) > 0
    ? Math.round(Number(rawSeed))
    : crypto.randomInt(100000, 9999999);
  const { width, height } = resolveDimensionsForAspect(aspectRatio);

  if (typeof safeOutboundFetch !== 'function') {
    return {
      ok: false,
      httpStatus: 500,
      code: 'MISSING_FETCH_CLIENT',
      error: 'Thiếu safeOutboundFetch để gọi Image Provider.',
    };
  }

  try {
    if (provider === 'pollinations-flux') {
      const targetUrl =
        `https://image.pollinations.ai/prompt/${encodeURIComponent(enrichedPrompt)}` +
        `?width=${width}&height=${height}&seed=${seed}&model=flux&nologo=true`;
      if (typeof resolveAndValidateSafeUrl === 'function') {
        const safety = await resolveAndValidateSafeUrl(targetUrl);
        if (!safety.ok) {
          return {
            ok: false,
            httpStatus: 403,
            code: 'SSRF_BLOCKED_IMAGE_URL',
            error: `Image URL bị chặn (${safety.reason}).`,
          };
        }
      }
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'GET',
        headers: { Accept: 'image/png,image/jpeg,image/webp' },
        timeoutMs: 45000,
      });
      if (!upRes.ok) {
        const isPaywall402 = upRes.status === 402;
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: isPaywall402 ? 'POLLINATIONS_AUTH_REQUIRED' : 'UPSTREAM_IMAGE_ERROR',
          error: isPaywall402
            ? 'Pollinations Flux (image.pollinations.ai) hiện yêu cầu xác thực/quota (HTTP 402). Hãy chuyển sang HuggingFace Free Token, Google AI Studio Free Key hoặc Kaggle ComfyUI GPU ($0).'
            : `Pollinations Flux trả lỗi HTTP ${upRes.status}.`,
        };
      }
      const buf = Buffer.from(await upRes.arrayBuffer());
      const detectedMime = isValidImageBuffer(buf);
      if (!detectedMime) {
        return {
          ok: false,
          httpStatus: 502,
          code: 'INVALID_IMAGE_BYTES',
          error: 'Pollinations Flux không trả về dữ liệu ảnh hợp lệ.',
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        provider,
        seed,
        width,
        height,
        mimeType: detectedMime,
        imageUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
        enrichedPrompt,
      };
    }

    if (provider === 'huggingface-flux') {
      if (!apiKey || apiKey.length < 8) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MISSING_API_KEY',
          error: 'Thiếu HuggingFace Free Token để gọi black-forest-labs/FLUX.1-schnell.',
        };
      }
      const targetUrl = 'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell';
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          inputs: enrichedPrompt,
          parameters: { width, height, num_inference_steps: 4, seed },
        }),
        timeoutMs: 45000,
      });
      if (!upRes.ok) {
        const errText = await upRes.text().catch(() => '');
        return {
          ok: false,
          httpStatus: upRes.status >= 400 ? upRes.status : 502,
          code: 'UPSTREAM_IMAGE_ERROR',
          error: `HuggingFace FLUX.1-schnell lỗi HTTP ${upRes.status}: ${errText.slice(0, 180)}`,
        };
      }
      const buf = Buffer.from(await upRes.arrayBuffer());
      const detectedMime = isValidImageBuffer(buf);
      if (!detectedMime) {
        return {
          ok: false,
          httpStatus: 502,
          code: 'INVALID_IMAGE_BYTES',
          error: 'HuggingFace Inference không trả về tệp ảnh hợp lệ.',
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        provider,
        seed,
        width,
        height,
        mimeType: detectedMime,
        imageUrl: `data:${detectedMime};base64,${buf.toString('base64')}`,
        enrichedPrompt,
      };
    }

    if (provider === 'gemini-free-image') {
      if (!apiKey || apiKey.length < 8) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MISSING_API_KEY',
          error: 'Thiếu Google AI Studio API Key miễn phí cho Gemini 2.0 Flash Image.',
        };
      }
      const parts = [{ text: enrichedPrompt }];
      const cleanRefs = Array.isArray(referenceImageUrls) ? referenceImageUrls.slice(0, 4) : [];
      for (const ref of cleanRefs) {
        const parsed = parseDataUrlImage(ref);
        if (parsed) {
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
        }
      }
      const targetUrl =
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp-image-generation:generateContent';
      const upRes = await safeOutboundFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
        timeoutMs: 45000,
      });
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
          code: 'UPSTREAM_IMAGE_ERROR',
          error: `Gemini Free Image lỗi HTTP ${upRes.status}: ${json?.error?.message || rawTxt.slice(0, 180)}`,
        };
      }
      const candParts = json?.candidates?.[0]?.content?.parts || [];
      const imgPart = candParts.find((p) => p?.inlineData?.data);
      if (!imgPart?.inlineData?.data) {
        return {
          ok: false,
          httpStatus: 502,
          code: 'NO_IMAGE_PART',
          error: 'Gemini Free Image không trả về phần ảnh inlineData.',
        };
      }
      const mimeType = imgPart.inlineData.mimeType || 'image/png';
      return {
        ok: true,
        httpStatus: 200,
        provider,
        seed,
        width,
        height,
        mimeType,
        imageUrl: `data:${mimeType};base64,${imgPart.inlineData.data}`,
        enrichedPrompt,
      };
    }

    if (provider === 'comfyui-kaggle-gpu') {
      if (!workerUrl || !/^https:\/\//i.test(workerUrl)) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'MISSING_WORKER_URL',
          error: 'Thiếu HTTPS Worker URL cho ComfyUI Kaggle GPU ($0).',
        };
      }
      if (typeof resolveAndValidateSafeUrl === 'function') {
        const safety = await resolveAndValidateSafeUrl(workerUrl);
        if (!safety.ok) {
          return {
            ok: false,
            httpStatus: 403,
            code: 'SSRF_BLOCKED_WORKER_URL',
            error: `ComfyUI Worker URL bị chặn bởi SSRF Guard (${safety.reason}).`,
          };
        }
      }
      const cleanRefs = Array.isArray(referenceImageUrls) ? referenceImageUrls.slice(0, 2) : [];
      const referenceImageNames = [];
      for (let i = 0; i < cleanRefs.length; i += 1) {
        const upRes = await uploadImageToComfyUiWorker({
          workerUrl,
          imageInput: cleanRefs[i],
          filenamePrefix: `synapes_kf_ref${i + 1}`,
          resolveAndValidateSafeUrl,
          safeOutboundFetch,
        });
        if (upRes.ok && upRes.name) {
          referenceImageNames.push(upRes.name);
        }
      }
      const comfyGraph = buildComfyUiFluxKeyframeGraph({
        prompt: enrichedPrompt,
        width,
        height,
        seed,
        referenceImageNames,
      });
      const cleanBaseWorker = workerUrl.replace(/\/+$/, '');
      const wRes = await safeOutboundFetch(`${cleanBaseWorker}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: comfyGraph, client_id: `kf_${seed}` }),
        timeoutMs: 30000,
      });
      if (!wRes.ok) {
        return {
          ok: false,
          httpStatus: wRes.status >= 400 ? wRes.status : 502,
          code: 'UPSTREAM_IMAGE_ERROR',
          error: `ComfyUI Kaggle Worker trả lỗi HTTP ${wRes.status}.`,
        };
      }
      const wJson = await wRes.json().catch(() => ({}));
      const promptId = String(wJson?.prompt_id || '').trim();
      let immediateUrl = String(wJson?.imageUrl || wJson?.output_url || '').trim();

      if (!immediateUrl && promptId) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          await new Promise((r) => setTimeout(r, 700));
          const histRes = await safeOutboundFetch(
            `${cleanBaseWorker}/history/${encodeURIComponent(promptId)}`,
            { method: 'GET', timeoutMs: 6000 }
          ).catch(() => null);
          if (!histRes?.ok) continue;
          const histJson = await histRes.json().catch(() => ({}));
          const outputs = histJson?.[promptId]?.outputs ? Object.values(histJson[promptId].outputs) : [];
          const firstImg = outputs.flatMap((o) => o?.images || [])[0];
          if (firstImg?.filename) {
            const q = new URLSearchParams({
              filename: String(firstImg.filename),
              ...(firstImg.subfolder ? { subfolder: String(firstImg.subfolder) } : {}),
              type: String(firstImg.type || 'output'),
            });
            const viewRes = await safeOutboundFetch(`${cleanBaseWorker}/view?${q.toString()}`, {
              method: 'GET',
              timeoutMs: 12000,
            }).catch(() => null);
            if (viewRes?.ok) {
              const imgBuf = Buffer.from(await viewRes.arrayBuffer());
              const detected = isValidImageBuffer(imgBuf);
              if (detected) {
                immediateUrl = `data:${detected};base64,${imgBuf.toString('base64')}`;
              }
            }
            break;
          }
        }
      }

      return {
        ok: true,
        httpStatus: 200,
        provider,
        seed,
        width,
        height,
        mimeType: 'image/png',
        imageUrl: immediateUrl,
        promptId,
        enrichedPrompt,
      };
    }

    return {
      ok: false,
      httpStatus: 400,
      code: 'UNSUPPORTED_IMAGE_PROVIDER',
      error: `Image Provider "${provider}" không được hỗ trợ.`,
    };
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
      error: `Lỗi kết nối tới dịch vụ vẽ Keyframe (${provider}): ${errMsg}`,
    };
  }
}
