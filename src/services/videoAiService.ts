import {
  AspectRatio,
  Project,
  StoryboardScene,
  VideoAiEngineConfig,
  VideoAiEngineProvider,
} from '../types';
import { getAuthHeaders } from './userProfileService';
import { HYBRID_WEB_AI_TOOLS, HybridWebAiTool } from './aiModelDiscoveryService';

export interface SceneVideoJobResponse {
  success?: boolean;
  jobId: string;
  status: 'queued' | 'processing' | 'rate_limited' | 'completed' | 'failed';
  provider: string;
  modelId?: string;
  videoUrl?: string;
  retryAfterSec?: number;
  message?: string;
  error?: string;
}

export interface RenderedSceneVideoResult {
  jobId: string;
  provider: string;
  videoUrl: string;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Đã hủy tác vụ render video AI.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Đã hủy tác vụ render video AI.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function resolveRemoteKeyframeInput(scene: StoryboardScene): string {
  const candidate =
    scene.customMediaType !== 'video' && scene.customMediaUrl
      ? scene.customMediaUrl
      : scene.imageUrl || '';
  const clean = String(candidate || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/') || clean.startsWith('https://')) {
    return clean;
  }
  if (clean.startsWith('/api/image-proxy?')) {
    try {
      const qs = new URLSearchParams(clean.split('?')[1] || '');
      const decodedUrl = (qs.get('url') || '').trim();
      if (/^https:\/\//i.test(decodedUrl)) return decodedUrl;
    } catch {
      return '';
    }
  }
  return '';
}

function buildApiMotionPrompt(scene: StoryboardScene, project: Project): string {
  const basePrompt = String(scene.visualPrompt || scene.headline || project.title || '').trim();
  const cameraHint = scene.cameraMotion ? `, camera ${scene.cameraMotion}` : ', smooth cinematic camera motion';
  const actionCue = scene.voiceover ? `, action context: ${scene.voiceover.slice(0, 140)}` : '';
  return `${basePrompt}${cameraHint}, lively character animation, natural facial expression${actionCue}`.trim();
}

export async function submitSceneVideoJob(options: {
  scene: StoryboardScene;
  project: Project;
  videoAiEngine: VideoAiEngineConfig;
  aspectRatio?: AspectRatio;
  signal?: AbortSignal;
}): Promise<SceneVideoJobResponse> {
  const { scene, project, videoAiEngine, aspectRatio, signal } = options;
  const provider: VideoAiEngineProvider = videoAiEngine?.provider || 'zhipu-cogvideox';
  const durationSec = Math.min(
    10,
    Math.max(5, Math.round((scene.endSec || 5) - (scene.startSec || 0)) || videoAiEngine.durationSec || 5)
  );
  const prompt = buildApiMotionPrompt(scene, project);
  const imageUrl = resolveRemoteKeyframeInput(scene);

  const response = await fetch('/api/render-jobs/submit', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      provider,
      modelId: videoAiEngine.modelId,
      prompt,
      imageUrl: imageUrl || undefined,
      aspectRatio: aspectRatio || project.aspectRatio || '16:9',
      durationSec,
      apiKey: videoAiEngine.apiKey || '',
      workerUrl: videoAiEngine.workerUrl || '',
      endpointUrl: videoAiEngine.endpointUrl || '',
      inputMapping: videoAiEngine.inputMapping || undefined,
      outputMapping: videoAiEngine.outputMapping || undefined,
      requireKey: provider !== 'custom-plugin-url',
    }),
    signal,
  });

  const data = (await response.json().catch(() => ({}))) as SceneVideoJobResponse & { error?: string };
  if (!response.ok || data?.success === false) {
    throw new Error(data?.error || `Không thể gửi lệnh render video AI (HTTP ${response.status}).`);
  }
  return data;
}

