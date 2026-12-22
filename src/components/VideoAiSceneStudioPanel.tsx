import React, { useState, useRef, useEffect } from 'react';
import {
  AIProviderConfig,
  CharacterSheetEntry,
  FreeImageKeyframeProvider,
  MultiAi3dDetailTier,
  Project,
  SceneTakeVariant,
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
  extractLastFrameFromVideoUrl,
} from '../services/videoAiService';
import {
  FREE_IMAGE_PROVIDERS,
  buildSceneMultiCharacterAnchor,
  generateCharacterTurnaroundSheet,
  generateFreeKeyframeImage,
} from '../services/imageKeyframeService';
import { getAuthHeaders } from '../services/userProfileService';
import { inferFoleyCuesFromScene, previewFoleyCue } from '../utils/foleySfxEngine';
import {
  SEALED_SEGMENT_DURATION_SEC,
  buildNextLinked10sEpisodeProject,
  collectOrderedSeriesChain,
  evaluateContinuityCompatibility,
  extractProjectContinuityBible,
  normalizeStoryboardToSealedDuration,
} from '../services/videoContinuityChainService';
import {
  buildMultiAi3dExecutionPlan,
  compileMultiAi3dSceneSpec,
} from '../services/multiAi3dPromptOptimizer';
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
  Users,
  Image as ImageIcon,
  Link2,
  Volume2,
} from 'lucide-react';

interface VideoAiSceneStudioPanelProps {
  project: Project;
  allProjects?: Project[];
  aiConfig?: AIProviderConfig;
  onUpdateProject: (updated: Project) => void;
  onUpdateAiConfig?: (cfg: AIProviderConfig) => void;
  onCreateNextLinkedEpisode?: (nextProject: Project) => void;
  onOpenAiSettings?: () => void;
  onTriggerMp4Export?: () => void;
}

interface SceneRenderState {
  status: 'idle' | 'queued' | 'processing' | 'rate_limited' | 'completed' | 'failed';
  message: string;
}

