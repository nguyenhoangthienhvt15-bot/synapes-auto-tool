import {
  Project,
  StoryboardScene,
  AspectRatio,
  SocialPlatformFormatId,
  VideoAiEngineConfig,
  VideoAiEngineProvider,
} from '../types';
import { GeneratedScriptResult } from './aiScriptGeneratorService';
import { PLUGIN_PRESETS, detectPluginBrand } from './aiModelDiscoveryService';
import { getAuthHeaders } from './userProfileService';
import { renderSceneVideoWithPolling } from './videoAiService';

export interface PluginDispatchParams {
  scriptResult: GeneratedScriptResult;
  aspectRatio: AspectRatio;
  platformFormat?: SocialPlatformFormatId;
  platformFormatLabel?: string;
  targetChannels?: ('youtube' | 'tiktok' | 'facebook' | 'instagram' | 'threads')[];
  attachedImageDataUrl?: string;
  attachedImages?: Array<{ name: string; size: number; dataUrl: string }>;
  attachedAudioUrl?: string;
  signal?: AbortSignal;
  scriptModelName: string;
  scriptProviderName: string;
  pluginId: string; // 'zhipu-cogvideox' | 'wavespeed' | 'siliconflow' | 'fal-ai' | 'google-veo' | 'comfyui-kaggle-gpu' | 'kling' | 'runway' | 'luma' | 'sora' | 'pika' | 'hailuo' | 'custom'
  pluginModel?: string;
  pluginEndpoint?: string;
  pluginToken?: string;
  pluginInputMapping?: string;
  pluginOutputMapping?: string;
  videoAiEngine?: VideoAiEngineConfig;
  userPrompt: string;
  onProgress?: (stepText: string, percent: number) => void;
}

export interface PluginDispatchResult {
  success: boolean;
  project: Project;
  pluginBrand: string;
  pluginName: string;
  message: string;
}

// Không sử dụng bất kỳ mảng video stock giả lập nào (Zero-Mock Enterprise Standard)

/**
 * Gửi kịch bản phân cảnh từ Model AI sang công cụ Plugin Video tương ứng
 * Tự động đóng gói payload, gửi webhook hoặc API, và chuyển sản phẩm hoàn thiện về Chờ Duyệt
 */
function resolveChannelsFromPlatform(
  platformFormat?: SocialPlatformFormatId,
  aspectRatio?: AspectRatio
): ('youtube' | 'tiktok' | 'facebook' | 'instagram' | 'threads')[] {
  switch (platformFormat) {
    case 'youtube-long-16-9':
    case 'youtube-shorts-9-16':
      return ['youtube'];
    case 'tiktok-viral-9-16':
      return ['tiktok'];
    case 'instagram-reels-9-16':
    case 'instagram-feed-4-5':
      return ['instagram'];
    case 'facebook-reels-9-16':
    case 'facebook-watch-16-9':
      return ['facebook'];
    case 'threads-video-9-16':
      return ['threads'];
    default:
      return aspectRatio === '16:9' ? ['youtube'] : ['tiktok', 'facebook', 'instagram'];
  }
}

export interface RenderJobTriggerResult {
  jobId: string;
  status: 'queued' | 'processing' | 'completed';
  provider: string;
  videoUrl?: string;
}

export const ASYNC_RENDER_TIMEOUT_MS = 60000;

/**
 * Khởi tạo tác vụ render video bất đồng bộ (Async Job Queue - không ngắt sau 4.5s).
 * Tuân thủ nguyên tắc Fail-Fast: thiếu prompt hoặc thiếu token sẽ báo lỗi ngay lập tức.
 */