export async function pollSceneVideoJob(
  jobId: string,
  signal?: AbortSignal
): Promise<SceneVideoJobResponse> {
  const response = await fetch(`/api/render-jobs/status?jobId=${encodeURIComponent(jobId)}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      ...getAuthHeaders(),
    },
    signal,
  });

  const data = (await response.json().catch(() => ({}))) as SceneVideoJobResponse & { error?: string };
  if (!response.ok || data?.success === false) {
    throw new Error(data?.error || `Lỗi kiểm tra tiến độ render (HTTP ${response.status}).`);
  }
  return data;
}

export async function renderSceneVideoWithPolling(options: {
  scene: StoryboardScene;
  project: Project;
  videoAiEngine: VideoAiEngineConfig;
  aspectRatio?: AspectRatio;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  onStatus?: (
    status: 'queued' | 'processing' | 'rate_limited' | 'completed' | 'failed',
    detail: string,
    jobId?: string
  ) => void;
}): Promise<RenderedSceneVideoResult> {
  const {
    scene,
    project,
    videoAiEngine,
    aspectRatio,
    signal,
    pollIntervalMs = 4000,
    maxPollAttempts = 75,
    onStatus,
  } = options;

  let submitResult: SceneVideoJobResponse | null = null;
  for (let retry = 0; retry <= 4; retry += 1) {
    onStatus?.('processing', `Đang gửi phân cảnh #${scene.sceneNumber} tới ${videoAiEngine.provider}...`);
    const res = await submitSceneVideoJob({
      scene,
      project,
      videoAiEngine,
      aspectRatio,
      signal,
    });
    if (res.status === 'rate_limited') {
      const waitSec = Math.min(60, Math.max(5, Number(res.retryAfterSec) || 12));
      onStatus?.(
        'rate_limited',
        `API miễn phí đang bận (HTTP 429). Tự động thử lại sau ${waitSec}s (lần ${retry + 1}/4)...`,
        res.jobId
      );
      await sleepAbortable(waitSec * 1000, signal);
      continue;
    }
    submitResult = res;
    break;
  }

  if (!submitResult) {
    throw new Error('Máy chủ Video AI quá tải liên tiếp (HTTP 429). Vui lòng thử lại sau 1–2 phút.');
  }

  if (submitResult.status === 'completed' && submitResult.videoUrl) {
    onStatus?.('completed', 'Đã hoàn tất render clip chuyển động!', submitResult.jobId);
    return {
      jobId: submitResult.jobId,
      provider: submitResult.provider,
      videoUrl: submitResult.videoUrl,
    };
  }

  const jobId = submitResult.jobId;
  onStatus?.('processing', `Đã nhận Job ${jobId}. Đang render GPU...`, jobId);

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    await sleepAbortable(pollIntervalMs, signal);
    const polled = await pollSceneVideoJob(jobId, signal);
    if (polled.status === 'completed' && polled.videoUrl) {
      onStatus?.('completed', 'Đã nhận video AI chuyển động thật!', jobId);
      return {
        jobId,
        provider: polled.provider || videoAiEngine.provider,
        videoUrl: polled.videoUrl,
      };
    }
    if (polled.status === 'failed') {
      throw new Error(polled.error || 'Tác vụ render video AI bị lỗi trên máy chủ.');
    }
    if (polled.status === 'rate_limited') {
      const waitSec = Math.min(45, Math.max(5, Number(polled.retryAfterSec) || 10));
      onStatus?.('rate_limited', `Giới hạn tần suất (429), chờ ${waitSec}s để kiểm tra lại...`, jobId);
      await sleepAbortable(waitSec * 1000, signal);
    } else {
      onStatus?.(
        'processing',
        `Đang render GPU cảnh #${scene.sceneNumber} (${Math.round(((attempt + 1) * pollIntervalMs) / 1000)}s)...`,
        jobId
      );
    }
  }

  throw new Error(`Quá thời gian chờ render cho phân cảnh #${scene.sceneNumber} (Job ${jobId}).`);
}

