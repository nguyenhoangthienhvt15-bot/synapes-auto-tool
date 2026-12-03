import React, { useState, useRef, useEffect } from 'react';
import {
  AIProviderConfig,
  Project,
  StoryboardScene,
  VideoAiEngineConfig,
} from '../types';
import {
  VIDEO_AI_ENGINE_PRESETS,
  HYBRID_WEB_AI_TOOLS,
  HybridWebAiTool,
} from '../services/aiModelDiscoveryService';
import {
  renderSceneVideoWithPolling,
  buildHybridMotionPrompt,
  buildHybridPromptPackText,
} from '../services/videoAiService';
import {
  Film,
  Sparkles,
  Key,
  Play,
  Square,
  Copy,
  Check,
  Download,
  Upload,
  Trash2,
  ExternalLink,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';

interface VideoAiSceneStudioPanelProps {
  project: Project;
  aiConfig?: AIProviderConfig;
  onUpdateProject: (updated: Project) => void;
  onOpenAiSettings?: () => void;
}

interface SceneRenderState {
  status: 'idle' | 'queued' | 'processing' | 'rate_limited' | 'completed' | 'failed';
  message: string;
}

export const VideoAiSceneStudioPanel: React.FC<VideoAiSceneStudioPanelProps> = ({
  project,
  aiConfig,
  onUpdateProject,
  onOpenAiSettings,
}) => {
  const [activeModeTab, setActiveModeTab] = useState<'api' | 'hybrid'>('api');
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [selectedHybridTool, setSelectedHybridTool] =
    useState<HybridWebAiTool['id']>('kling-web');
  const [copiedSceneId, setCopiedSceneId] = useState<number | null>(null);
  const [isBatchRendering, setIsBatchRendering] = useState<boolean>(false);
  const [batchProgressText, setBatchProgressText] = useState<string>('');
  const [sceneStatusMap, setSceneStatusMap] = useState<Record<number, SceneRenderState>>({});
  const [dragOverSceneId, setDragOverSceneId] = useState<number | null>(null);

  const abortCtrlRef = useRef<AbortController | null>(null);
  const latestProjectRef = useRef<Project>(project);

  const fileInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  useEffect(() => {
    latestProjectRef.current = project;
  }, [project]);

  useEffect(() => {
    return () => {
      abortCtrlRef.current?.abort();
    };
  }, []);

  const rawSavedEngine = aiConfig?.videoAiEngine;
  const hasSavedVideoAiCred =
    rawSavedEngine?.provider === 'comfyui-kaggle-gpu'
      ? Boolean(rawSavedEngine.workerUrl && /^https:\/\//i.test(rawSavedEngine.workerUrl.trim()))
      : Boolean(rawSavedEngine?.apiKey && rawSavedEngine.apiKey.trim().length >= 8);

  const pluginUrlClean = String(aiConfig?.plugin?.endpointUrl || '').trim();
  const pluginTokenClean = String(aiConfig?.plugin?.apiToken || '').trim();
  const isCommercialKeyRequiredHost =
    /(?:api\.klingai\.com|api\.dev\.runwayml\.com|api\.lumalabs\.ai|api\.pika\.art|api\.openai\.com|api\.minimax\.chat|api\.minimaxi\.chat|open\.bigmodel\.cn|api\.wavespeed\.ai|api\.siliconflow\.com|queue\.fal\.run|generativelanguage\.googleapis\.com)/i.test(
      pluginUrlClean
    );
  const hasConfiguredCustomPluginUrl =
    /^https:\/\//i.test(pluginUrlClean) &&
    !pluginUrlClean.includes('your-custom-api.com') &&
    !pluginUrlClean.includes('your-comfyui-worker.trycloudflare.com') &&
    (!isCommercialKeyRequiredHost || pluginTokenClean.length >= 6);

  const resolvePluginEndpointProvider = (url: string): VideoAiEngineConfig['provider'] => {
    const low = url.toLowerCase();
    if (low.includes('klingai.com')) return 'kling-official';
    if (low.includes('runwayml.com')) return 'runway';
    if (low.includes('fal.run') || low.includes('fal.ai')) return 'fal-ai';
    if (low.includes('bigmodel.cn')) return 'zhipu-cogvideox';
    if (low.includes('wavespeed.ai')) return 'wavespeed';
    if (low.includes('siliconflow.com')) return 'siliconflow';
    if (low.includes('generativelanguage.googleapis.com')) return 'google-veo';
    if (low.includes('trycloudflare.com')) return 'comfyui-kaggle-gpu';
    return 'custom-plugin-url';
  };

  const videoEngine: VideoAiEngineConfig =
    !hasSavedVideoAiCred && hasConfiguredCustomPluginUrl
      ? {
          provider: resolvePluginEndpointProvider(pluginUrlClean),
          apiKey: String(aiConfig?.plugin?.apiToken || '').trim(),
          workerUrl: resolvePluginEndpointProvider(pluginUrlClean) === 'comfyui-kaggle-gpu' ? pluginUrlClean : '',
          endpointUrl: pluginUrlClean,
          inputMapping: aiConfig?.plugin?.inputMapping || '',
          outputMapping: aiConfig?.plugin?.outputMapping || '',
          modelId: aiConfig?.plugin?.model || 'custom-plugin',
          durationSec: 5,
        }
      : rawSavedEngine || {
          provider: 'zhipu-cogvideox',
          apiKey: '',
          workerUrl: '',
          modelId: 'cogvideox-flash',
          durationSec: 5,
        };

  const activePreset =
    VIDEO_AI_ENGINE_PRESETS.find((p) => p.id === videoEngine.provider) ||
    VIDEO_AI_ENGINE_PRESETS[0];

  const isCustomPluginActive = videoEngine.provider === 'custom-plugin-url';
  const hasApiCredential = isCustomPluginActive
    ? Boolean(videoEngine.endpointUrl && /^https:\/\//i.test(videoEngine.endpointUrl))
    : activePreset.requiresWorkerUrl
      ? Boolean(videoEngine.workerUrl && /^https:\/\//i.test(videoEngine.workerUrl.trim()))
      : Boolean(videoEngine.apiKey && videoEngine.apiKey.trim().length >= 8);

  const scenes = project.storyboard || [];
  const motionClipsCount = scenes.filter(
    (sc) => Boolean(sc.clipUrl) || (sc.customMediaType === 'video' && Boolean(sc.customMediaUrl))
  ).length;

  const updateSingleSceneClip = (
    sceneId: number,
    patch: Partial<StoryboardScene>
  ) => {
    const baseProj = latestProjectRef.current;
    const nextStoryboard = (baseProj.storyboard || []).map((s) =>
      s.id === sceneId ? { ...s, ...patch } : s
    );
    const updatedProj: Project = {
      ...baseProj,
      storyboard: nextStoryboard,
    };
    latestProjectRef.current = updatedProj;
    onUpdateProject(updatedProj);
  };

  const handleRenderSingleScene = async (
    scene: StoryboardScene,
    externalController?: AbortController
  ): Promise<boolean> => {
    if (!hasApiCredential) {
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: 'failed',
          message: 'Chưa gắn API Key / Worker URL cho Động cơ Video AI.',
        },
      }));
      return false;
    }

    const ctrl = externalController || new AbortController();
    if (!externalController) {
      abortCtrlRef.current?.abort();
      abortCtrlRef.current = ctrl;
    }

    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'processing', message: 'Đang khởi tạo tác vụ...' },
    }));

    try {
      const result = await renderSceneVideoWithPolling({
        scene,
        project: latestProjectRef.current,
        videoAiEngine: videoEngine,
        aspectRatio: latestProjectRef.current.aspectRatio,
        signal: ctrl.signal,
        onStatus: (st, detail) => {
          setSceneStatusMap((prev) => ({
            ...prev,
            [scene.id]: { status: st, message: detail },
          }));
        },
      });

      updateSingleSceneClip(scene.id, {
        clipUrl: result.videoUrl,
        videoJobId: result.jobId,
        videoJobStatus: 'completed',
        videoProvider: result.provider,
      });

      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: 'completed',
          message: `Đã gắn clip chuyển động (${result.provider})`,
        },
      }));
      return true;
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      const isAbort = (err as Error)?.name === 'AbortError' || msg.includes('hủy');
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: isAbort ? 'idle' : 'failed',
          message: isAbort ? 'Đã hủy' : msg,
        },
      }));
      return false;
    }
  };

  const handleRenderAllSequential = async () => {
    if (isBatchRendering || !hasApiCredential || scenes.length === 0) return;
    const ctrl = new AbortController();
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = ctrl;
    setIsBatchRendering(true);

    let successCount = 0;
    try {
      const snapshotScenes = [...(latestProjectRef.current.storyboard || [])];
      for (let i = 0; i < snapshotScenes.length; i += 1) {
        if (ctrl.signal.aborted) break;
        const sc = snapshotScenes[i];
        setBatchProgressText(
          `Đang render tuần tự phân cảnh ${i + 1}/${snapshotScenes.length} (#${sc.sceneNumber})...`
        );
        const ok = await handleRenderSingleScene(sc, ctrl);
        if (ok) successCount += 1;
      }
      setBatchProgressText(
        ctrl.signal.aborted
          ? `Đã hủy hàng đợi. Hoàn thành ${successCount}/${snapshotScenes.length} cảnh.`
          : `Hoàn tất hàng đợi tuần tự: ${successCount}/${snapshotScenes.length} cảnh có video chuyển động.`
      );
    } finally {
      setIsBatchRendering(false);
    }
  };

  const handleCancelBatch = () => {
    abortCtrlRef.current?.abort();
    setIsBatchRendering(false);
    setBatchProgressText('Đã hủy tiến trình render Video AI.');
  };

  const handleCopyHybridPrompt = async (scene: StoryboardScene) => {
    const promptText = buildHybridMotionPrompt(scene, project, selectedHybridTool);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(promptText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = promptText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedSceneId(scene.id);
      setTimeout(() => setCopiedSceneId((cur) => (cur === scene.id ? null : cur)), 2000);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleDownloadPromptPack = () => {
    const content = buildHybridPromptPackText(project, selectedHybridTool);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code || 'SYNAPES'}_Hybrid_Motion_Prompts.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadKeyframe = async (scene: StoryboardScene) => {
    const src =
      scene.customMediaType !== 'video' && scene.customMediaUrl
        ? scene.customMediaUrl
        : scene.imageUrl || '';
    if (!src) return;
    const filename = `${project.code || 'SYNAPES'}_Canh_${scene.sceneNumber}.png`;
    try {
      if (src.startsWith('data:') || src.startsWith('blob:')) {
        const a = document.createElement('a');
        a.href = src;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }
      const res = await fetch(src);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    } catch {
      window.open(src, '_blank', 'noopener,noreferrer');
    }
  };

  const handleAttachVideoFile = (scene: StoryboardScene, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov)$/i.test(file.name)) {
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: 'failed',
          message: 'Chỉ hỗ trợ tệp video MP4 / WebM / MOV.',
        },
      }));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    updateSingleSceneClip(scene.id, {
      clipUrl: objectUrl,
      customMediaUrl: objectUrl,
      customMediaType: 'video',
      videoJobStatus: 'completed',
      videoProvider: 'hybrid-web-upload',
    });
    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: {
        status: 'completed',
        message: `Đã gắn clip ${file.name}`,
      },
    }));
  };

  const handleClearSceneVideo = (scene: StoryboardScene) => {
    const keepStaticImg =
      scene.customMediaType === 'video' ? undefined : scene.customMediaUrl;
    updateSingleSceneClip(scene.id, {
      clipUrl: '',
      customMediaUrl: keepStaticImg,
      customMediaType: keepStaticImg ? 'image' : undefined,
      videoJobId: undefined,
      videoJobStatus: 'idle',
      videoProvider: undefined,
    });
    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'idle', message: '' },
    }));
  };

  const activeHybridTool =
    HYBRID_WEB_AI_TOOLS.find((t) => t.id === selectedHybridTool) ||
    HYBRID_WEB_AI_TOOLS[0];

  return (
    <div
      data-testid="video-ai-3tier-panel"
      className="rounded-xl border border-black/[0.08] bg-white shadow-2xs overflow-hidden"
    >
      {/* Header */}
      <div
        onClick={() => setIsCollapsed((v) => !v)}
        className="px-3 py-2.5 bg-zinc-50 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-zinc-900 text-white flex items-center justify-center flex-shrink-0">
            <Film className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-950 flex items-center gap-1.5 flex-wrap">
              <span>Chuyển Động Video AI 3 Tầng (I2V / T2V)</span>
              <span
                className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold ${
                  motionClipsCount === scenes.length && scenes.length > 0
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : motionClipsCount > 0
                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                      : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                {motionClipsCount}/{scenes.length} cảnh có video thật
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="text-zinc-500 hover:text-zinc-900 p-1 rounded cursor-pointer"
          aria-label="Thu gọn bảng Video AI"
        >
          {isCollapsed ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      </div>

      {!isCollapsed && (
        <div className="p-3 space-y-3 text-xs">
          {/* Sub-tabs */}
          <div className="grid grid-cols-2 gap-1.5 bg-zinc-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveModeTab('api')}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                activeModeTab === 'api'
                  ? 'bg-white text-zinc-950 shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Key className="w-3.5 h-3.5 text-emerald-600" />
              <span>Tầng 1 &amp; 3: API Video AI ({activePreset.tier === 1 ? 'Miễn Phí' : 'BYOK'})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModeTab('hybrid')}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                activeModeTab === 'hybrid'
                  ? 'bg-white text-zinc-950 shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              <span>Tầng 2: Gói AI Web Hybrid (0đ API)</span>
            </button>
          </div>

          {/* TAB 1: API RENDER */}
          {activeModeTab === 'api' && (
            <div className="space-y-2.5">
              <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-zinc-900 text-[11px]">
                      {isCustomPluginActive ? `Custom Plugin URL (${aiConfig?.plugin?.name || 'Webhook'})` : activePreset.name}
                    </span>
                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px] font-mono font-bold">
                      {isCustomPluginActive ? 'PLUGIN URL LIVE' : activePreset.freeBadge}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      • {isCustomPluginActive ? videoEngine.endpointUrl : videoEngine.modelId || activePreset.defaultModel}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">
                    {isCustomPluginActive
                      ? 'Gửi prompt trực tiếp qua Plugin URL và tự động lưu tệp MP4 về máy chủ SYNAPES.'
                      : activePreset.freeDetail}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {onOpenAiSettings && (
                    <button
                      type="button"
                      onClick={onOpenAiSettings}
                      className="px-2.5 py-1 rounded-md bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                    >
                      <Key className="w-3 h-3" />
                      <span>Cấu hình API Key</span>
                    </button>
                  )}

                  {isBatchRendering ? (
                    <button
                      type="button"
                      onClick={handleCancelBatch}
                      className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                    >
                      <Square className="w-3 h-3" />
                      <span>Hủy Render</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!hasApiCredential || scenes.length === 0}
                      onClick={handleRenderAllSequential}
                      className="px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-black disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1 shadow-2xs"
                    >
                      <Play className="w-3 h-3 text-emerald-400" />
                      <span>Render Tất Cả (Tuần Tự)</span>
                    </button>
                  )}
                </div>
              </div>

              {!hasApiCredential && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                    <span>
                      Chưa gắn Key cho <strong>{activePreset.name}</strong>. Bạn có thể đăng ký Key miễn phí (Zhipu $0 / WaveSpeed $1) hoặc chuyển qua tab <strong>Gói AI Web Hybrid (0đ)</strong>.
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveModeTab('hybrid')}
                      className="px-2 py-1 rounded bg-white border border-amber-300 text-amber-900 text-[10px] font-semibold cursor-pointer"
                    >
                      Dùng Hybrid Web 0đ
                    </button>
                  </div>
                </div>
              )}

              {batchProgressText && (
                <div className="px-2.5 py-1.5 rounded-md bg-zinc-900 text-zinc-100 text-[10.5px] font-mono flex items-center gap-2">
                  {isBatchRendering && (
                    <RefreshCw className="w-3 h-3 text-emerald-400 animate-spin flex-shrink-0" />
                  )}
                  <span className="truncate">{batchProgressText}</span>
                </div>
              )}

              {/* Per-scene API rows */}
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {scenes.map((scene) => {
                  const hasVideo =
                    Boolean(scene.clipUrl) ||
                    (scene.customMediaType === 'video' && Boolean(scene.customMediaUrl));
                  const st = sceneStatusMap[scene.id];
                  const isWorking =
                    st?.status === 'queued' ||
                    st?.status === 'processing' ||
                    st?.status === 'rate_limited';

                  return (
                    <div
                      key={scene.id}
                      className="px-2.5 py-2 rounded-lg border border-black/[0.06] bg-zinc-50/70 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.2 rounded bg-zinc-900 text-white text-[9px] font-mono font-bold">
                            #{scene.sceneNumber}
                          </span>
                          <span className="text-[11px] font-semibold text-zinc-900 truncate max-w-[180px]">
                            {scene.headline || `Phân cảnh ${scene.sceneNumber}`}
                          </span>
                          {hasVideo ? (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold">
                              {scene.clipUrl?.startsWith('/api/render-jobs/saved')
                                ? 'Đã lưu trên SYNAPES ✓'
                                : 'Video Chuyển Động ✓'}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded bg-zinc-200/80 text-zinc-600 text-[9px] font-mono">
                              Chưa có clip
                            </span>
                          )}
                        </div>
                        {st?.message && (
                          <div
                            className={`text-[10px] mt-0.5 truncate ${
                              st.status === 'failed'
                                ? 'text-rose-600'
                                : st.status === 'rate_limited'
                                  ? 'text-amber-700'
                                  : 'text-zinc-500'
                            }`}
                          >
                            {st.message}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          type="button"
                          disabled={!hasApiCredential || isWorking || isBatchRendering}
                          onClick={() => handleRenderSingleScene(scene)}
                          className="px-2 py-1 rounded bg-white hover:bg-zinc-900 hover:text-white disabled:opacity-40 border border-black/10 text-zinc-800 text-[10px] font-semibold cursor-pointer flex items-center gap-1 transition"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isWorking ? 'animate-spin' : ''}`}
                          />
                          <span>{isWorking ? 'Đang chạy' : 'Sinh Clip AI'}</span>
                        </button>
                        {hasVideo && (
                          <button
                            type="button"
                            onClick={() => handleClearSceneVideo(scene)}
                            title="Gỡ clip video khỏi phân cảnh này"
                            className="p-1 rounded bg-white hover:bg-rose-50 text-zinc-400 hover:text-rose-600 border border-black/[0.08] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: HYBRID WEB AI (0Đ API) */}
          {activeModeTab === 'hybrid' && (
            <div className="space-y-2.5">
              {/* Tool selector & Batch Prompt Pack */}
              <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/[0.06] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[10px] font-mono font-bold text-zinc-500 uppercase">
                    Chọn Công Cụ Gói Web AI Của Bạn (0đ Phí API):
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadPromptPack}
                    className="px-2 py-1 rounded bg-zinc-900 hover:bg-black text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                  >
                    <Download className="w-3 h-3 text-emerald-400" />
                    <span>Tải Bộ Prompt Toàn Dự Án (.TXT)</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {HYBRID_WEB_AI_TOOLS.map((tool) => {
                    const active = selectedHybridTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => setSelectedHybridTool(tool.id)}
                        className={`px-2 py-1 rounded-md border text-[10px] font-semibold cursor-pointer transition ${
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                        }`}
                      >
                        {tool.name}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-zinc-600 bg-white px-2.5 py-1.5 rounded border border-black/[0.06]">
                  <span>
                    <strong>{activeHybridTool.name}:</strong> {activeHybridTool.freeQuotaNote}
                  </span>
                  <a
                    href={activeHybridTool.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:underline font-semibold inline-flex items-center gap-1 flex-shrink-0"
                  >
                    <span>Mở {activeHybridTool.name}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Per-scene Hybrid Prompt + Keyframe + MP4 Dropzone */}
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {scenes.map((scene) => {
                  const hasVideo =
                    Boolean(scene.clipUrl) ||
                    (scene.customMediaType === 'video' && Boolean(scene.customMediaUrl));
                  const hasKeyframe =
                    Boolean(scene.imageUrl) ||
                    (scene.customMediaType !== 'video' && Boolean(scene.customMediaUrl));
                  const isCopied = copiedSceneId === scene.id;
                  const isDragOver = dragOverSceneId === scene.id;

                  return (
                    <div
                      key={scene.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverSceneId(scene.id);
                      }}
                      onDragLeave={() => setDragOverSceneId(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverSceneId(null);
                        const dropped = e.dataTransfer.files?.[0];
                        handleAttachVideoFile(scene, dropped);
                      }}
                      className={`px-2.5 py-2 rounded-lg border transition flex flex-wrap items-center justify-between gap-2 ${
                        isDragOver
                          ? 'border-emerald-500 bg-emerald-50/70'
                          : 'border-black/[0.06] bg-zinc-50/70'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.2 rounded bg-zinc-900 text-white text-[9px] font-mono font-bold">
                            #{scene.sceneNumber}
                          </span>
                          <span className="text-[11px] font-semibold text-zinc-900 truncate max-w-[160px]">
                            {scene.headline || `Phân cảnh ${scene.sceneNumber}`}
                          </span>
                          {hasVideo ? (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold">
                              {scene.clipUrl?.startsWith('/api/render-jobs/saved')
                                ? 'Đã lưu trên SYNAPES ✓'
                                : 'Video Chuyển Động ✓'}
                            </span>
                          ) : (
                            <span className="text-[9.5px] text-zinc-500">
                              Thả clip MP4/WebM vào đây
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleCopyHybridPrompt(scene)}
                          className="px-2 py-1 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-800 text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                        >
                          {isCopied ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3 text-zinc-500" />
                          )}
                          <span>{isCopied ? 'Đã chép ✓' : 'Copy Prompt'}</span>
                        </button>

                        {hasKeyframe && (
                          <button
                            type="button"
                            onClick={() => handleDownloadKeyframe(scene)}
                            className="px-2 py-1 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                            title="Tải ảnh Keyframe để đưa lên Kling/PixVerse/Flow"
                          >
                            <Download className="w-3 h-3 text-zinc-500" />
                            <span>Tải Ảnh</span>
                          </button>
                        )}

                        <input
                          ref={(el) => {
                            fileInputRefs.current[scene.id] = el;
                          }}
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime"
                          className="hidden"
                          onChange={(e) => {
                            const picked = e.target.files?.[0];
                            handleAttachVideoFile(scene, picked);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current[scene.id]?.click()}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1 shadow-2xs"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Nạp Clip MP4</span>
                        </button>

                        {hasVideo && (
                          <button
                            type="button"
                            onClick={() => handleClearSceneVideo(scene)}
                            title="Gỡ clip video khỏi phân cảnh"
                            className="p-1 rounded bg-white hover:bg-rose-50 text-zinc-400 hover:text-rose-600 border border-black/[0.08] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