export const VideoAiSceneStudioPanel: React.FC<VideoAiSceneStudioPanelProps> = ({
  project,
  allProjects = [],
  aiConfig,
  onUpdateProject,
  onUpdateAiConfig,
  onCreateNextLinkedEpisode,
  onOpenAiSettings,
  onTriggerMp4Export,
}) => {
  const [activeModeTab, setActiveModeTab] = useState<'api' | 'hybrid'>('api');
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [isCreatingNextEpisode, setIsCreatingNextEpisode] = useState<boolean>(false);
  const [continuityFeedback, setContinuityFeedback] = useState<string>('');
  const [selectedHybridTool, setSelectedHybridTool] =
    useState<HybridWebAiTool['id']>('kling-web');
  const [copiedSceneId, setCopiedSceneId] = useState<number | null>(null);
  const [isBatchRendering, setIsBatchRendering] = useState<boolean>(false);
  const [batchProgressText, setBatchProgressText] = useState<string>('');
  const [sceneStatusMap, setSceneStatusMap] = useState<Record<number, SceneRenderState>>({});
  const [dragOverSceneId, setDragOverSceneId] = useState<number | null>(null);
  const [freeImageProvider, setFreeImageProvider] = useState<FreeImageKeyframeProvider>('pollinations-flux');
  const [freeImageToken, setFreeImageToken] = useState<string>('');
  const [newCharName, setNewCharName] = useState<string>('');
  const [newCharAnchor, setNewCharAnchor] = useState<string>('');
  const [isDrawingCharSheet, setIsDrawingCharSheet] = useState<boolean>(false);
  const [charSheetMsg, setCharSheetMsg] = useState<string>('');
  const [drawingSceneId, setDrawingSceneId] = useState<number | null>(null);
  const [nativeAudioEnabled, setNativeAudioEnabled] = useState<boolean>(
    Boolean(aiConfig?.videoAiEngine?.generateAudio)
  );
  const [autoChainLastFrame, setAutoChainLastFrame] = useState<boolean>(true);
  const [isBatchDrawingKeyframes, setIsBatchDrawingKeyframes] = useState<boolean>(false);
  const [showAdvancedFreeStack, setShowAdvancedFreeStack] = useState<boolean>(false);
  const [inlineWorkerUrl, setInlineWorkerUrl] = useState<string>(
    () => aiConfig?.videoAiEngine?.workerUrl || ''
  );
  const [isCheckingInlineGpu, setIsCheckingInlineGpu] = useState<boolean>(false);
  const [inlineGpuStatus, setInlineGpuStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedKaggleCmd, setCopiedKaggleCmd] = useState<boolean>(false);
  const [isOneClickProducing, setIsOneClickProducing] = useState<boolean>(false);
  const [oneClickStepText, setOneClickStepText] = useState<string>('');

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
    externalController?: AbortController,
    takeIndexOverride?: number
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

    const existingTakes = Array.isArray(scene.takes) ? scene.takes : [];
    const nextTakeIndex = takeIndexOverride || existingTakes.length + 1;
    const seed = Math.floor(100000 + Math.random() * 8999999);

    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'processing', message: `Đang khởi tạo Take #${nextTakeIndex}...` },
    }));

    try {
      const result = await renderSceneVideoWithPolling({
        scene: { ...scene, generateNativeAudio: nativeAudioEnabled || scene.generateNativeAudio },
        project: latestProjectRef.current,
        videoAiEngine: { ...videoEngine, generateAudio: nativeAudioEnabled },
        aspectRatio: latestProjectRef.current.aspectRatio,
        seed,
        takeIndex: nextTakeIndex,
        signal: ctrl.signal,
        onStatus: (st, detail) => {
          setSceneStatusMap((prev) => ({
            ...prev,
            [scene.id]: { status: st, message: detail },
          }));
        },
      });

      const newTake: SceneTakeVariant = {
        id: `take_${scene.id}_${nextTakeIndex}_${Date.now()}`,
        takeIndex: nextTakeIndex,
        seed,
        provider: result.provider,
        videoUrl: result.videoUrl,
        jobId: result.jobId,
        createdAt: new Date().toISOString(),
      };
      const updatedTakes = [...existingTakes, newTake].slice(-5);

      updateSingleSceneClip(scene.id, {
        clipUrl: result.videoUrl,
        videoJobId: result.jobId,
        videoJobStatus: 'completed',
        videoProvider: result.provider,
        takes: updatedTakes,
        activeTakeId: newTake.id,
      });

      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: 'completed',
          message: `Đã gắn Take #${nextTakeIndex} (${result.provider})`,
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

  const handleGenerateCharacterSheet = async () => {
    const cleanName = newCharName.trim();
    const cleanAnchor = newCharAnchor.trim();
    if (!cleanName || !cleanAnchor || isDrawingCharSheet) return;
    setIsDrawingCharSheet(true);
    setCharSheetMsg('Đang vẽ Character Sheet ($0)...');
    try {
      const sheet: CharacterSheetEntry = await generateCharacterTurnaroundSheet({
        name: cleanName,
        visualAnchor: cleanAnchor,
        provider: freeImageProvider,
        apiKey: freeImageToken,
        workerUrl: videoEngine.workerUrl,
      });
      const baseProj = latestProjectRef.current;
      const nextSheets = [...(baseProj.characterSheets || []), sheet].slice(-4);
      const updatedProj: Project = { ...baseProj, characterSheets: nextSheets };
      latestProjectRef.current = updatedProj;
      onUpdateProject(updatedProj);
      setNewCharName('');
      setNewCharAnchor('');
      setCharSheetMsg(`Đã khóa nhân vật "${sheet.name}" ($0)`);
    } catch (err) {
      setCharSheetMsg(String((err as Error)?.message || err));
    } finally {
      setIsDrawingCharSheet(false);
    }
  };

  const handleRemoveCharacterSheet = (id: string) => {
    const baseProj = latestProjectRef.current;
    const nextSheets = (baseProj.characterSheets || []).filter((c) => c.id !== id);
    const updatedProj: Project = { ...baseProj, characterSheets: nextSheets };
    latestProjectRef.current = updatedProj;
    onUpdateProject(updatedProj);
  };

  const handleDrawSceneKeyframe = async (scene: StoryboardScene) => {
    if (drawingSceneId === scene.id) return;
    setDrawingSceneId(scene.id);
    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'processing', message: `Đang vẽ Start-Frame (${freeImageProvider})...` },
    }));
    try {
      const { characterAnchors, referenceImageUrls } = buildSceneMultiCharacterAnchor(
        scene,
        latestProjectRef.current
      );
      const res = await generateFreeKeyframeImage({
        provider: freeImageProvider,
        prompt: scene.visualPrompt || scene.headline || latestProjectRef.current.title,
        aspectRatio: latestProjectRef.current.framingMode || latestProjectRef.current.aspectRatio,
        characterAnchors,
        referenceImageUrls,
        cameraAngle: scene.cameraAngle || '',
        lightingStyle: scene.lightingStyle || '',
        apiKey: freeImageToken,
        workerUrl: videoEngine.workerUrl,
      });
      updateSingleSceneClip(scene.id, {
        imageUrl: res.imageUrl,
        keyframeProvider: res.provider,
        referenceImageUrls,
      });
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: { status: 'completed', message: `Đã vẽ Start-Frame ($0 • ${res.provider})` },
      }));
    } catch (err) {
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: { status: 'failed', message: String((err as Error)?.message || err) },
      }));
    } finally {
      setDrawingSceneId(null);
    }
  };

  const handleChainPrevLastFrame = async (scene: StoryboardScene, prevScene?: StoryboardScene) => {
    const prevClip =
      prevScene?.clipUrl ||
      (prevScene?.customMediaType === 'video' ? prevScene.customMediaUrl : '') ||
      '';
    if (!prevClip) return;
    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'processing', message: 'Đang trích khung cuối cảnh trước...' },
    }));
    const frameDataUrl = await extractLastFrameFromVideoUrl(prevClip);
    if (!frameDataUrl) {
      setSceneStatusMap((prev) => ({
        ...prev,
        [scene.id]: {
          status: 'failed',
          message: 'Không trích được khung cuối (CORS hoặc trình duyệt chặn đọc frame).',
        },
      }));
      return;
    }
    updateSingleSceneClip(scene.id, {
      imageUrl: frameDataUrl,
      referenceImageUrls: [frameDataUrl, ...(scene.referenceImageUrls || []).slice(0, 3)],
    });
    setSceneStatusMap((prev) => ({
      ...prev,
      [scene.id]: { status: 'completed', message: 'Đã nối khung cuối từ cảnh trước làm Start-Frame ✓' },
    }));
  };

  const handleTogglePantomimeMode = (enabled: boolean) => {
    const baseProj = latestProjectRef.current;
    const nextStoryboard = (baseProj.storyboard || []).map((sc) => ({
      ...sc,
      subtitleStyle: enabled ? ('off' as const) : sc.subtitleStyle,
      foleyCues:
        sc.foleyCues && sc.foleyCues.length > 0
          ? sc.foleyCues
          : inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx),
    }));
    const updatedProj: Project = {
      ...baseProj,
      pantomimeMode: enabled,
      storyboard: nextStoryboard,
    };
    latestProjectRef.current = updatedProj;
    onUpdateProject(updatedProj);
  };

  const handleBatchDrawKeyframes = async () => {
    if (isBatchDrawingKeyframes || isBatchRendering || scenes.length === 0) return;
    const ctrl = new AbortController();
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = ctrl;
    setIsBatchDrawingKeyframes(true);
    let okCount = 0;
    try {
      const snapshotScenes = [...(latestProjectRef.current.storyboard || [])];
      for (let i = 0; i < snapshotScenes.length; i += 1) {
        if (ctrl.signal.aborted) break;
        const sc = snapshotScenes[i];
        setBatchProgressText(
          `Đang vẽ Keyframe $0 (${freeImageProvider}) cho cảnh ${i + 1}/${snapshotScenes.length}...`
        );
        try {
          const { characterAnchors, referenceImageUrls } = buildSceneMultiCharacterAnchor(
            sc,
            latestProjectRef.current
          );
          const res = await generateFreeKeyframeImage({
            provider: freeImageProvider,
            prompt: sc.visualPrompt || sc.headline || latestProjectRef.current.title,
            aspectRatio: latestProjectRef.current.framingMode || latestProjectRef.current.aspectRatio,
            characterAnchors,
            referenceImageUrls,
            cameraAngle: sc.cameraAngle || '',
            lightingStyle: sc.lightingStyle || '',
            apiKey: freeImageToken,
            workerUrl: videoEngine.workerUrl,
            signal: ctrl.signal,
          });
          updateSingleSceneClip(sc.id, {
            imageUrl: res.imageUrl,
            keyframeProvider: res.provider,
            referenceImageUrls,
          });
          okCount += 1;
          setSceneStatusMap((prev) => ({
            ...prev,
            [sc.id]: { status: 'completed', message: `Đã vẽ Start-Frame ($0 • ${res.provider})` },
          }));
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') break;
          setSceneStatusMap((prev) => ({
            ...prev,
            [sc.id]: { status: 'failed', message: String((err as Error)?.message || err) },
          }));
        }
      }
      setBatchProgressText(
        ctrl.signal.aborted
          ? `Đã hủy vẽ Keyframe hàng loạt (${okCount}/${snapshotScenes.length}).`
          : `Hoàn tất vẽ Keyframe $0 cho ${okCount}/${snapshotScenes.length} phân cảnh!`
      );
    } finally {
      setIsBatchDrawingKeyframes(false);
    }
  };

  const handleRenderAllSequential = async () => {
    if (isBatchRendering || isBatchDrawingKeyframes || !hasApiCredential || scenes.length === 0) return;
    const ctrl = new AbortController();
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = ctrl;
    setIsBatchRendering(true);

    let successCount = 0;
    try {
      const snapshotScenes = [...(latestProjectRef.current.storyboard || [])];
      for (let i = 0; i < snapshotScenes.length; i += 1) {
        if (ctrl.signal.aborted) break;
        const freshScene =
          (latestProjectRef.current.storyboard || []).find((s) => s.id === snapshotScenes[i].id) ||
          snapshotScenes[i];
        setBatchProgressText(
          `Đang render tuần tự phân cảnh ${i + 1}/${snapshotScenes.length} (#${freshScene.sceneNumber})...`
        );
        const ok = await handleRenderSingleScene(freshScene, ctrl);
        if (ok) {
          successCount += 1;
          if (autoChainLastFrame && i + 1 < snapshotScenes.length) {
            const updatedCurrent = (latestProjectRef.current.storyboard || []).find(
              (s) => s.id === freshScene.id
            );
            const nextScene = (latestProjectRef.current.storyboard || []).find(
              (s) => s.id === snapshotScenes[i + 1].id
            );
            if (updatedCurrent?.clipUrl && nextScene && !nextScene.imageUrl) {
              const chainedFrame = await extractLastFrameFromVideoUrl(updatedCurrent.clipUrl);
              if (chainedFrame) {
                updateSingleSceneClip(nextScene.id, {
                  imageUrl: chainedFrame,
                  referenceImageUrls: [chainedFrame, ...(nextScene.referenceImageUrls || []).slice(0, 3)],
                });
              }
            }
          }
        }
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
    setIsBatchDrawingKeyframes(false);
    setIsOneClickProducing(false);
    setBatchProgressText('Đã hủy tiến trình render Video AI.');
  };

  const handleInlineConnectComfyGpu = async () => {
    const cleanUrl = inlineWorkerUrl.trim();
    if (!cleanUrl || isCheckingInlineGpu) return;
    setIsCheckingInlineGpu(true);
    setInlineGpuStatus(null);
    try {
      const resp = await fetch('/api/video-ai/comfyui-health', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ workerUrl: cleanUrl }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || json?.ok === false) {
        setInlineGpuStatus({
          ok: false,
          message: json?.error || `ComfyUI Worker trả lỗi HTTP ${resp.status}`,
        });
        return;
      }
      if (aiConfig && onUpdateAiConfig) {
        onUpdateAiConfig({
          ...aiConfig,
          videoAiEngine: {
            provider: 'comfyui-kaggle-gpu',
            apiKey: '',
            workerUrl: cleanUrl,
            modelId: 'wan2.2-i2v-comfyui',
            durationSec: 4,
            generateAudio: true,
            verifiedAt: new Date().toISOString(),
          },
        });
      }
      const gpuLabel = Array.isArray(json.gpus) && json.gpus[0]?.name ? json.gpus[0].name : 'ComfyUI GPU';
      setInlineGpuStatus({
        ok: true,
        message: `Đã kết nối & lưu GPU (${gpuLabel}) • FLF2V=${json.readyForFlf2v ? '✓' : 'I2V'} • MMAudio=${json.readyForMmaudio ? '✓' : 'WebFoley $0'}`,
      });
    } catch (err) {
      setInlineGpuStatus({
        ok: false,
        message: String((err as Error)?.message || err),
      });
    } finally {
      setIsCheckingInlineGpu(false);
    }
  };

  const handleCopyKaggleQuickCmd = async () => {
    const cmd = 'git clone --depth 1 https://github.com/comfyanonymous/ComfyUI.git && python scripts/kaggle_comfyui_worker.py';
    try {
      await navigator.clipboard?.writeText?.(cmd);
      setCopiedKaggleCmd(true);
      setTimeout(() => setCopiedKaggleCmd(false), 2000);
    } catch {
      /* ignore clipboard error */
    }
  };

  const handleOneClickAutoProduce = async () => {
    if (isOneClickProducing || isBatchRendering || isBatchDrawingKeyframes || scenes.length === 0) return;
    const ctrl = new AbortController();
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = ctrl;
    setIsOneClickProducing(true);

    try {
      const snapshotScenes = [...(latestProjectRef.current.storyboard || [])];
      let kfReady = 0;
      setOneClickStepText(`Bước 1/3: Đang vẽ Keyframe $0 (${freeImageProvider}) cho cảnh thiếu ảnh...`);
      for (let i = 0; i < snapshotScenes.length; i += 1) {
        if (ctrl.signal.aborted) break;
        const sc =
          (latestProjectRef.current.storyboard || []).find((s) => s.id === snapshotScenes[i].id) ||
          snapshotScenes[i];
        if (sc.imageUrl && !sc.imageUrl.startsWith('/api/image-proxy')) {
          kfReady += 1;
          continue;
        }
        setBatchProgressText(`Bước 1/3 • Vẽ Keyframe $0 cảnh ${i + 1}/${snapshotScenes.length}...`);
        try {
          const { characterAnchors, referenceImageUrls } = buildSceneMultiCharacterAnchor(
            sc,
            latestProjectRef.current
          );
          const res = await generateFreeKeyframeImage({
            provider: freeImageProvider,
            prompt: sc.visualPrompt || sc.headline || latestProjectRef.current.title,
            aspectRatio: latestProjectRef.current.framingMode || latestProjectRef.current.aspectRatio,
            characterAnchors,
            referenceImageUrls,
            cameraAngle: sc.cameraAngle || '',
            lightingStyle: sc.lightingStyle || '',
            apiKey: freeImageToken,
            workerUrl: inlineWorkerUrl.trim() || videoEngine.workerUrl,
            signal: ctrl.signal,
          });
          updateSingleSceneClip(sc.id, {
            imageUrl: res.imageUrl,
            keyframeProvider: res.provider,
            referenceImageUrls,
            foleyCues:
              sc.foleyCues && sc.foleyCues.length > 0
                ? sc.foleyCues
                : inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx),
          });
          kfReady += 1;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') break;
          setSceneStatusMap((prev) => ({
            ...prev,
            [sc.id]: { status: 'failed', message: String((err as Error)?.message || err) },
          }));
        }
      }

      if (ctrl.signal.aborted) {
        setOneClickStepText('Đã hủy quy trình sản xuất tự động 1 chạm.');
        return;
      }

      const effectiveGpuCred = Boolean(
        hasApiCredential || /^https:\/\//i.test(inlineWorkerUrl.trim())
      );
      if (effectiveGpuCred) {
        setOneClickStepText('Bước 2/3: Đang Auto-Chain & Render video AI trên GPU...');
        const engineToUse: VideoAiEngineConfig =
          !hasApiCredential && /^https:\/\//i.test(inlineWorkerUrl.trim())
            ? {
                provider: 'comfyui-kaggle-gpu',
                apiKey: '',
                workerUrl: inlineWorkerUrl.trim(),
                modelId: 'wan2.2-i2v-comfyui',
                durationSec: 4,
                generateAudio: true,
              }
            : { ...videoEngine, generateAudio: nativeAudioEnabled };

        let clipCount = 0;
        for (let i = 0; i < snapshotScenes.length; i += 1) {
          if (ctrl.signal.aborted) break;
          const freshSc =
            (latestProjectRef.current.storyboard || []).find((s) => s.id === snapshotScenes[i].id) ||
            snapshotScenes[i];
          setBatchProgressText(`Bước 2/3 • Render GPU cảnh ${i + 1}/${snapshotScenes.length}...`);
          try {
            const seed = Math.floor(100000 + Math.random() * 8999999);
            const rendered = await renderSceneVideoWithPolling({
              scene: freshSc,
              project: latestProjectRef.current,
              videoAiEngine: engineToUse,
              aspectRatio: latestProjectRef.current.aspectRatio,
              seed,
              takeIndex: (freshSc.takes?.length || 0) + 1,
              signal: ctrl.signal,
            });
            updateSingleSceneClip(freshSc.id, {
              clipUrl: rendered.videoUrl,
              videoJobId: rendered.jobId,
              videoJobStatus: 'completed',
              videoProvider: rendered.provider,
            });
            clipCount += 1;
            if (autoChainLastFrame && i + 1 < snapshotScenes.length) {
              const nextSc = (latestProjectRef.current.storyboard || []).find(
                (s) => s.id === snapshotScenes[i + 1].id
              );
              if (nextSc && !nextSc.imageUrl) {
                const lastF = await extractLastFrameFromVideoUrl(rendered.videoUrl);
                if (lastF) {
                  updateSingleSceneClip(nextSc.id, {
                    imageUrl: lastF,
                    referenceImageUrls: [lastF, ...(nextSc.referenceImageUrls || []).slice(0, 3)],
                  });
                }
              }
            }
          } catch (err) {
            if ((err as Error)?.name === 'AbortError') break;
            setSceneStatusMap((prev) => ({
              ...prev,
              [freshSc.id]: { status: 'failed', message: String((err as Error)?.message || err) },
            }));
          }
        }
        setOneClickStepText(
          `Bước 3/3: Sẵn sàng xuất MP4 (${kfReady}/${snapshotScenes.length} Keyframe • ${clipCount} clip GPU + Foley SFX $0) ✓`
        );
      } else {
        setOneClickStepText(
          `Bước 3/3: Sẵn sàng Xuất MP4 ($0 • ${kfReady}/${snapshotScenes.length} Keyframe + 2.5D Optical + Foley SFX) ✓`
        );
      }
      setBatchProgressText('');
    } finally {
      setIsOneClickProducing(false);
    }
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
    if (scene.customMediaUrl && scene.customMediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(scene.customMediaUrl);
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
    if (scene.customMediaType === 'video' && scene.customMediaUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(scene.customMediaUrl);
    }
    if (scene.clipUrl?.startsWith('blob:') && scene.clipUrl !== scene.customMediaUrl) {
      URL.revokeObjectURL(scene.clipUrl);
    }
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
          {/* 1-CLICK STREAMLINED FREE ($0) PRODUCTION WORKFLOW */}
          <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200/80 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11.5px] font-bold text-zinc-950 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Sản Xuất Video AI Miễn Phí 1 Chạm ($0 Free Flow)</span>
                </div>
                <div className="text-[10px] text-zinc-600">
                  Tự động hóa trọn gói: Vẽ Keyframe $0 → Auto-Chain GPU (hoặc 2.5D Optical) → Xuất MP4 H.264 + Foley
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {isOneClickProducing ? (
                  <button
                    type="button"
                    onClick={handleCancelBatch}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3 h-3" />
                    <span>Dừng Chạy</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={scenes.length === 0 || isBatchRendering || isBatchDrawingKeyframes}
                    onClick={() => void handleOneClickAutoProduce()}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black disabled:opacity-40 text-white text-[10.5px] font-semibold cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
                  >
                    <Play className="w-3 h-3 text-emerald-400" />
                    <span>Sản Xuất Tự Động 1 Chạm ($0)</span>
                  </button>
                )}

                {onTriggerMp4Export && (
                  <button
                    type="button"
                    disabled={scenes.length === 0}
                    onClick={onTriggerMp4Export}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-[10.5px] font-semibold cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                  >
                    <Download className="w-3 h-3" />
                    <span>Xuất MP4 Ngay</span>
                  </button>
                )}
              </div>
            </div>

            {oneClickStepText && (
              <div className="px-2.5 py-1.5 rounded bg-zinc-900 text-emerald-300 text-[10px] font-mono">
                {oneClickStepText}
              </div>
            )}

            {/* Sealed 10s Continuity Chain & Multi-AI 3D Detail Control Bar */}
            {(() => {
              const totalDurSec =
                scenes.reduce((acc, s) => Math.max(acc, Number(s.endSec) || 0), 0) ||
                project.duration ||
                0;
              const isSealed10s = totalDurSec > 0 && totalDurSec <= 10.5;
              const activeBible = extractProjectContinuityBible(project);
              const seriesChain = collectOrderedSeriesChain(allProjects, project);
              const currentPosInChain = seriesChain.findIndex((p) => p.id === project.id);
              const prevLinkedProject =
                currentPosInChain > 0
                  ? seriesChain[currentPosInChain - 1]
                  : allProjects.find((p) => p.id === activeBible.parentProjectId);
              const compatReport = prevLinkedProject
                ? evaluateContinuityCompatibility(prevLinkedProject, project)
                : null;
              const effectiveAiCfg = aiConfig || ({
                mode: 'gemini',
                activeProvider: 'gemini',
                gemini: { apiKey: '', model: 'gemini-2.0-flash', ttsVoice: '' },
                openai: { apiKey: '', model: 'gpt-4o', endpointUrl: '' },
                claude: { apiKey: '', model: 'claude-3-7-sonnet', endpointUrl: '' },
                deepseek: { apiKey: '', model: 'deepseek-chat', endpointUrl: '' },
                grok: { apiKey: '', model: 'grok-2', endpointUrl: '' },
                plugin: { id: '', name: '', endpointUrl: '', apiToken: '', inputMapping: '', outputMapping: '' },
                videoAiEngine: videoEngine,
              } as AIProviderConfig);
              const multiAiPlan = buildMultiAi3dExecutionPlan(project, effectiveAiCfg);

              const handleSealProjectTo10s = () => {
                const sealedScenes = normalizeStoryboardToSealedDuration(scenes, SEALED_SEGMENT_DURATION_SEC);
                const nextProjBase: Project = {
                  ...project,
                  duration: SEALED_SEGMENT_DURATION_SEC,
                  sealedDurationSec: SEALED_SEGMENT_DURATION_SEC,
                  storyboard: sealedScenes,
                };
                const nextBible = extractProjectContinuityBible(nextProjBase);
                onUpdateProject({
                  ...nextProjBase,
                  continuityBible: nextBible,
                  storyboard: sealedScenes.map((sc, idx) => {
                    const spec = compileMultiAi3dSceneSpec({
                      scene: sc,
                      project: nextProjBase,
                      provider: videoEngine.provider,
                      continuityBible: nextBible,
                      prevScene: idx > 0 ? sealedScenes[idx - 1] : undefined,
                    });
                    return {
                      ...sc,
                      negativePrompt: spec.negativePrompt,
                      continuitySeed: spec.continuitySeed,
                      multiAi3dSpec: spec,
                    };
                  }),
                });
                setContinuityFeedback(
                  `Đã niêm phong dự án về chuẩn đúng 10.0 giây (${sealedScenes.length} phân cảnh) & khóa Continuity DNA.`
                );
              };

              const handleSwitchMultiAi3dTier = (tier: MultiAi3dDetailTier) => {
                const updatedBase: Project = {
                  ...project,
                  multiAi3dDetailTier: tier,
                  continuityBible: activeBible,
                };
                onUpdateProject({
                  ...updatedBase,
                  storyboard: scenes.map((sc, idx) => {
                    const spec = compileMultiAi3dSceneSpec({
                      scene: sc,
                      project: updatedBase,
                      provider: videoEngine.provider,
                      detailTier: tier,
                      continuityBible: activeBible,
                      prevScene: idx > 0 ? scenes[idx - 1] : undefined,
                    });
                    return {
                      ...sc,
                      negativePrompt: spec.negativePrompt,
                      continuitySeed: spec.continuitySeed,
                      multiAi3dSpec: spec,
                    };
                  }),
                });
                setContinuityFeedback(`Đã biên dịch lại 6 tầng chi tiết 3D Multi-AI ở mức "${tier}".`);
              };

              const handleGenerateNextLinkedEpisode = async () => {
                if (!onCreateNextLinkedEpisode || isCreatingNextEpisode) return;
                setIsCreatingNextEpisode(true);
                setContinuityFeedback('');
                try {
                  const lastSc = scenes[scenes.length - 1];
                  let terminalFrame =
                    lastSc?.endFrameImageUrl || lastSc?.imageUrl || activeBible.terminalFrameUrl || '';
                  if (!terminalFrame && lastSc?.clipUrl) {
                    terminalFrame = await extractLastFrameFromVideoUrl(lastSc.clipUrl);
                  }
                  if (!terminalFrame && typeof document !== 'undefined') {
                    const canvases = Array.from(document.querySelectorAll('canvas')).sort(
                      (a, b) => b.width * b.height - a.width * a.height
                    );
                    const mainC = canvases[0];
                    if (mainC && mainC.width >= 320 && mainC.height >= 180) {
                      try {
                        terminalFrame = mainC.toDataURL('image/jpeg', 0.85);
                      } catch {
                        /* ignore tainted canvas */
                      }
                    }
                  }
                  const parentWithBible: Project = {
                    ...project,
                    continuityBible: extractProjectContinuityBible(project, terminalFrame),
                  };
                  onUpdateProject(parentWithBible);
                  const nextEp = buildNextLinked10sEpisodeProject({
                    parentProject: parentWithBible,
                    terminalFrameUrl: terminalFrame || undefined,
                    detailTier: project.multiAi3dDetailTier || 'ultra-micro-3d',
                  });
                  onCreateNextLinkedEpisode(nextEp);
                } finally {
                  setIsCreatingNextEpisode(false);
                }
              };

              return (
                <div className="pt-2 border-t border-emerald-200/70 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                          isSealed10s
                            ? 'bg-emerald-700 text-white'
                            : 'bg-amber-100 text-amber-900 border border-amber-300'
                        }`}
                      >
                        {isSealed10s ? `Niêm phong ${totalDurSec.toFixed(1)}s` : `Đang ${totalDurSec.toFixed(1)}s`}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-black/10 text-zinc-900 font-semibold text-[10px]">
                        Tập {activeBible.episodeIndex} • {activeBible.seriesId}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold text-[10px]">
                        Multi-AI 3D: {multiAiPlan.averageDetailScore}/100
                      </span>
                      {compatReport && (
                        <span
                          className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                            compatReport.totalScore >= 85
                              ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                              : 'bg-amber-100 text-amber-900 border border-amber-300'
                          }`}
                          title={compatReport.criteria.map((c) => `${c.label}: ${c.score}/${c.maxScore}`).join(' | ')}
                        >
                          Liên kết Tập {activeBible.episodeIndex - 1}→{activeBible.episodeIndex}: {compatReport.totalScore}/100
                        </span>
                      )}
                      {seriesChain.length >= 2 && (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-white font-mono text-[9.5px]">
                          Chuỗi {seriesChain.length} tập
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!isSealed10s && (
                        <button
                          type="button"
                          onClick={handleSealProjectTo10s}
                          className="px-2 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          Niêm Phong Về 10s
                        </button>
                      )}
                      <select
                        aria-label="Mức chi tiết 3D Multi-AI"
                        value={project.multiAi3dDetailTier || 'ultra-micro-3d'}
                        onChange={(e) => handleSwitchMultiAi3dTier(e.target.value as MultiAi3dDetailTier)}
                        className="bg-white border border-black/15 rounded-md px-2 py-1 text-[10px] font-medium text-zinc-900"
                      >
                        <option value="ultra-micro-3d">3D Siêu chi tiết (6 tầng)</option>
                        <option value="cinema-pbr-3d">3D Điện ảnh PBR</option>
                        <option value="standard-3d">3D Tiêu chuẩn</option>
                      </select>
                      {onCreateNextLinkedEpisode && (
                        <button
                          type="button"
                          disabled={isCreatingNextEpisode || scenes.length === 0}
                          onClick={() => void handleGenerateNextLinkedEpisode()}
                          className="px-2.5 py-1 rounded-md bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>
                            {isCreatingNextEpisode
                              ? 'Đang tạo cầu nối...'
                              : `Tạo Tập Tiếp Theo (10s Liên Kết — Tập ${activeBible.episodeIndex + 1})`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 3-Stage Multi-AI Routing Telemetry */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[9.5px]">
                    {multiAiPlan.stages.map((st) => (
                      <div
                        key={st.stage}
                        className="px-2 py-1 rounded bg-white/80 border border-black/[0.06] flex flex-col gap-0.5"
                      >
                        <span className="font-bold text-zinc-800 truncate">{st.label}</span>
                        <span className="text-emerald-800 font-mono truncate">{st.providerName}</span>
                      </div>
                    ))}
                  </div>

                  {continuityFeedback && (
                    <div className="px-2 py-1 rounded bg-emerald-100/80 border border-emerald-300 text-emerald-950 text-[10px] font-medium">
                      {continuityFeedback}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Inline Free GPU Quick-Connect Strip */}
            <div className="pt-2 border-t border-emerald-200/70 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="url"
                  value={inlineWorkerUrl}
                  onChange={(e) => setInlineWorkerUrl(e.target.value)}
                  placeholder="Tùy chọn GPU 0đ: Dán URL https://xxxx.trycloudflare.com (Kaggle ComfyUI)"
                  className="flex-1 min-w-[200px] bg-white border border-black/[0.12] rounded-md px-2.5 py-1 text-[10.5px] font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
                <button
                  type="button"
                  disabled={!inlineWorkerUrl.trim() || isCheckingInlineGpu}
                  onClick={() => void handleInlineConnectComfyGpu()}
                  className="px-2.5 py-1 rounded-md bg-white hover:bg-zinc-100 disabled:opacity-40 border border-black/15 text-zinc-900 text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  {isCheckingInlineGpu ? 'Đang kiểm...' : 'Kết Nối & Lưu GPU'}
                </button>
              </div>

              {inlineGpuStatus && (
                <div
                  className={`px-2 py-1 rounded text-[10px] font-mono border ${
                    inlineGpuStatus.ok
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {inlineGpuStatus.message}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href="/api/video-ai/free-kit/kaggle-notebook"
                    download="SYNAPES_Free_Pixar3D_FLF2V_MMAudio_2xT4.ipynb"
                    className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 font-medium inline-flex items-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-emerald-600" />
                    <span>Tải Notebook Kaggle 2×T4</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyKaggleQuickCmd()}
                    className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKaggleCmd ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5 text-zinc-500" />}
                    <span>{copiedKaggleCmd ? 'Đã chép lệnh ✓' : 'Copy Lệnh Worker'}</span>
                  </button>
                  <a
                    href="/api/video-ai/free-kit/workflow"
                    download="comfyui_pixar_3d_flf2v_mmaudio_free.json"
                    className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 font-medium inline-flex items-center gap-1"
                  >
                    <Download className="w-2.5 h-2.5 text-indigo-600" />
                    <span>Workflow FLF2V (.json)</span>
                  </a>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAdvancedFreeStack((v) => !v)}
                  className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-800 font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <Users className="w-3 h-3 text-zinc-600" />
                  <span>{showAdvancedFreeStack ? 'Thu gọn Nâng cao ▲' : 'Tùy Chọn Nâng Cao (Nhân Vật & Provider) ▼'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* COLLAPSIBLE ADVANCED CHARACTER VAULT, PROVIDER & PANTOMIME CONTROLS */}
          {showAdvancedFreeStack && (
            <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/[0.06] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-900 text-[11px]">
                  <Users className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Kho Đa Nhân Vật &amp; Vẽ Keyframe 3D ($0 Free Stack)</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(project.pantomimeMode)}
                      onChange={(e) => handleTogglePantomimeMode(e.target.checked)}
                      className="rounded text-zinc-900"
                    />
                    <span>Kịch câm + Foley ($0)</span>
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={nativeAudioEnabled}
                      onChange={(e) => setNativeAudioEnabled(e.target.checked)}
                      className="rounded text-zinc-900"
                    />
                    <span>MMAudio / Native SFX</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                <select
                  value={freeImageProvider}
                  onChange={(e) => setFreeImageProvider(e.target.value as FreeImageKeyframeProvider)}
                  className="sm:col-span-5 bg-white border border-black/[0.1] rounded px-2 py-1 text-[10.5px] font-medium text-zinc-800"
                >
                  {FREE_IMAGE_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.freeBadge})
                    </option>
                  ))}
                </select>
                {FREE_IMAGE_PROVIDERS.find((p) => p.id === freeImageProvider)?.requiresApiKey && (
                  <input
                    type="password"
                    value={freeImageToken}
                    onChange={(e) => setFreeImageToken(e.target.value)}
                    placeholder="Free Token (chỉ giữ trên RAM phiên này)"
                    className="sm:col-span-7 bg-white border border-black/[0.1] rounded px-2 py-1 text-[10.5px] font-mono"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                <input
                  type="text"
                  value={newCharName}
                  onChange={(e) => setNewCharName(e.target.value)}
                  placeholder="Tên nhân vật (vd: Ếch Xanh)"
                  className="sm:col-span-3 bg-white border border-black/[0.1] rounded px-2 py-1 text-[10.5px]"
                />
                <input
                  type="text"
                  value={newCharAnchor}
                  onChange={(e) => setNewCharAnchor(e.target.value)}
                  placeholder="Đặc điểm khóa (vd: plump olive green frog, cream belly, huge orange eyes)"
                  className="sm:col-span-6 bg-white border border-black/[0.1] rounded px-2 py-1 text-[10.5px]"
                />
                <button
                  type="button"
                  disabled={!newCharName.trim() || !newCharAnchor.trim() || isDrawingCharSheet}
                  onClick={() => void handleGenerateCharacterSheet()}
                  className="sm:col-span-3 px-2 py-1 rounded bg-zinc-900 hover:bg-black disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer flex items-center justify-center gap-1"
                >
                  <ImageIcon className="w-3 h-3 text-emerald-400" />
                  <span>{isDrawingCharSheet ? 'Đang vẽ...' : 'Vẽ Sheet ($0)'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.06]">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={isBatchDrawingKeyframes || isBatchRendering || scenes.length === 0}
                    onClick={() => void handleBatchDrawKeyframes()}
                    className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer flex items-center gap-1 shadow-2xs"
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>{isBatchDrawingKeyframes ? 'Đang vẽ hàng loạt...' : 'Vẽ Keyframe Toàn Bộ Cảnh ($0)'}</span>
                  </button>
                  <label className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoChainLastFrame}
                      onChange={(e) => setAutoChainLastFrame(e.target.checked)}
                      className="rounded text-zinc-900"
                    />
                    <span>Auto-Chain khung cuối (FLF2V)</span>
                  </label>
                </div>
              </div>

              {charSheetMsg && <div className="text-[10px] text-zinc-600 font-mono">{charSheetMsg}</div>}

              {(project.characterSheets || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(project.characterSheets || []).map((ch) => (
                    <div
                      key={ch.id}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white border border-black/[0.08] text-[10px]"
                    >
                      {ch.referenceImageUrl && (
                        <img
                          src={ch.referenceImageUrl}
                          alt={ch.name}
                          className="w-5 h-5 rounded object-cover border border-black/[0.08]"
                        />
                      )}
                      <span className="font-semibold text-zinc-900">{ch.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCharacterSheet(ch.id)}
                        className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                        title="Xóa nhân vật khỏi kho"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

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
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {scenes.map((scene, idx) => {
                  const prevScene = idx > 0 ? scenes[idx - 1] : undefined;
                  const hasPrevClip = Boolean(
                    prevScene?.clipUrl ||
                      (prevScene?.customMediaType === 'video' && prevScene.customMediaUrl)
                  );
                  const hasVideo =
                    Boolean(scene.clipUrl) ||
                    (scene.customMediaType === 'video' && Boolean(scene.customMediaUrl));
                  const st = sceneStatusMap[scene.id];
                  const isWorking =
                    st?.status === 'queued' ||
                    st?.status === 'processing' ||
                    st?.status === 'rate_limited';
                  const sceneTakes = scene.takes || [];
                  const foleyList =
                    scene.foleyCues && scene.foleyCues.length > 0
                      ? scene.foleyCues
                      : inferFoleyCuesFromScene(scene.visualPrompt, scene.sfx);

                  return (
                    <div
                      key={scene.id}
                      className="px-2.5 py-2 rounded-lg border border-black/[0.06] bg-zinc-50/70 space-y-1.5"
                    >
                      {/* Row 1: Thumbnail + Title + Unwrapped Status Badge + Delete */}
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {scene.imageUrl && (
                            <img
                              src={scene.imageUrl}
                              alt={`Start-Frame #${scene.sceneNumber}`}
                              className="w-11 h-7 rounded object-cover border border-black/10 flex-shrink-0 bg-zinc-200"
                              title="Start-Frame Keyframe"
                            />
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[9px] font-mono font-bold flex-shrink-0">
                            #{scene.sceneNumber}
                          </span>
                          <span
                            className="text-[11px] font-semibold text-zinc-900 truncate min-w-0 flex-1"
                            title={scene.headline || `Phân cảnh ${scene.sceneNumber}`}
                          >
                            {scene.headline || `Phân cảnh ${scene.sceneNumber}`}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {scene.endFrameImageUrl && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-mono font-semibold whitespace-nowrap">
                              End-Frame ✓
                            </span>
                          )}
                          {hasVideo ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold whitespace-nowrap">
                              {scene.clipUrl?.startsWith('/api/render-jobs/saved')
                                ? 'Đã lưu SYNAPES ✓'
                                : 'Video Chuyển Động ✓'}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-zinc-200/80 text-zinc-600 text-[9px] font-mono whitespace-nowrap">
                              Chưa có clip
                            </span>
                          )}
                          {hasVideo && (
                            <button
                              type="button"
                              onClick={() => handleClearSceneVideo(scene)}
                              title="Gỡ clip video khỏi phân cảnh này"
                              className="p-1 rounded bg-white hover:bg-rose-50 text-zinc-400 hover:text-rose-600 border border-black/[0.08] cursor-pointer flex-shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {st?.message && (
                        <div
                          className={`text-[10px] truncate ${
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

                      {/* Row 2: Action buttons wrapping cleanly with zero horizontal clipping */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={drawingSceneId === scene.id}
                          onClick={() => void handleDrawSceneKeyframe(scene)}
                          className="px-2 py-1 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                          title="Vẽ Start-Frame chuẩn Pixar miễn phí $0 cho cảnh này"
                        >
                          <ImageIcon className="w-3 h-3 text-emerald-600 flex-shrink-0" />
                          <span>{drawingSceneId === scene.id ? 'Đang vẽ' : 'Vẽ Keyframe $0'}</span>
                        </button>

                        {hasPrevClip && (
                          <button
                            type="button"
                            onClick={() => void handleChainPrevLastFrame(scene, prevScene)}
                            className="px-2 py-1 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-700 text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                            title="Lấy khung hình cuối của cảnh trước làm Start-Frame cảnh này"
                          >
                            <Link2 className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                            <span>Nối Khung Cuối</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!hasApiCredential || isWorking || isBatchRendering}
                          onClick={() => void handleRenderSingleScene(scene)}
                          className="px-2 py-1 rounded bg-white hover:bg-zinc-900 hover:text-white disabled:opacity-40 border border-black/10 text-zinc-800 text-[10px] font-semibold cursor-pointer inline-flex items-center gap-1 transition whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`w-3 h-3 flex-shrink-0 ${isWorking ? 'animate-spin' : ''}`}
                          />
                          <span>{isWorking ? 'Đang chạy' : hasVideo ? 'Sinh Take Mới' : 'Sinh Clip AI'}</span>
                        </button>
                      </div>

                      {(sceneTakes.length > 0 || foleyList.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-black/[0.04]">
                          {sceneTakes.map((tk) => (
                            <button
                              key={tk.id}
                              type="button"
                              onClick={() =>
                                updateSingleSceneClip(scene.id, {
                                  clipUrl: tk.videoUrl,
                                  videoJobId: tk.jobId,
                                  videoProvider: tk.provider,
                                  activeTakeId: tk.id,
                                })
                              }
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono cursor-pointer border ${
                                scene.activeTakeId === tk.id
                                  ? 'bg-zinc-900 text-white border-zinc-900'
                                  : 'bg-white text-zinc-700 border-black/10 hover:bg-zinc-100'
                              }`}
                            >
                              Take #{tk.takeIndex}
                            </button>
                          ))}
                          {foleyList.map((cue) => (
                            <button
                              key={cue.id}
                              type="button"
                              onClick={() => void previewFoleyCue(cue)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[9.5px] cursor-pointer hover:bg-amber-100"
                              title="Nghe thử Foley SFX $0"
                            >
                              <Volume2 className="w-2.5 h-2.5" />
                              <span>{cue.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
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