export function buildHybridMotionPrompt(
  scene: StoryboardScene,
  project: Project,
  toolId: HybridWebAiTool['id'] = 'kling-web'
): string {
  const tool = HYBRID_WEB_AI_TOOLS.find((t) => t.id === toolId) || HYBRID_WEB_AI_TOOLS[0];
  const cameraMap: Record<string, string> = {
    'dolly-in': 'smooth dolly-in zoom toward main character',
    'dolly-out': 'gentle dolly-out revealing full 3D environment',
    orbit: 'slow orbital camera sweep around character',
    'pan-right': 'smooth pan right following character action',
    'pan-left': 'smooth pan left following character action',
    'crane-up': 'uplifting crane-up cinematic reveal',
    'fpv-zoom': 'dynamic playful motion push-in',
  };
  const lightingMap: Record<string, string> = {
    volumetric: 'warm volumetric sunlight & soft rim glow',
    cyberpunk: 'vibrant neon studio rim light',
    rembrandt: 'soft cinematic studio key light',
    'studio-clean': 'bright clean pastel children-animation lighting',
    'golden-hour': 'warm golden-hour bounce lighting',
  };

  const duration = Math.max(4, Math.min(10, Math.round((scene.endSec || 5) - (scene.startSec || 0)) || 5));
  const coreVisual = String(scene.visualPrompt || scene.headline || project.title || '').trim();
  const camText = (scene.cameraMotion && cameraMap[scene.cameraMotion]) || 'smooth expressive character motion & camera glide';
  const lightText = (scene.lightingStyle && lightingMap[scene.lightingStyle]) || 'bright playful 3D animation lighting';
  const narrationCue = scene.voiceover ? `Character expression matches narration: "${scene.voiceover.slice(0, 120)}".` : '';

  return `${coreVisual}. Action & Motion: animated moving character gestures, natural eye blink, lively expression, ${camText}. Style: ${tool.promptStyleHint}, ${lightText}, high temporal consistency, no morphing artifacts. ${narrationCue} Aspect ratio ${project.aspectRatio || '16:9'}, duration ${duration}s.`.replace(/\s{2,}/g, ' ').trim();
}

export function buildHybridPromptPackText(
  project: Project,
  toolId: HybridWebAiTool['id'] = 'kling-web'
): string {
  const tool = HYBRID_WEB_AI_TOOLS.find((t) => t.id === toolId) || HYBRID_WEB_AI_TOOLS[0];
  const lines: string[] = [
    '====================================================================',
    `SYNAPES STUDIO — HYBRID WEB AI MOTION PROMPT PACK`,
    '====================================================================',
    `Dự án: ${project.title} (${project.code || 'SYNAPES'})`,
    `Khung hình: ${project.aspectRatio || '16:9'} • Số phân cảnh: ${(project.storyboard || []).length}`,
    `Công cụ Web AI đề xuất: ${tool.name} (${tool.url})`,
    `Ghi chú gói Free/Web: ${tool.freeQuotaNote}`,
    '',
    'HƯỚNG DẪN THAO TÁC NHANH (0Đ PHÍ API):',
    '1. Mở công cụ AI Web ở trên (Kling AI / PixVerse / Hailuo / Google Flow / Sora).',
    '2. Tải "Ảnh Gốc" của từng phân cảnh lên (Image-to-Video) và dán Prompt bên dưới.',
    '3. Tải video MP4 kết quả về máy và thả vào đúng hàng Phân cảnh trong Studio để tự động ghép Audio + Phụ đề!',
    '====================================================================',
    '',
  ];

  for (const sc of project.storyboard || []) {
    lines.push(`[PHÂN CẢNH #${sc.sceneNumber}] ${sc.headline || 'Cảnh'} (${sc.timeRange || `${sc.startSec}s - ${sc.endSec}s`})`);
    if (sc.voiceover) {
      lines.push(`Lời thoại / Ca từ: ${sc.voiceover}`);
    }
    lines.push(`Motion Prompt (${tool.name}):`);
    lines.push(buildHybridMotionPrompt(sc, project, toolId));
    lines.push('--------------------------------------------------------------------');
    lines.push('');
  }

  return lines.join('\n');
}