export async function triggerVideoRender(options: {
  prompt: string;
  token?: string;
  pluginToken?: string;
  endpoint?: string;
  endpointUrl?: string;
  provider?: string;
  durationSec?: number;
  workflow?: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<RenderJobTriggerResult> {
  const cleanPrompt = String(options?.prompt || '').trim();
  const cleanToken = String(options?.token || options?.pluginToken || '').trim();
  if (!cleanPrompt) {
    throw new Error('Prompt điều khiển render video không được để trống.');
  }
  if (!cleanToken) {
    throw new Error('Thiếu API Token hoặc khóa Worker hợp lệ để gửi tác vụ render video.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ASYNC_RENDER_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const targetUrl = options.endpoint || options.endpointUrl || '/api/render-jobs/submit';
    const isInternalApi = targetUrl.startsWith('/');
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(isInternalApi ? getAuthHeaders() : { Authorization: `Bearer ${cleanToken}` }),
      },
      body: JSON.stringify({
        prompt: cleanPrompt,
        provider: options.provider || 'comfyui-kaggle-gpu',
        durationSec: options.durationSec,
        workflow: options.workflow,
        ...(isInternalApi ? { workerToken: cleanToken } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
      throw new Error(`Không thể khởi tạo tác vụ render (HTTP ${response.status})${detail ? `: ${detail.slice(0, 140)}` : ''}`);
    }

    const json = (await response.json()) as Record<string, unknown>;
    const jobId = String(json?.jobId || json?.task_id || json?.prompt_id || `job_${Date.now()}`);
    const rawStatus = String(json?.status || 'queued').toLowerCase();
    const status: 'queued' | 'processing' | 'completed' =
      rawStatus === 'completed' || rawStatus === 'processing' ? rawStatus : 'queued';

    return {
      jobId,
      status,
      provider: String(json?.provider || options.provider || 'async-queue'),
      videoUrl: String(json?.videoUrl || json?.url || ''),
    };
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function dispatchScriptToPluginEngine(
  params: PluginDispatchParams
): Promise<PluginDispatchResult> {
  const {
    scriptResult,
    aspectRatio,
    platformFormat,
    platformFormatLabel,
    targetChannels,
    attachedImageDataUrl,
    attachedImages = [],
    attachedAudioUrl,
    signal,
    scriptModelName,
    scriptProviderName,
    pluginId,
    pluginModel,
    pluginEndpoint,
    pluginToken,
    pluginInputMapping,
    pluginOutputMapping,
    videoAiEngine,
    userPrompt,
    onProgress,
  } = params;

  if (signal?.aborted) {
    throw new DOMException('Người dùng đã hủy tác vụ khởi tạo dự án.', 'AbortError');
  }

  const preset = PLUGIN_PRESETS.find((p) => p.id === pluginId) || PLUGIN_PRESETS[0];
  const pluginBrand = preset?.brand || detectPluginBrand(pluginEndpoint || '', undefined, pluginToken);
  const pluginName = preset?.name || 'Plugin Webhook Engine';
  const endpoint = String(pluginEndpoint || preset?.endpointUrl || '').trim();

  onProgress?.(`Đang chuẩn bị kịch bản từ ${scriptProviderName} (${scriptModelName})...`, 20);

  const galleryList =
    attachedImages && attachedImages.length > 0
      ? attachedImages.map((img) => img.dataUrl).filter(Boolean)
      : attachedImageDataUrl
        ? [attachedImageDataUrl]
        : [];

  const updatedStoryboard: StoryboardScene[] = scriptResult.storyboard.map((sc, idx) => {
    const pickedCustomImg =
      galleryList.length > 1
        ? galleryList[idx % galleryList.length]
        : sc.customMediaUrl || (idx === 0 && galleryList[0] ? galleryList[0] : undefined);
    return {
      ...sc,
      clipUrl: sc.clipUrl || '',
      imageUrl: pickedCustomImg || sc.imageUrl,
      ...(pickedCustomImg
        ? { customMediaUrl: pickedCustomImg, customMediaType: 'image' as const }
        : {}),
      customAudioUrl: idx === 0 && attachedAudioUrl ? attachedAudioUrl : sc.customAudioUrl,
    };
  });

  const now = new Date();
  const projId = `prj-plugin-${Date.now()}`;
  const codeNum = Math.floor(100 + Math.random() * 900);
  const resolvedChannels =
    targetChannels && targetChannels.length > 0
      ? targetChannels
      : resolveChannelsFromPlatform(platformFormat, aspectRatio);

  const cleanTitle = String(scriptResult.title || '')
    .replace(/\(([^()]*)\(([^()]*)\)([^()]*)\)/g, '($1• $2$3)')
    .replace(/\(\s*•\s*/g, '(')
    .replace(/\s*•\s*\)/g, ')')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const cleanFormatLabel = String(
    platformFormatLabel || (aspectRatio === '16:9' ? '1920x1080 (16:9)' : '1080x1920 (9:16)')
  )
    .replace(/\(([^()]*)\(([^()]*)\)([^()]*)\)/g, '($1• $2$3)')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const resolveMappedProvider = (idOrBrand: string): VideoAiEngineProvider => {
    switch (idOrBrand) {
      case 'zhipu-cogvideox':
        return 'zhipu-cogvideox';
      case 'wavespeed':
        return 'wavespeed';
      case 'siliconflow':
        return 'siliconflow';
      case 'fal-ai':
        return 'fal-ai';
      case 'google-veo':
        return 'google-veo';
      case 'runway':
        return 'runway';
      case 'kling':
        return 'kling-official';
      case 'comfyui-kaggle-gpu':
        return 'comfyui-kaggle-gpu';
      default:
        return 'custom-plugin-url';
    }
  };

  const isValidCustomEndpoint =
    Boolean(endpoint) &&
    /^https:\/\//i.test(endpoint) &&
    !endpoint.includes('your-custom-api.com');
  const cleanToken = String(pluginToken || '').trim();
  const hasPluginTokenOrWebhook =
    isValidCustomEndpoint &&
    (cleanToken.length > 5 ||
      pluginId === 'custom' ||
      pluginId === 'comfyui-kaggle-gpu' ||
      pluginBrand === 'comfyui-kaggle-gpu');

  const hasSavedVideoAiEngine = Boolean(
    videoAiEngine &&
      (videoAiEngine.provider === 'comfyui-kaggle-gpu'
        ? /^https:\/\//i.test(String(videoAiEngine.workerUrl || '').trim())
        : String(videoAiEngine.apiKey || '').trim().length >= 8)
  );

  let targetEngine: VideoAiEngineConfig | null = null;
  if (hasPluginTokenOrWebhook) {
    const mappedProv = resolveMappedProvider(pluginId || pluginBrand);
    targetEngine = {
      provider: mappedProv,
      apiKey: cleanToken,
      workerUrl: mappedProv === 'comfyui-kaggle-gpu' ? endpoint : '',
      endpointUrl: endpoint,
      inputMapping: pluginInputMapping || preset?.inputMapping || '',
      outputMapping: pluginOutputMapping || preset?.outputMapping || '',
      modelId: String(pluginModel || '').trim() || preset?.defaultModel || 'custom-video',
      durationSec: 5,
    };
  } else if (hasSavedVideoAiEngine && videoAiEngine) {
    targetEngine = videoAiEngine;
  }

  let remoteSuccess = false;
  let remoteVideoUrl = '';
  let completedClips = 0;
  let lastRenderError = '';
  let asyncJobId = '';

  const draftProject: Project = {
    id: projId,
    code: `SYN-${codeNum}`,
    title: cleanTitle || scriptResult.title,
    status: 'pending_approval',
    aspectRatio,
    platformFormat: platformFormat || (aspectRatio === '16:9' ? 'youtube-long-16-9' : 'tiktok-viral-9-16'),
    platformFormatLabel: cleanFormatLabel,
    videoGenre: scriptResult.videoGenre,
    newsTickerText: scriptResult.newsTickerText,
    duration: scriptResult.duration,
    targetChannels: resolvedChannels,
    videoUrl: scriptResult.videoUrl || '',
    thumbnailUrl: galleryList[0] || attachedImageDataUrl || scriptResult.thumbnailUrl,
    attachedImages: attachedImages && attachedImages.length > 0 ? attachedImages : undefined,
    musicTrack: scriptResult.musicTrack,
    voiceoverTrack: {
      ...scriptResult.voiceoverTrack,
      audioUrl: scriptResult.voiceoverTrack.audioUrl || attachedAudioUrl,
    },
    metadata: {
      title: scriptResult.title,
      description: scriptResult.description,
      tags: scriptResult.tags,
      productLink: scriptResult.productLink,
    },
    aiSource: {
      type: 'plugin',
      name: pluginName,
      model: scriptModelName,
      pluginUrl: isValidCustomEndpoint ? endpoint : '',
    },
    ...(scriptResult.tokenTelemetry ? { tokenTelemetry: scriptResult.tokenTelemetry } : {}),
    createdAt: now.toISOString(),
    storyboard: updatedStoryboard,
  };

  if (targetEngine && updatedStoryboard.length > 0) {
    const totalScenes = updatedStoryboard.length;
    onProgress?.(
      `Đang gửi yêu cầu sinh video chuyển động tới ${pluginName} (${totalScenes} cảnh)...`,
      28
    );

    for (let i = 0; i < totalScenes; i += 1) {
      if (signal?.aborted) {
        throw new DOMException('Người dùng đã hủy tác vụ khởi tạo dự án.', 'AbortError');
      }
      const sc = updatedStoryboard[i];
      try {
        const res = await renderSceneVideoWithPolling({
          scene: sc,
          project: draftProject,
          videoAiEngine: targetEngine,
          aspectRatio,
          signal,
          onStatus: (_st, detail) => {
            const pct = 28 + Math.min(68, Math.round(((i + 0.5) / totalScenes) * 68));
            onProgress?.(`Cảnh ${i + 1}/${totalScenes}: ${detail}`, pct);
          },
        });
        updatedStoryboard[i] = {
          ...sc,
          clipUrl: res.videoUrl,
          videoJobId: res.jobId,
          videoJobStatus: 'completed',
          videoProvider: res.provider,
        };
        if (!remoteVideoUrl) remoteVideoUrl = res.videoUrl;
        if (!asyncJobId) asyncJobId = res.jobId;
        completedClips += 1;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          throw err;
        }
        lastRenderError = String((err as Error)?.message || err);
        updatedStoryboard[i] = {
          ...sc,
          videoJobStatus: 'failed',
        };
      }
    }

    remoteSuccess = completedClips > 0;
  } else {
    try {
      const queueRes = await fetch('/api/render-jobs/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          prompt: scriptResult.title || userPrompt,
          provider: pluginId || 'comfyui-kaggle-gpu',
        }),
      });
      if (queueRes.ok) {
        const qJson = await queueRes.json().catch(() => ({}));
        asyncJobId = String(qJson?.jobId || '');
      }
    } catch {
      // Giữ trạng thái hàng đợi kịch bản nội bộ khi chưa gắn Key / Plugin URL
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Người dùng đã hủy tác vụ khởi tạo dự án.', 'AbortError');
  }

  if (remoteSuccess) {
    onProgress?.(
      `Đã thu & lưu ${completedClips}/${updatedStoryboard.length} video chuyển động từ ${pluginName} về SYNAPES STUDIO!`,
      100
    );
  } else {
    onProgress?.(
      targetEngine
        ? `Chưa thu được video từ ${pluginName} (${lastRenderError || 'lỗi kết nối'}) — đang lưu vào Chờ Duyệt...`
        : `Đang lưu kịch bản vào Hàng Chờ Duyệt (chưa kết nối Plugin URL / Video Key ngoài)...`,
      100
    );
  }

  const chosenVideoUrl = remoteVideoUrl || scriptResult.videoUrl || '';
  const newProject: Project = {
    ...draftProject,
    videoUrl: chosenVideoUrl,
    storyboard: updatedStoryboard,
    aiSource: {
      type: 'plugin',
      name: remoteSuccess
        ? `${pluginName} (${completedClips}/${updatedStoryboard.length} clips saved)`
        : `${pluginName} (Chế độ Fallback Studio • ${targetEngine ? 'Lỗi kết nối ngoài' : 'Chưa kết nối Webhook ngoài'})`,
      model: remoteSuccess ? `${scriptModelName}` : `${scriptModelName} • Fallback Blueprint`,
      pluginUrl: remoteSuccess && isValidCustomEndpoint ? endpoint : '',
    },
  };

  const resultMessage = remoteSuccess
    ? `Đã gửi yêu cầu qua ${pluginName} và thu & lưu thành công ${completedClips}/${updatedStoryboard.length} clip video chuyển động về SYNAPES STUDIO!`
    : targetEngine
      ? `Đã kết nối [${pluginName}] nhưng không nhận được clip video (${lastRenderError || 'lỗi kết nối'}). Kịch bản đã lưu ở Bàn Chờ Duyệt để kiểm tra Key / Plugin URL.`
      : `Không kết nối được Plugin ngoài [${pluginName}] — hệ thống đã tự động chuyển về hàng đợi kịch bản nội bộ tại Bàn Chờ Duyệt (không gán nhãn render ngoài giả lập).`;

  return {
    success: true,
    project: newProject,
    pluginBrand,
    pluginName,
    message: resultMessage,
  };
}

