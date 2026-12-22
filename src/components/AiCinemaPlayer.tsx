import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  StoryboardScene,
  ColorGradeLut,
  VfxOverlayType,
  SubtitleStyle,
  SubtitlePosition,
  VideoGenre,
  EditSkillPresetId,
} from '../types';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Subtitles,
  Download,
  RefreshCw,
  Maximize2,
  Mic,
  Film,
  Upload,
  Palette,
  X,
  FileVideo,
  Globe,
  Search,
  Music,
  Wand2,
  Layers,
} from 'lucide-react';
import {
  buildAiSceneImageUrl,
  classifyTopicDomainClient,
  detectVideoGenre,
  extractCleanSubject,
  CLIENT_DOMAIN_PHOTO_POOLS,
  getActiveCoreVideoRepos,
} from '../services/aiScriptGeneratorService';
import {
  StudioAudioSynthesizer,
  resolveVoiceProfileById,
  resolveSceneVoiceParams,
  normalizeBgmVolumeRatio,
  buildNonOverlappingExportAudioPlan,
} from '../services/voiceStudioService';
import { fixWebmDuration } from '../utils/webmDurationFix';
import type * as ThreeDStageModule from '../utils/threeDStageRenderer';
import {
  exportCanvasWithMediabunnyMp4,
  isWebCodecsExportSupported,
} from '../utils/webCodecsMp4Exporter';
import { getActiveSession } from '../services/userProfileService';
import { saveProjectVideoBlobToIdb } from '../services/localAccountVaultIdb';
import { renderPaperArtStageToCanvas } from '../utils/paperArtStageRenderer';
import {
  applyGlSceneTransition,
  pickSceneTransitionPreset,
  TRANSITION_PRESET_CATALOG,
  normalizeTransitionHint,
  disposeGlTransitionCompositor,
} from '../utils/glTransitionCompositor';
import {
  EDIT_SKILL_LIST,
  EDIT_SKILL_PRESETS,
  resolveActiveEditSkill,
  computeEasedCameraTransform,
} from '../utils/cinemaEditSkillsEngine';
import { getAuthHeaders } from '../services/userProfileService';
import { AiCinemaPlayerProps, formatTime } from '../features/cinema-player/cinemaConstants';
import {
  computeFramingViewport,
  drawCinematicOpticalPass,
  resolveTrimmedVideoTime,
} from '../utils/cinemaOpticalEffects';
import {
  inferFoleyCuesFromScene,
  previewFoleyCue,
  synthesizeFoleyPcm,
} from '../utils/foleySfxEngine';

export const AiCinemaPlayer: React.FC<AiCinemaPlayerProps> = ({
  project,
  aspectRatio,
  showSocialMockup: _showSocialMockup,
  activeSceneId,
  onSelectScene,
  onUpdateProject,
  onOpenVoiceStudio,
  onOpenShortcutsModal,
  onOpenStitcherStudio,
}) => {
  const scenes = useMemo(
    () => (project.storyboard && project.storyboard.length > 0 ? project.storyboard : []),
    [project.storyboard]
  );
  const totalDuration = scenes.reduce((acc, s) => Math.max(acc, s.endSec || 0), 0) || project.duration || 48;

  const effectiveDomain = classifyTopicDomainClient(
    `${project.title} ${(project.metadata?.tags || []).join(' ')}`
  );
  const effectiveGenre: VideoGenre =
    project.videoGenre || detectVideoGenre(project.title, project.title, effectiveDomain);
  const isHardwareKeynoteProject =
    effectiveGenre === 'apple-keynote' && effectiveDomain === 'hardware';

  const initialPresetSkill =
    project.editSkillPreset && EDIT_SKILL_PRESETS[project.editSkillPreset]
      ? EDIT_SKILL_PRESETS[project.editSkillPreset]
      : null;

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isTtsEnabled] = useState<boolean>(true);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(
    () => initialPresetSkill?.defaultSubtitleStyle || 'apple-minimal'
  );
  const [subtitlePosition, setSubtitlePosition] = useState<SubtitlePosition>('bottom');
  const [activeLut, setActiveLut] = useState<ColorGradeLut>(() =>
    initialPresetSkill?.defaultLut ||
    (effectiveGenre === 'news-broadcast' || effectiveGenre === 'finance-analysis'
      ? 'studio-clean'
      : 'apple-keynote')
  );
  const [activeVfx, setActiveVfx] = useState<VfxOverlayType>(
    () => initialPresetSkill?.defaultVfx || 'vignette'
  );
  const [anamoLetterbox, setAnamoLetterbox] = useState<boolean>(false);
  const [visualRenderMode] = useState<
    'auto-genre' | 'threejs-3d' | 'paper-art' | 'news-24h' | 'clean-photo'
  >(() => {
    const sig = `${project.title} ${(project.metadata?.tags || []).join(' ')} ${project.metadata?.description || ''}`;
    if (/paper-art|tranh\s*giấy|cắt\s*giấy|rough\.?js|vẽ\s*tay/i.test(sig)) return 'paper-art';
    if (/3d-presenter|3d-character|three\.?js|motion-transitions|gl-transitions/i.test(sig)) return 'threejs-3d';
    return 'auto-genre';
  });
  const [showBroadcastHud] = useState<boolean>(false);
  const [editSkillOverride, setEditSkillOverride] = useState<EditSkillPresetId | 'auto'>(
    () => project.editSkillPreset || 'auto'
  );
  const activeEditSkill = resolveActiveEditSkill(project, editSkillOverride);

  const glFromCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glToCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastGlSceneIdxRef = useRef<number>(-1);

  // File upload ref for BGM music track
  const bgmFileInputRef = useRef<HTMLInputElement | null>(null);

  // Image & Video B-roll preloading caches per scene ID + Frame-Hold chống nhấp nháy khung đen
  const loadedImagesRef = useRef<Record<number, HTMLImageElement>>({});
  const loadedSecondaryImagesRef = useRef<Record<number, HTMLImageElement>>({});
  const loadedVideosRef = useRef<Record<number, HTMLVideoElement>>({});
  const lastValidBackdropRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  const [loadedCount, setLoadedCount] = useState<number>(0);
  const [loadedVideosCount, setLoadedVideosCount] = useState<number>(0);
  const [regenVersion] = useState<number>(0);

  // Active GitHub Repo Skills (3D Character + Video Edit) đọc trực tiếp từ localStorage
  const [show3dPresenterHud] = useState<boolean>(() =>
    /3d|nhân vật 3d|presenter|mc ảo|sadtalker|liveportrait|three\.?js/i.test(
      `${project.title} ${(project.metadata?.tags || []).join(' ')} ${project.metadata?.description || ''}`
    )
  );

  // Real Video Export state (Mặc định 1x Chuẩn để khớp tuyệt đối 1:1 âm thanh & thời lượng)
  const [isExportingVideo, setIsExportingVideo] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStatusText, setExportStatusText] = useState<string>('');
  const [exportScope, setExportScope] = useState<'full' | 'current'>('full');
  const [exportSpeedMultiplier, setExportSpeedMultiplier] = useState<1 | 2 | 4>(1);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const exportCancelRef = useRef<(() => void) | null>(null);

  // Color Grade & VFX quick modal + Transitions + BGM drawer + Voice sync
  const [showLutPaletteModal, setShowLutPaletteModal] = useState<boolean>(false);
  const [showTransitionModal, setShowTransitionModal] = useState<boolean>(false);
  const [showBgmQuickModal, setShowBgmQuickModal] = useState<boolean>(false);
  const [isSyncingVoiceTimeline, setIsSyncingVoiceTimeline] = useState<boolean>(false);
  const [voiceSyncNotice, setVoiceSyncNotice] = useState<string>('');
  const isExportingVideoRef = useRef<boolean>(false);
  const threeDStageModuleRef = useRef<typeof ThreeDStageModule | null>(null);
  const threeDStagePromiseRef = useRef<Promise<typeof ThreeDStageModule | null> | null>(null);
  const customGltfAvatarRef = useRef<Awaited<ReturnType<typeof ThreeDStageModule.loadCustomGltfAvatar>>>(null);

  const ensureThreeDStageModule = (): Promise<typeof ThreeDStageModule | null> => {
    if (threeDStageModuleRef.current) {
      return Promise.resolve(threeDStageModuleRef.current);
    }
    if (!threeDStagePromiseRef.current) {
      threeDStagePromiseRef.current = import('../utils/threeDStageRenderer')
        .then((mod) => {
          threeDStageModuleRef.current = mod;
          return mod;
        })
        .catch(() => null);
    }
    return threeDStagePromiseRef.current;
  };

  useEffect(() => {
    const looksLike3d =
      effectiveGenre === '3d-animation' ||
      effectiveDomain === 'animation-3d' ||
      (Array.isArray(project.character3dAssets) && project.character3dAssets.length > 0) ||
      /3d|pixar|zodiac|con giáp|ếch|chuồn|vịt|côn trùng|countryside|threejs/i.test(
        project.title || ''
      );
    if (looksLike3d) {
      void ensureThreeDStageModule();
    }
  }, [project.id, project.title, effectiveGenre, effectiveDomain, project.character3dAssets]);

  useEffect(() => {
    const assets = Array.isArray(project.character3dAssets) ? project.character3dAssets : [];
    const preferredAsset =
      assets.find((a) => a.approvalStatus === 'approved' && (a.glbUrl || a.jobId)) ||
      assets.find((a) => Boolean(a.glbUrl || a.jobId));
    if (!preferredAsset) {
      customGltfAvatarRef.current = null;
      return;
    }
    const targetUrl =
      preferredAsset.jobId
        ? `/api/assets-3d/glb-proxy?jobId=${encodeURIComponent(preferredAsset.jobId)}`
        : String(preferredAsset.glbUrl || '');
    if (!targetUrl) return;
    let active = true;
    ensureThreeDStageModule()
      .then((mod) => (mod ? mod.loadCustomGltfAvatar(targetUrl) : null))
      .then((group) => {
        if (active) customGltfAvatarRef.current = group;
      })
      .catch(() => {
        if (active) customGltfAvatarRef.current = null;
      });
    return () => {
      active = false;
    };
  }, [project.character3dAssets]);

  useEffect(() => {
    isExportingVideoRef.current = isExportingVideo;
  }, [isExportingVideo]);

  // Real Internet Image Search modal
  const [showInternetImageModal, setShowInternetImageModal] = useState<boolean>(false);
  const [internetSearchQuery, setInternetSearchQuery] = useState<string>(() =>
    extractCleanSubject(project.title)
  );
  const [internetImages, setInternetImages] = useState<
    Array<{ id: string; title: string; url: string; proxyUrl: string; source: string }>
  >([]);
  const [isSearchingInternet, setIsSearchingInternet] = useState<boolean>(false);

  const handleSelectEditSkill = (presetId: EditSkillPresetId | 'auto') => {
    setEditSkillOverride(presetId);
    if (presetId !== 'auto' && EDIT_SKILL_PRESETS[presetId]) {
      const sk = EDIT_SKILL_PRESETS[presetId];
      setActiveLut(sk.defaultLut);
      setActiveVfx(sk.defaultVfx);
      setSubtitleStyle(sk.defaultSubtitleStyle);
    }
    onUpdateProject?.({
      ...project,
      editSkillPreset: presetId === 'auto' ? undefined : presetId,
    });
    synthRef.current?.playSfx('chime');
  };

  const handleApplySceneTransition = (preset: string, applyAll: boolean) => {
    if (!onUpdateProject || !currentScene) return;
    const updatedStoryboard = project.storyboard.map((s) =>
      applyAll || s.id === currentScene.id ? { ...s, transition: preset } : s
    );
    onUpdateProject({ ...project, storyboard: updatedStoryboard });
    synthRef.current?.playSfx('chime');
    setShowTransitionModal(false);
  };

  const handleAutoSyncVoiceTimeline = async () => {
    if (!synthRef.current || !onUpdateProject || scenes.length === 0 || isSyncingVoiceTimeline) return;
    setIsSyncingVoiceTimeline(true);
    setVoiceSyncNotice('Đang đo thời lượng thực tế Neural TTS từng cảnh...');
    try {
      synthRef.current.resume();
      const measured = await synthRef.current.preloadAndMeasureScenesVoiceover(scenes);
      const durById = new Map<number, number>();
      measured.forEach((m) => {
        if (m.durationSec > 0.25) durById.set(m.sceneId, m.durationSec);
      });

      let cursorSec = 0;
      const breathGap = activeEditSkill.breathGapSec || 0.25;
      const syncedScenes = scenes.map((sc) => {
        const prevDur = Math.max(2, (sc.endSec || 6) - (sc.startSec || 0));
        const realVoiceDur = durById.get(sc.id);
        const targetDur = realVoiceDur
          ? Math.max(3, Math.ceil((realVoiceDur + breathGap) * 10) / 10)
          : prevDur;
        const nextScene: StoryboardScene = {
          ...sc,
          startSec: Number(cursorSec.toFixed(2)),
          endSec: Number((cursorSec + targetDur).toFixed(2)),
        };
        cursorSec = nextScene.endSec;
        return nextScene;
      });

      const newTotal = Number(Math.max(4, cursorSec).toFixed(2));
      onUpdateProject({
        ...project,
        duration: newTotal,
        storyboard: syncedScenes,
      });
      setVoiceSyncNotice(`Đã khớp ${durById.size}/${scenes.length} cảnh (${newTotal}s)`);
      synthRef.current.playSfx('chime');
      setTimeout(() => setVoiceSyncNotice(''), 4200);
    } catch (err) {
      console.warn('Auto-sync voice timeline error:', err);
      setVoiceSyncNotice('Không thể đo toàn bộ giọng lúc này');
      setTimeout(() => setVoiceSyncNotice(''), 3000);
    } finally {
      setIsSyncingVoiceTimeline(false);
    }
  };

  const handleBgmFileSelected = (file: File | undefined) => {
    if (!file || !onUpdateProject) return;
    if (file.size > 12 * 1024 * 1024) {
      alert('File nhạc nền vượt quá giới hạn 12MB. Vui lòng chọn file MP3/WAV gọn nhẹ hơn.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = typeof ev.target?.result === 'string' ? ev.target.result : '';
      if (!dataUrl) return;
      let decodedDurationSec: number | undefined;
      try {
        const arr = await file.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const tmpCtx = new AudioCtx();
        const decoded = await tmpCtx.decodeAudioData(arr);
        decodedDurationSec = Number(decoded.duration.toFixed(1));
        tmpCtx.close().catch(() => {});
      } catch {
        /* ignore audio decode error */
      }

      onUpdateProject({
        ...project,
        musicTrack: {
          ...(project.musicTrack || { name: file.name, license: 'User Uploaded BGM', volume: 24 }),
          name: file.name,
          license: 'Nhạc nền tải lên (MP3/WAV)',
          volume: project.musicTrack?.volume ?? 24,
          customBgmUrl: dataUrl,
          customBgmFileName: file.name,
          customBgmDurationSec: decodedDurationSec,
          loop: project.musicTrack?.loop ?? true,
          fadeInSec: project.musicTrack?.fadeInSec ?? 0.45,
          fadeOutSec: project.musicTrack?.fadeOutSec ?? 0.6,
          duckingEnabled: project.musicTrack?.duckingEnabled ?? true,
        },
      });
      synthRef.current?.playSfx('chime');
    };
    reader.readAsDataURL(file);
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const currentSpokenSceneRef = useRef<number | null>(null);
  const firedFoleyKeysRef = useRef<Set<string>>(new Set());

  // Stable refs for 60fps requestAnimationFrame loop (prevents re-render teardown bug!)
  const currentTimeRef = useRef<number>(0);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const playheadThumbRef = useRef<HTMLDivElement | null>(null);
  const scrubberInputRef = useRef<HTMLInputElement | null>(null);
  const timeReadoutRef = useRef<HTMLSpanElement | null>(null);
  const lastSyncedSceneIdxRef = useRef<number>(-1);
  const syncScrubberDomRef = useRef<(timeSec: number, durSec: number) => void>((timeSec: number, durSec: number) => {
    const safeDur = durSec > 0 ? durSec : 1;
    const pct = Math.max(0, Math.min(100, (timeSec / safeDur) * 100));
    if (progressFillRef.current) progressFillRef.current.style.width = `${pct}%`;
    if (playheadThumbRef.current) playheadThumbRef.current.style.left = `${pct}%`;
    if (scrubberInputRef.current) scrubberInputRef.current.value = String(timeSec);
    if (timeReadoutRef.current) timeReadoutRef.current.textContent = formatTime(timeSec);
  });
  const isPlayingRef = useRef<boolean>(isPlaying);
  const isMutedRef = useRef<boolean>(isMuted);
  const playbackSpeedRef = useRef<number>(playbackSpeed);
  const totalDurationRef = useRef<number>(totalDuration);
  const scenesRef = useRef<StoryboardScene[]>(scenes);
  const drawCinemaCanvasRef = useRef<(clockSec: number, overrideTimeSec?: number) => void>(() => {});
  const voiceHoldStartMsRef = useRef<number | null>(null);
  const voiceFetchWaitStartMsRef = useRef<number | null>(null);
  const masterAudioElementRef = useRef<HTMLAudioElement | null>(null);
  const masterAudioUrl =
    project.customAudioUrl ||
    (project.voiceoverTrack?.isCustomMasterAudio ? project.voiceoverTrack?.audioUrl : '') ||
    '';
  const masterAudioUrlRef = useRef<string>(masterAudioUrl);
  const isTtsEnabledRef = useRef<boolean>(isTtsEnabled);
  const pantomimeModeRef = useRef<boolean>(Boolean(project.pantomimeMode));

  useEffect(() => {
    pantomimeModeRef.current = Boolean(project.pantomimeMode);
  }, [project.pantomimeMode]);

  useEffect(() => {
    masterAudioUrlRef.current = masterAudioUrl;
  }, [masterAudioUrl]);

  useEffect(() => {
    isTtsEnabledRef.current = isTtsEnabled;
  }, [isTtsEnabled]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    if (!isPlaying) {
      setCurrentTime(currentTimeRef.current);
      syncScrubberDomRef.current(currentTimeRef.current, totalDurationRef.current || 48);
    }
  }, [isPlaying]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  useEffect(() => {
    totalDurationRef.current = totalDuration;
  }, [totalDuration]);

  useEffect(() => {
    scenesRef.current = scenes;
  }, [scenes]);

  const seekToTime = useCallback((newTimeSec: number) => {
    const clamped = Math.max(0, Math.min(totalDurationRef.current || 48, newTimeSec));
    currentTimeRef.current = clamped;
    syncScrubberDomRef.current(clamped, totalDurationRef.current || 48);
    lastSyncedSceneIdxRef.current = scenesRef.current.findIndex((s) => clamped >= s.startSec && clamped < s.endSec);
    setCurrentTime(clamped);
    voiceHoldStartMsRef.current = null;
    voiceFetchWaitStartMsRef.current = null;
    lastFrameTimeRef.current = performance.now();
    if (masterAudioElementRef.current) {
      try {
        masterAudioElementRef.current.currentTime = clamped;
      } catch {
        /* ignore seek error */
      }
    }
    const scIdx = scenes.findIndex((s) => clamped >= s.startSec && clamped < s.endSec);
    const activeSc = scenes[scIdx !== -1 ? scIdx : clamped >= (totalDurationRef.current || 0) ? Math.max(0, scenes.length - 1) : 0];
    Object.entries(loadedVideosRef.current).forEach(([idStr, vid]) => {
      if (!vid) return;
      if (activeSc && Number(idStr) === activeSc.id && vid.readyState >= 2) {
        const dur = vid.duration && isFinite(vid.duration) && vid.duration > 0.5 ? vid.duration : 12;
        const targetVidSec = resolveTrimmedVideoTime(
          Math.max(0, clamped - activeSc.startSec),
          dur,
          activeSc.trimStartSec,
          activeSc.trimEndSec,
          activeSc.playbackRate
        );
        try {
          if (Math.abs(vid.currentTime - targetVidSec) > 0.15) {
            vid.currentTime = targetVidSec;
          }
        } catch {
          /* ignore video seek error */
        }
      } else if (!vid.paused) {
        try {
          vid.pause();
        } catch {
          /* ignore video pause error */
        }
      }
    });
    drawCinemaCanvasRef.current(performance.now() / 1000, clamped);
  }, [scenes]);

  // Web Audio Studio Synthesizer Ref (BGM + Voice Formant + SFX)
  const synthRef = useRef<StudioAudioSynthesizer | null>(null);

  // Initialize Audio Synthesizer once
  useEffect(() => {
    synthRef.current = new StudioAudioSynthesizer();
    return () => {
      synthRef.current?.destroy();
    };
  }, []);

  // Nạp trước câu thoại Cảnh 0 & Cảnh 1 ngay khi mở dự án để không bị trễ/mất chữ đầu
  useEffect(() => {
    if (scenes.length === 0 || masterAudioUrl) return;
    synthRef.current?.preloadSingleSceneVoiceover(scenes[0]);
    if (scenes[1]) {
      synthRef.current?.preloadSingleSceneVoiceover(scenes[1]);
    }
  }, [project.id, masterAudioUrl, scenes]);

  // Determine current scene from currentTime
  const getCurrentSceneIndex = useCallback(
    (timeSec: number): number => {
      if (scenes.length === 0) return 0;
      const idx = scenes.findIndex((s) => timeSec >= s.startSec && timeSec < s.endSec);
      if (idx !== -1) return idx;
      if (timeSec >= totalDuration) return scenes.length - 1;
      return 0;
    },
    [scenes, totalDuration]
  );

  const currentSceneIndex = getCurrentSceneIndex(currentTime);
  const currentScene: StoryboardScene | undefined = scenes[currentSceneIndex] || scenes[0];

  // Preload Real Internet Images & Moving Video B-Roll via CORS-Safe Proxies
  useEffect(() => {
    let isMounted = true;
    loadedImagesRef.current = {};
    loadedSecondaryImagesRef.current = {};

    Object.values(loadedVideosRef.current).forEach((v) => {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
        /* ignore video cleanup error */
      }
    });
    loadedVideosRef.current = {};

    const resetRafId = requestAnimationFrame(() => {
      if (!isMounted) return;
      setLoadedCount(0);
      setLoadedVideosCount(0);
    });
    const countedImgIds = new Set<number>();
    const countedVidIds = new Set<number>();

    const domainPhotos =
      CLIENT_DOMAIN_PHOTO_POOLS[effectiveDomain] || CLIENT_DOMAIN_PHOTO_POOLS.news;
    const curatedPool = domainPhotos.map(
      (u, poolIdx) =>
        `/api/image-proxy?domain=${effectiveDomain}&idx=${poolIdx}&url=${encodeURIComponent(u)}`
    );

    const markImgLoaded = (scId: number, loadedImg: HTMLImageElement) => {
      if (!isMounted) return;
      loadedImagesRef.current[scId] = loadedImg;
      if (!countedImgIds.has(scId)) {
        countedImgIds.add(scId);
        setLoadedCount(countedImgIds.size);
      }
      drawCinemaCanvasRef.current(performance.now() / 1000, currentTimeRef.current);
    };

    const loadCorsImage = (rawUrl: string, idx: number, onReady: (imgEl: HTMLImageElement) => void, allowCuratedFallback = true) => {
      const proxied =
        rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
          ? `/api/image-proxy?domain=${effectiveDomain}&idx=${idx}&url=${encodeURIComponent(rawUrl)}`
          : rawUrl;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = proxied;
      img.onload = () => onReady(img);
      img.onerror = () => {
        if (!isMounted || !allowCuratedFallback) return;
        const fb = new Image();
        fb.crossOrigin = 'anonymous';
        fb.src = curatedPool[idx % curatedPool.length];
        fb.onload = () => onReady(fb);
        fb.onerror = () => {
          if (!isMounted) return;
          const directPhoto = new Image();
          directPhoto.crossOrigin = 'anonymous';
          let directSrc = domainPhotos[idx % domainPhotos.length];
          if (rawUrl.startsWith('https://')) {
            directSrc = rawUrl;
          } else if (rawUrl.includes('url=')) {
            try {
              const uParam = new URL(rawUrl, window.location.origin).searchParams.get('url');
              if (uParam && uParam.startsWith('https://')) directSrc = uParam;
            } catch {
              /* ignore URL parse error */
            }
          }
          directPhoto.src = directSrc;
          directPhoto.onload = () => onReady(directPhoto);
        };
      };
    };

    const isPure3dStageProject =
      Boolean(project.lockWikimediaSearch) ||
      effectiveGenre === '3d-animation' ||
      effectiveDomain === 'animation-3d';

    const createdBlobUrls: string[] = [];

    scenes.forEach((sc, idx) => {
      // P0-4 Fix: Dự án hoạt hình 3D dựng cảnh bằng WebGL/Canvas3D toàn màn hình -> khóa triệt để tìm B-Roll / ảnh stock Wikimedia
      if (isPure3dStageProject && !sc.customMediaUrl && !sc.imageUrl && !sc.clipUrl) {
        return;
      }

      const rawSource =
        (sc.customMediaType !== 'video' ? sc.customMediaUrl : '') ||
        sc.imageUrl ||
        buildAiSceneImageUrl(
          sc.visualPrompt,
          aspectRatio,
          idx + 1 + regenVersion * 17,
          effectiveDomain
        );

      if (!isPure3dStageProject || (sc.customMediaType !== 'video' && sc.customMediaUrl) || sc.imageUrl) {
        loadCorsImage(rawSource, idx, (imgEl) => markImgLoaded(sc.id, imgEl), !isPure3dStageProject);
      }

      // Preload distinct secondary evidence photo for Beat 2 Split/PiP (bỏ qua nếu là dự án thuần 3D)
      if (!isPure3dStageProject) {
        const secSource =
          sc.secondaryImageUrl ||
          curatedPool[(idx + Math.max(1, Math.floor(curatedPool.length / 2))) % curatedPool.length];
        loadCorsImage(
          secSource,
          idx + 5,
          (secEl) => {
            if (!isMounted) return;
            loadedSecondaryImagesRef.current[sc.id] = secEl;
          },
          false
        );
      }

      // Preload live streaming B-Roll Video: ưu tiên tuyệt đối clipUrl / video tải lên (ngay cả khi đã có customMediaUrl ảnh tĩnh)
      const hasExplicitScenePhoto =
        Boolean(sc.imageUrl && sc.imageUrl.trim()) ||
        Boolean(sc.customMediaUrl && sc.customMediaType !== 'video');
      const explicitVideoSrc =
        sc.customMediaType === 'video' && sc.customMediaUrl
          ? sc.customMediaUrl
          : sc.clipUrl
            ? sc.clipUrl
            : '';
      const fallbackStockVideoSrc =
        !explicitVideoSrc && !isPure3dStageProject && !hasExplicitScenePhoto
          ? `/api/video-proxy?domain=${encodeURIComponent(effectiveDomain)}&idx=${idx}`
          : '';
      const rawVideoSrc = explicitVideoSrc || fallbackStockVideoSrc;

      if (rawVideoSrc) {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        if (explicitVideoSrc) {
          vid.dataset.explicitClip = '1';
        }

        let triedPoolFallback = false;
        const onVideoReady = () => {
          if (!isMounted) return;
          loadedVideosRef.current[sc.id] = vid;
          if (!countedVidIds.has(sc.id)) {
            countedVidIds.add(sc.id);
            setLoadedVideosCount(countedVidIds.size);
          }
          drawCinemaCanvasRef.current(performance.now() / 1000, currentTimeRef.current);
        };

        vid.addEventListener('loadeddata', onVideoReady);
        vid.addEventListener('canplay', onVideoReady);
        vid.addEventListener('error', () => {
          if (!isMounted || triedPoolFallback || explicitVideoSrc) return;
          triedPoolFallback = true;
          const fallbackSrc = `/api/video-proxy?domain=${encodeURIComponent(effectiveDomain)}&idx=${idx}`;
          if (vid.src && !vid.src.endsWith(fallbackSrc)) {
            vid.src = fallbackSrc;
            vid.load();
          }
        });

        if (
          rawVideoSrc.startsWith('/api/render-jobs/media') ||
          rawVideoSrc.startsWith('/api/render-jobs/saved')
        ) {
          fetch(rawVideoSrc, {
            credentials: 'include',
            headers: { ...getAuthHeaders() },
          })
            .then((resp) => (resp.ok ? resp.blob() : Promise.reject(new Error(`HTTP ${resp.status}`))))
            .then((blob) => {
              if (!isMounted) return;
              const objUrl = URL.createObjectURL(blob);
              createdBlobUrls.push(objUrl);
              vid.src = objUrl;
              vid.load();
            })
            .catch(() => {
              // Giữ nguyên ảnh Keyframe nếu media protected lỗi tải
            });
        } else {
          const videoProxySrc =
            rawVideoSrc.startsWith('http://') || rawVideoSrc.startsWith('https://')
              ? `/api/video-proxy?domain=${encodeURIComponent(effectiveDomain)}&idx=${idx}&url=${encodeURIComponent(rawVideoSrc)}`
              : rawVideoSrc;
          vid.src = videoProxySrc;
          vid.load();
        }
      }
    });

    return () => {
      isMounted = false;
      cancelAnimationFrame(resetRafId);
      createdBlobUrls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          /* ignore */
        }
      });
      Object.values(loadedVideosRef.current).forEach((v) => {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {
          /* ignore unmount video cleanup error */
        }
      });
    };
  }, [project.id, scenes, aspectRatio, regenVersion, effectiveDomain, effectiveGenre, project.lockWikimediaSearch]);

  // Giải phóng toàn bộ WebGLRenderer / GLSL context khi rời trình phát để chống rò rỉ VRAM
  useEffect(() => {
    return () => {
      threeDStageModuleRef.current?.disposeAll3dStageRenderers();
      threeDStageModuleRef.current?.disposeDragonfly3dStage();
      threeDStageModuleRef.current?.disposeSwampFrog3dStage();
      disposeGlTransitionCompositor();
    };
  }, []);

  // Jump to scene when activeSceneId changes
  useEffect(() => {
    if (activeSceneId != null) {
      const target = scenes.find((s) => s.id === activeSceneId);
      if (target) {
        seekToTime(target.startSec + 0.08);
      }
    }
  }, [activeSceneId, scenes, seekToTime]);

  // Search Internet Images Handler (Supports /api/image-search + Direct Wikimedia CORS Fallback for Static Sites)
  const handleSearchInternetImages = useCallback(async (queryStr: string) => {
    setIsSearchingInternet(true);
    try {
      const res = await fetch(`/api/image-search?q=${encodeURIComponent(queryStr)}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.images) && data.images.length > 0) {
          setInternetImages(data.images);
          return;
        }
      }
      // Fallback for Static Hosting (Wikimedia Commons CORS API + Domain Curated Pool)
      const qDomain = classifyTopicDomainClient(queryStr);
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(queryStr)}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url&iiurlwidth=1280&format=json&origin=*`;
      const fbImages: Array<{ id: string; title: string; url: string; source: string; proxyUrl: string }> = [];
      try {
        const wRes = await fetch(wikiUrl);
        if (wRes.ok) {
          const wData = (await wRes.json()) as {
            query?: { pages?: Record<string, { title?: string; imageinfo?: Array<{ thumburl?: string; url?: string }> }> };
          };
          const pages = Object.values(wData?.query?.pages || {});
          pages.forEach((p, idx) => {
            const thumb = p?.imageinfo?.[0]?.thumburl || p?.imageinfo?.[0]?.url;
            if (thumb && /\.(jpe?g|png|webp)$/i.test(thumb)) {
              fbImages.push({
                id: `wiki-${idx}`,
                title: String(p.title || queryStr).replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, ''),
                url: thumb,
                source: 'Wikimedia Commons Live',
                proxyUrl: thumb,
              });
            }
          });
        }
      } catch {
        /* ignore Wikimedia search error */
      }
      const pool = CLIENT_DOMAIN_PHOTO_POOLS[qDomain] || CLIENT_DOMAIN_PHOTO_POOLS.news;
      pool.forEach((u, idx) => {
        fbImages.push({
          id: `curated-${qDomain}-${idx}`,
          title: `${queryStr} — Tư liệu HD #${idx + 1}`,
          url: u,
          source: `Kho Tư Liệu Báo Chí (${qDomain.toUpperCase()})`,
          proxyUrl: u,
        });
      });
      setInternetImages(fbImages.slice(0, 12));
    } catch (err) {
      console.warn('Internet image search fallback:', err);
    } finally {
      setIsSearchingInternet(false);
    }
  }, []);

  useEffect(() => {
    if (showInternetImageModal && internetImages.length === 0) {
      const rafId = requestAnimationFrame(() => {
        void handleSearchInternetImages(internetSearchQuery);
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [showInternetImageModal, internetImages.length, internetSearchQuery, handleSearchInternetImages]);

  const handleApplyInternetImageToScene = (proxyUrl: string) => {
    if (!currentScene || !onUpdateProject) return;
    const updatedStoryboard = project.storyboard.map((s) =>
      s.id === currentScene.id ? { ...s, customMediaUrl: proxyUrl, imageUrl: proxyUrl } : s
    );
    onUpdateProject({ ...project, storyboard: updatedStoryboard });

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = proxyUrl;
    img.onload = () => {
      loadedImagesRef.current[currentScene.id] = img;
      drawCinemaCanvasRef.current(performance.now() / 1000, currentTimeRef.current);
    };
    synthRef.current?.playSfx('chime');
    setShowInternetImageModal(false);
  };

  // Reference to user custom recorded audio element if currently playing
  const currentAudioElementRef = useRef<HTMLAudioElement | null>(null);

  // Stop all active playback audio synchronously (used by Pause & Mute)
  const stopAllActiveAudio = useCallback(() => {
    synthRef.current?.stopSceneVoiceover();
    synthRef.current?.stopCinematicSoundtrack();
    synthRef.current?.stopBgmTrack(0.12);
    if (currentAudioElementRef.current) {
      try {
        currentAudioElementRef.current.pause();
      } catch {
        /* ignore pause error */
      }
      currentAudioElementRef.current = null;
    }
    if (masterAudioElementRef.current) {
      try {
        masterAudioElementRef.current.pause();
      } catch {
        /* ignore pause error */
      }
    }
    currentSpokenSceneRef.current = null;
  }, []);

  // Immediate Mute / Unmute synchronization across WebAudio, Scene Audio & Master Audio
  useEffect(() => {
    synthRef.current?.setMuted(isMuted);
    if (currentAudioElementRef.current) {
      currentAudioElementRef.current.muted = isMuted;
      if (isMuted) {
        currentAudioElementRef.current.pause();
        currentAudioElementRef.current = null;
      }
    }
    if (masterAudioElementRef.current) {
      masterAudioElementRef.current.muted = isMuted;
      if (isMuted) {
        masterAudioElementRef.current.pause();
      } else if (isPlayingRef.current) {
        try {
          masterAudioElementRef.current.currentTime = currentTimeRef.current;
          synthRef.current?.resume();
          masterAudioElementRef.current.play().catch(() => { });
        } catch {
          /* ignore master audio resume error */
        }
      }
    }
  }, [isMuted]);

  // Manage Continuous Whole-Video Master Audio Element (Mic or Master AI WAV)
  useEffect(() => {
    if (masterAudioElementRef.current) {
      try {
        masterAudioElementRef.current.pause();
      } catch {
        /* ignore pause error */
      }
      masterAudioElementRef.current = null;
    }
    if (!masterAudioUrl) return;

    const audio = new Audio(masterAudioUrl);
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.muted = isMutedRef.current;
    audio.playbackRate = playbackSpeedRef.current;
    synthRef.current?.attachMediaElementToVoice(audio);
    masterAudioElementRef.current = audio;

    if (isPlayingRef.current && !isMutedRef.current) {
      synthRef.current?.stopSceneVoiceover();
      synthRef.current?.resume();
      try {
        audio.currentTime = currentTimeRef.current;
      } catch {
        /* ignore seek error */
      }
      audio.play().catch(() => { });
    }

    return () => {
      try {
        audio.pause();
      } catch {
        /* ignore pause error */
      }
      if (masterAudioElementRef.current === audio) {
        masterAudioElementRef.current = null;
      }
    };
  }, [masterAudioUrl]);

  // Sync Master Audio play/pause/speed with Player state
  useEffect(() => {
    if (!isPlaying) {
      stopAllActiveAudio();
      return;
    }
    if (masterAudioUrl && masterAudioElementRef.current) {
      const audio = masterAudioElementRef.current;
      audio.muted = isMuted;
      audio.playbackRate = playbackSpeed;
      if (!isMuted) {
        synthRef.current?.stopSceneVoiceover();
        synthRef.current?.resume();
        if (Math.abs((audio.currentTime || 0) - currentTimeRef.current) > 0.4) {
          try {
            audio.currentTime = currentTimeRef.current;
          } catch {
            /* ignore seek error */
          }
        }
        audio.play().catch(() => { });
      }
    }
  }, [isPlaying, isMuted, playbackSpeed, masterAudioUrl, stopAllActiveAudio]);

  // Đồng bộ âm lượng & chế độ Auto-Ducking nhạc nền theo thời gian thực
  useEffect(() => {
    synthRef.current?.setBgmVolume(normalizeBgmVolumeRatio(project.musicTrack?.volume));
    synthRef.current?.setBgmDucking(project.musicTrack?.duckingEnabled !== false);
  }, [project.musicTrack?.volume, project.musicTrack?.duckingEnabled]);

  const bgmVolumeRef = useRef(project.musicTrack?.volume);
  const bgmDuckingRef = useRef(project.musicTrack?.duckingEnabled);
  useEffect(() => {
    bgmVolumeRef.current = project.musicTrack?.volume;
    bgmDuckingRef.current = project.musicTrack?.duckingEnabled;
  }, [project.musicTrack?.volume, project.musicTrack?.duckingEnabled]);

  // Phát / Tạm dừng Nhạc Nền Tải Lên (MP3/WAV/OGG/M4A) đồng bộ với trình phát
  useEffect(() => {
    if (isExportingVideo) return;
    if (!isPlaying || isMuted || !project.musicTrack?.customBgmUrl) {
      synthRef.current?.stopBgmTrack(0.16);
      return;
    }
    synthRef.current?.startBgmTrack({
      url: project.musicTrack.customBgmUrl,
      volume: bgmVolumeRef.current,
      loop: project.musicTrack.loop !== false,
      duckingEnabled: bgmDuckingRef.current !== false,
      fadeInSec: project.musicTrack.fadeInSec ?? 0.35,
      offsetSec: currentTimeRef.current,
      playbackRate: playbackSpeed,
    });
  }, [
    isPlaying,
    isMuted,
    isExportingVideo,
    playbackSpeed,
    project.musicTrack?.customBgmUrl,
    project.musicTrack?.loop,
    project.musicTrack?.fadeInSec,
  ]);

  // Speak Voiceover or Play User Custom Recording (với tham số thống nhất & preload cảnh kế tiếp)
  const speakSceneVoiceover = useCallback(
    (scene: StoryboardScene | undefined, nextScene?: StoryboardScene) => {
      if (!scene || !isPlaying || isMuted || masterAudioUrl || isExportingVideoRef.current) {
        synthRef.current?.stopSceneVoiceover();
        if (currentAudioElementRef.current) {
          currentAudioElementRef.current.pause();
          currentAudioElementRef.current = null;
        }
        return;
      }

      // If user directly recorded their voice for this scene
      if (scene.customAudioUrl) {
        synthRef.current?.stopSceneVoiceover();
        if (currentAudioElementRef.current) {
          currentAudioElementRef.current.pause();
        }
        const audio = synthRef.current?.playCustomAudioBlob(
          scene.customAudioUrl,
          () => {
            currentAudioElementRef.current = null;
          },
          scene.voiceSpeed || 1.0
        );
        currentAudioElementRef.current = audio || null;
        return;
      }

      // Otherwise play Neural TTS through Web Audio API Formant Chain (không bị double-tempo/double-pitch)
      if (!isTtsEnabled || !scene.voiceover?.trim()) return;

      const defaultVoice = resolveVoiceProfileById(
        scene.voiceId,
        scene.voiceLanguage === 'en' ? 'en' : 'vi'
      );
      const { profile: voiceProfile, rate: rateToUse, pitch: pitchToUse } = resolveSceneVoiceParams(
        scene,
        defaultVoice
      );

      synthRef.current?.speakSceneWithNeuralVoice(
        scene.voiceover,
        voiceProfile,
        rateToUse,
        pitchToUse
      );

      // Lookahead nạp trước câu thoại cảnh tiếp theo để chuyển cảnh không bị khựng / mất chữ đầu
      if (nextScene && !nextScene.customAudioUrl && nextScene.voiceover?.trim()) {
        synthRef.current?.preloadSingleSceneVoiceover(nextScene);
      }
    },
    [isPlaying, isMuted, isTtsEnabled, masterAudioUrl]
  );

  // Trigger TTS & SFX when current scene changes
  useEffect(() => {
    if (!isPlaying) {
      stopAllActiveAudio();
      return;
    }

    if (currentScene && currentSpokenSceneRef.current !== currentScene.id) {
      currentSpokenSceneRef.current = currentScene.id;
      voiceHoldStartMsRef.current = null;
      voiceFetchWaitStartMsRef.current = null;
      if (!isMuted && !project.pantomimeMode) {
        const sfxLow = String(currentScene.sfx || '').toLowerCase();
        const mappedSfx: 'whoosh' | 'sub-drop' | 'camera-shutter' | 'chime' | 'glitch' =
          /glitch|cyber|static|neon|error/.test(sfxLow)
            ? 'glitch'
            : /drop|boom|bass|impact|thud|punch|pulse/.test(sfxLow)
              ? 'sub-drop'
              : /shutter|camera|flash|snap|click/.test(sfxLow)
                ? 'camera-shutter'
                : /chime|ding|bell|spark|magic|piano/.test(sfxLow)
                  ? 'chime'
                  : /whoosh|swoosh|wind|swipe|slide/.test(sfxLow)
                    ? 'whoosh'
                    : (activeEditSkill.sfxOnCut as 'chime' | 'whoosh' | 'sub-drop' | 'camera-shutter' | 'glitch' | undefined) || 'whoosh';
        synthRef.current?.playSfx(mappedSfx);
        if (!masterAudioUrl && !isExportingVideoRef.current) {
          speakSceneVoiceover(currentScene, scenes[currentSceneIndex + 1]);
        }
      }
      onSelectScene?.(currentScene.id);
    }
  }, [
    currentSceneIndex,
    currentScene,
    scenes,
    isPlaying,
    isMuted,
    masterAudioUrl,
    activeEditSkill.sfxOnCut,
    speakSceneVoiceover,
    onSelectScene,
    stopAllActiveAudio,
    project.pantomimeMode,
  ]);

  // Persistent 60fps Playback & Canvas Loop (Never torn down on React state re-renders!)
  useEffect(() => {
    let animId: number;
    lastFrameTimeRef.current = performance.now();

    const renderFrame = (now: number) => {
      const rawDt = Math.max(0, (now - lastFrameTimeRef.current) / 1000);
      // Không dùng clamp 0.12s quá nhỏ vì khi render 1080p WebGL/MediaRecorder tải nặng (rawDt > 0.15s)
      // clamp 0.12s sẽ làm chậm đồng hồ hình ảnh so với Audio & MediaRecorder wall-clock timer!
      const dt = Math.min(1.25, rawDt) * playbackSpeedRef.current;
      lastFrameTimeRef.current = now;

      if (isPlayingRef.current) {
        const dur = totalDurationRef.current || 48;
        const liveList = scenesRef.current || [];
        const tNowCur = currentTimeRef.current;
        const curScIdx = liveList.findIndex((s) => tNowCur >= s.startSec && tNowCur < s.endSec);
        const curSc = curScIdx !== -1 ? liveList[curScIdx] : undefined;

        const shouldGuardVoice = Boolean(
          curSc &&
            !isExportingVideoRef.current &&
            !masterAudioUrlRef.current &&
            isTtsEnabledRef.current &&
            !isMutedRef.current &&
            !curSc.customAudioUrl &&
            curSc.voiceover?.trim()
        );

        let holdAtSceneStart = false;
        if (shouldGuardVoice && curSc) {
          const scElapsed = Math.max(0, tNowCur - curSc.startSec);
          if (synthRef.current?.isVoiceFetching() && scElapsed < 0.25) {
            if (!voiceFetchWaitStartMsRef.current) voiceFetchWaitStartMsRef.current = now;
            if (now - voiceFetchWaitStartMsRef.current < 3500) {
              holdAtSceneStart = true;
            }
          } else {
            voiceFetchWaitStartMsRef.current = null;
          }
        }

        let next = holdAtSceneStart ? curSc!.startSec : tNowCur + dt;

        // Giữ phân cảnh tại mép cuối cho đến khi Neural TTS đọc xong trọn câu (tránh cắt chữ giữa chừng)
        if (
          shouldGuardVoice &&
          curSc &&
          !holdAtSceneStart &&
          next >= curSc.endSec - 0.04 &&
          synthRef.current?.isVoiceSpeaking()
        ) {
          if (!voiceHoldStartMsRef.current) voiceHoldStartMsRef.current = now;
          if (now - voiceHoldStartMsRef.current < 8000) {
            next = Math.max(tNowCur, curSc.endSec - 0.03);
          }
        } else if (!synthRef.current?.isVoiceSpeaking()) {
          voiceHoldStartMsRef.current = null;
        }

        if (next >= dur) {
          next = 0;
          currentSpokenSceneRef.current = null;
          firedFoleyKeysRef.current.clear();
          voiceHoldStartMsRef.current = null;
          voiceFetchWaitStartMsRef.current = null;
          if (masterAudioElementRef.current) {
            try {
              masterAudioElementRef.current.currentTime = 0;
            } catch {
              /* ignore reset error */
            }
          }
        } else if (curSc && !isMutedRef.current && !isExportingVideoRef.current) {
          const scElapsedLive = Math.max(0, next - curSc.startSec);
          const foleyList =
            curSc.foleyCues && curSc.foleyCues.length > 0
              ? curSc.foleyCues
              : pantomimeModeRef.current
                ? inferFoleyCuesFromScene(curSc.visualPrompt, curSc.sfx)
                : [];
          for (const cue of foleyList) {
            const cueKey = `${curSc.id}:${cue.id}`;
            if (scElapsedLive >= (cue.offsetSec || 0) && !firedFoleyKeysRef.current.has(cueKey)) {
              firedFoleyKeysRef.current.add(cueKey);
              void previewFoleyCue(cue);
            }
          }
        }
        currentTimeRef.current = next;
        // Update 60fps progress bar, playhead & clock via DOM refs without triggering React root re-renders
        syncScrubberDomRef.current(next, dur);
        const nextSceneIdx = liveList.findIndex((s) => next >= s.startSec && next < s.endSec);
        const resolvedNextIdx = nextSceneIdx !== -1 ? nextSceneIdx : next >= dur ? Math.max(0, liveList.length - 1) : 0;
        if (resolvedNextIdx !== lastSyncedSceneIdxRef.current || next === 0) {
          lastSyncedSceneIdxRef.current = resolvedNextIdx;
          setCurrentTime(next);
        }
      }

      // Sync active scene HTMLVideoElement playback & seek during RAF / Export
      const liveScenes = scenesRef.current || [];
      const tCur = currentTimeRef.current;
      const scIdx = liveScenes.findIndex((s) => tCur >= s.startSec && tCur < s.endSec);
      const activeSc =
        liveScenes[scIdx !== -1 ? scIdx : tCur >= (totalDurationRef.current || 0) ? Math.max(0, liveScenes.length - 1) : 0];
      Object.entries(loadedVideosRef.current).forEach(([idStr, vid]) => {
        if (!vid) return;
        const isCurrent = Boolean(activeSc && Number(idStr) === activeSc.id);
        if (!isCurrent) {
          if (!vid.paused) {
            try {
              vid.pause();
            } catch {
              /* ignore pause error */
            }
          }
          return;
        }
        if (vid.readyState >= 2) {
          const clipSpeed = Math.max(0.5, Math.min(2.0, activeSc.playbackRate || 1));
          const targetRate = Math.max(0.5, Math.min(4, (playbackSpeedRef.current || 1) * clipSpeed));
          if (Math.abs((vid.playbackRate || 1) - targetRate) > 0.05) {
            try {
              vid.playbackRate = targetRate;
            } catch {
              /* ignore playbackRate error */
            }
          }
          if (isPlayingRef.current) {
            const vDur = vid.duration && isFinite(vid.duration) && vid.duration > 0.5 ? vid.duration : 12;
            const targetVTime = resolveTrimmedVideoTime(
              Math.max(0, tCur - activeSc.startSec),
              vDur,
              activeSc.trimStartSec,
              activeSc.trimEndSec,
              activeSc.playbackRate
            );
            if (Math.abs(vid.currentTime - targetVTime) > 0.55) {
              try {
                vid.currentTime = targetVTime;
              } catch {
                /* ignore video seek error */
              }
            }
            if (vid.paused) {
              vid.play().catch(() => {});
            }
          } else if (!vid.paused) {
            try {
              vid.pause();
            } catch {
              /* ignore pause error */
            }
          }
        }
      });

      drawCinemaCanvasRef.current(now / 1000, currentTimeRef.current);
      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animId);
  }, []);

  const exportMp4ForPublishRef = useRef<
    ((onProgress?: (pct: number, msg: string) => void) => Promise<Blob | null>) | null
  >(null);
  const exportMp4DownloadRef = useRef<(() => Promise<Blob | null>) | null>(null);

  // Expose deterministic control hook for automated verification & timeline scrubbing
  useEffect(() => {
    (window as unknown as { __SYNAPES_PLAYER?: Record<string, unknown> }).__SYNAPES_PLAYER = {
      seekTo: (sec: number) => seekToTime(sec),
      setPlaying: (play: boolean) => {
        if (!play) stopAllActiveAudio();
        isPlayingRef.current = play;
        setIsPlaying(play);
      },
      setMuted: (muted: boolean) => {
        synthRef.current?.setMuted(muted);
        isMutedRef.current = muted;
        setIsMuted(muted);
      },
      exportMp4ForPublish: (onProgress?: (pct: number, msg: string) => void) =>
        exportMp4ForPublishRef.current ? exportMp4ForPublishRef.current(onProgress) : Promise.resolve(null),
      exportMp4Download: () =>
        exportMp4DownloadRef.current ? exportMp4DownloadRef.current() : Promise.resolve(null),
      getState: () => {
        const scIdx = getCurrentSceneIndex(currentTimeRef.current);
        const curSc = scenesRef.current?.[scIdx];
        const curVid = curSc ? loadedVideosRef.current[curSc.id] : undefined;
        return {
          currentTime: currentTimeRef.current,
          totalDuration: totalDurationRef.current,
          currentSceneIndex: scIdx,
          loadedImagesCount: Object.keys(loadedImagesRef.current).length,
          loadedSecondaryImagesCount: Object.keys(loadedSecondaryImagesRef.current).length,
          loadedVideosCount: Object.keys(loadedVideosRef.current).length,
          hasActiveVideoFrame: Boolean(curVid && curVid.readyState >= 2 && curVid.videoWidth > 0),
          activeVideoTime: curVid ? Number((curVid.currentTime || 0).toFixed(2)) : 0,
          isPlaying: isPlayingRef.current,
          isMuted: isMutedRef.current,
          hasMasterAudio: Boolean(masterAudioUrl),
          masterAudioPaused: masterAudioElementRef.current ? masterAudioElementRef.current.paused : true,
          audioState: synthRef.current?.getDebugAudioState(),
        };
      },
    };
  }, [seekToTime, getCurrentSceneIndex, stopAllActiveAudio, masterAudioUrl]);

  const hotkeyHandlersRef = useRef({
    handleToggleFullscreen: () => {},
    handleSnapshot4K: () => {},
    handleSplitScene: () => {},
    handleDuplicateScene: () => {},
    jumpScene: (_dir: -1 | 1) => {},
  });

  // Hotkey listener (Space, S, Shift+S, Left/Right, J/K/L, M, F, ?)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in input or textarea
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        hotkeyHandlersRef.current.handleToggleFullscreen();
      } else if (e.code === 'KeyS' && e.shiftKey) {
        e.preventDefault();
        hotkeyHandlersRef.current.handleSnapshot4K();
      } else if (e.code === 'KeyS' && !e.shiftKey && !e.ctrlKey) {
        e.preventDefault();
        hotkeyHandlersRef.current.handleSplitScene();
      } else if (e.code === 'KeyD' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        hotkeyHandlersRef.current.handleDuplicateScene();
      } else if (e.code === 'KeyJ') {
        e.preventDefault();
        seekToTime(Math.max(0, currentTimeRef.current - 3));
      } else if (e.code === 'KeyK') {
        e.preventDefault();
        setIsPlaying(false);
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        seekToTime(Math.min(totalDuration, currentTimeRef.current + 3));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) {
          hotkeyHandlersRef.current.jumpScene(-1);
        } else {
          seekToTime(Math.max(0, currentTimeRef.current - 1));
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) {
          hotkeyHandlersRef.current.jumpScene(1);
        } else {
          seekToTime(Math.min(totalDuration, currentTimeRef.current + 1));
        }
      } else if (e.code === 'KeyR' && !e.ctrlKey) {
        e.preventDefault();
        setShowExportModal(true);
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        onOpenVoiceStudio?.();
      } else if (e.key === '?' || e.code === 'KeyH') {
        e.preventDefault();
        onOpenShortcutsModal?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [totalDuration, seekToTime, onOpenVoiceStudio, onOpenShortcutsModal]);

  const jumpScene = (direction: -1 | 1) => {
    const nextIdx = currentSceneIndex + direction;
    if (nextIdx >= 0 && nextIdx < scenes.length) {
      const target = scenes[nextIdx];
      seekToTime(target.startSec + 0.08);
      onSelectScene?.(target.id);
    }
  };

  // NLE Scene Editing Actions: Split, Duplicate, Delete, Move, Upload Custom Media
  const handleSplitScene = () => {
    if (!currentScene || !onUpdateProject) return;
    const splitPoint = Math.round(currentTimeRef.current * 10) / 10;
    if (splitPoint <= currentScene.startSec + 1.5 || splitPoint >= currentScene.endSec - 1.5) {
      alert('Vui lòng chọn vị trí phân cắt cách điểm đầu hoặc cuối phân cảnh ít nhất 2 giây.');
      return;
    }

    const sceneA: StoryboardScene = {
      ...currentScene,
      endSec: splitPoint,
      timeRange: `${formatTime(currentScene.startSec)} - ${formatTime(splitPoint)} (${Math.round(splitPoint - currentScene.startSec)}s)`,
    };

    const newId = Math.max(...scenes.map((s) => s.id)) + 1;
    const sceneB: StoryboardScene = {
      ...currentScene,
      id: newId,
      sceneNumber: currentScene.sceneNumber + 1,
      startSec: splitPoint,
      endSec: currentScene.endSec,
      timeRange: `${formatTime(splitPoint)} - ${formatTime(currentScene.endSec)} (${Math.round(currentScene.endSec - splitPoint)}s)`,
      headline: `BƯỚC TIẾP: ${currentScene.headline || 'PHÂN ĐOẠN MỚI'}`,
    };

    // Re-index scenes
    const newStoryboard: StoryboardScene[] = [];
    scenes.forEach((s) => {
      if (s.id === currentScene.id) {
        newStoryboard.push(sceneA, sceneB);
      } else {
        newStoryboard.push(s);
      }
    });

    const reindexed = newStoryboard.map((s, idx) => ({ ...s, sceneNumber: idx + 1 }));
    onUpdateProject({ ...project, storyboard: reindexed });
    synthRef.current?.playSfx('camera-shutter');
  };

  const handleDuplicateScene = () => {
    if (!currentScene || !onUpdateProject) return;
    const dur = currentScene.endSec - currentScene.startSec;
    const newId = Math.max(...scenes.map((s) => s.id)) + 1;

    const dupScene: StoryboardScene = {
      ...currentScene,
      id: newId,
      sceneNumber: currentScene.sceneNumber + 1,
      startSec: currentScene.endSec,
      endSec: currentScene.endSec + dur,
      timeRange: `${formatTime(currentScene.endSec)} - ${formatTime(currentScene.endSec + dur)} (${dur}s)`,
      headline: `${currentScene.headline || 'CẢNH'} (BẢN SAO)`,
    };

    // Adjust subsequent scenes timing
    const newStoryboard: StoryboardScene[] = [];
    scenes.forEach((s) => {
      if (s.id === currentScene.id) {
        newStoryboard.push(s, dupScene);
      } else if (s.startSec >= currentScene.endSec) {
        newStoryboard.push({
          ...s,
          startSec: s.startSec + dur,
          endSec: s.endSec + dur,
          timeRange: `${formatTime(s.startSec + dur)} - ${formatTime(s.endSec + dur)}`,
        });
      } else {
        newStoryboard.push(s);
      }
    });

    const reindexed = newStoryboard.map((s, idx) => ({ ...s, sceneNumber: idx + 1 }));
    onUpdateProject({
      ...project,
      duration: project.duration + dur,
      storyboard: reindexed,
    });
    synthRef.current?.playSfx('chime');
  };

  // Snapshot Current Frame 4K Download
  const handleSnapshot4K = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    synthRef.current?.playSfx('camera-shutter');

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Snapshot_Scene_${currentSceneIndex + 1}_${project.title.slice(0, 18).replace(/\s+/g, '_')}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 'image/png');
  };

  // Helper: Draw cover-fit HTMLImageElement or HTMLVideoElement inside optional destination rectangle
  const drawCoverMedia = (
    ctx: CanvasRenderingContext2D,
    media: HTMLImageElement | HTMLVideoElement,
    W: number,
    H: number,
    destX = 0,
    destY = 0,
    destW = W,
    destH = H
  ) => {
    const srcW =
      media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
    const srcH =
      media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
    if (!srcW || !srcH || destW <= 0 || destH <= 0) return;

    const mediaRatio = srcW / srcH;
    const boxRatio = destW / destH;
    let drawW: number;
    let drawH: number;
    let offsetX = destX;
    let offsetY = destY;

    if (mediaRatio > boxRatio) {
      drawH = destH;
      drawW = destH * mediaRatio;
      offsetX = destX - (drawW - destW) / 2;
    } else {
      drawW = destW;
      drawH = destW / mediaRatio;
      offsetY = destY - (drawH - destH) / 2;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(destX, destY, destW, destH);
    ctx.clip();
    ctx.drawImage(media, offsetX, offsetY, drawW, drawH);
    ctx.restore();
  };

  // Helper 1 (Inside Camera Transform): Draw live moving <video> B-roll or HD <img> backdrop with cross-dissolve
  const drawPrimaryMediaBackdrop = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    progress: number,
    sceneElapsed: number,
    vid: HTMLVideoElement | undefined,
    img: HTMLImageElement | undefined,
    prevImg: HTMLImageElement | undefined,
    secImg: HTMLImageElement | undefined,
    inGlTransition: boolean = false,
    viewport?: { x: number; y: number; w: number; h: number; isPillarbox43?: boolean }
  ) => {
    const hasVideo = Boolean(vid && vid.readyState >= 2 && vid.videoWidth > 0);
    const hasPrimaryImg = Boolean(img && img.complete && img.naturalWidth > 0);
    const hasSecImg = Boolean(secImg && secImg.complete && secImg.naturalWidth > 0);
    const isCustomUploadedVideo = Boolean(
      vid &&
        (vid.src.startsWith('blob:') ||
          vid.src.startsWith('data:') ||
          vid.dataset.explicitClip === '1')
    );
    const candidateMedia: HTMLVideoElement | HTMLImageElement | undefined =
      hasVideo && (visualRenderMode !== 'clean-photo' || isCustomUploadedVideo || !hasPrimaryImg)
        ? vid
        : hasPrimaryImg
          ? img
          : hasVideo
            ? vid
            : hasSecImg
              ? secImg
              : undefined;

    if (candidateMedia) {
      lastValidBackdropRef.current = candidateMedia;
    }

    // Frame-Hold Buffer (LosslessCut/Editly): giữ khung hợp lệ cuối cùng thay vì chớp nền đen hoặc giật về frame 0
    const primaryMedia = candidateMedia || lastValidBackdropRef.current || undefined;
    if (!primaryMedia) return false;

    const padX = viewport?.isPillarbox43 ? viewport.w * 0.02 : 0;
    const padY = viewport?.isPillarbox43 ? viewport.h * 0.02 : 0;
    const dx = viewport?.isPillarbox43 ? viewport.x - padX : 0;
    const dy = viewport?.isPillarbox43 ? viewport.y - padY : 0;
    const dw = viewport?.isPillarbox43 ? viewport.w + padX * 2 : W;
    const dh = viewport?.isPillarbox43 ? viewport.h + padY * 2 : H;

    // Khi đang ở trong khung GPU GL-Transition, vẽ ảnh/video rõ nét 100% để tránh hiệu ứng chồng mờ kép (double cross-fade)
    if (
      !inGlTransition &&
      sceneElapsed < 0.55 &&
      prevImg &&
      prevImg.complete &&
      prevImg.naturalWidth > 0 &&
      prevImg !== primaryMedia
    ) {
      const blend = Math.min(1, sceneElapsed / 0.55);
      ctx.globalAlpha = 1.0;
      drawCoverMedia(ctx, prevImg, W, H, dx, dy, dw, dh);
      ctx.globalAlpha = blend;
      drawCoverMedia(ctx, primaryMedia, W, H, dx, dy, dw, dh);
      ctx.globalAlpha = 1.0;
    } else if (progress >= 0.78 && !hasVideo && hasSecImg && hasPrimaryImg) {
      // Beat 3 photographic alternate focus shot when video isn't playing
      const beat3T = Math.min(1, (progress - 0.78) / 0.14);
      ctx.globalAlpha = 1.0;
      drawCoverMedia(ctx, primaryMedia, W, H, dx, dy, dw, dh);
      ctx.globalAlpha = beat3T * 0.65;
      drawCoverMedia(ctx, secImg!, W, H, dx, dy, dw, dh);
      ctx.globalAlpha = 1.0;
    } else {
      ctx.globalAlpha = 1.0;
      drawCoverMedia(ctx, primaryMedia, W, H, dx, dy, dw, dh);
    }

    return true;
  };

  // Helper 2 (1:1 Screen Coordinates): Beat 2 Split/PiP Evidence + Animated Telemetry Data Chart + Source Citation
  const drawMultiShotOverlayCards = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    scene: StoryboardScene,
    progress: number,
    clockSec: number,
    vid: HTMLVideoElement | undefined,
    img: HTMLImageElement | undefined,
    secImg: HTMLImageElement | undefined
  ) => {
    const hasVideo = Boolean(vid && vid.readyState >= 2 && vid.videoWidth > 0);
    const hasPrimaryImg = Boolean(img && img.complete && img.naturalWidth > 0);
    const hasSecImg = Boolean(secImg && secImg.complete && secImg.naturalWidth > 0);
    const primaryMedia: HTMLVideoElement | HTMLImageElement | undefined = hasVideo
      ? vid
      : hasPrimaryImg
        ? img
        : undefined;
    if (!primaryMedia && !hasSecImg) return;

    const beat2Start = 0.42;
    const beat3Start = 0.78;
    const isBeat1 = progress < beat2Start;
    const isBeat2 = progress >= beat2Start && progress < beat3Start;
    const isBeat3 = progress >= beat3Start;
    const citation = scene.sourceCitation || 'Google News & Wikimedia Commons';

    // Beat 2: Right-side Frosted Glass Split/PiP Frame + Animated Data Bars
    if (isBeat2) {
      const enterT = Math.min(1, (progress - beat2Start) / 0.1);
      const exitT = progress > beat3Start - 0.06 ? Math.max(0, (beat3Start - progress) / 0.06) : 1;
      const panelAlpha = Math.min(enterT, exitT);
      const isPortrait = W < H;

      ctx.save();
      ctx.globalAlpha = 0.95 * panelAlpha;

      const cardW = isPortrait ? W * 0.86 : W * 0.35;
      const cardH = isPortrait ? H * 0.34 : H * 0.62;
      const slideOffsetX = isPortrait ? 0 : (1 - enterT) * 44;
      const cardX = isPortrait ? (W - cardW) / 2 : W - cardW - W * 0.032 + slideOffsetX;
      const cardY = isPortrait ? H * 0.13 : H * 0.16;

      ctx.fillStyle = 'rgba(9, 11, 18, 0.88)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.stroke();

      const insetPad = 12;
      const insetW = cardW - insetPad * 2;
      const insetH = cardH * 0.47;
      const evidenceMedia = hasSecImg ? secImg! : hasPrimaryImg ? img! : primaryMedia!;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cardX + insetPad, cardY + insetPad, insetW, insetH, 10);
      ctx.clip();
      const slowPanScale = 1.05 + ((progress - beat2Start) / 0.36) * 0.08;
      const pCx = cardX + insetPad + insetW / 2;
      const pCy = cardY + insetPad + insetH / 2;
      ctx.translate(pCx, pCy);
      ctx.scale(slowPanScale, slowPanScale);
      ctx.translate(-pCx, -pCy);
      drawCoverMedia(ctx, evidenceMedia, W, H, cardX + insetPad, cardY + insetPad, insetW, insetH);
      ctx.restore();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      ctx.roundRect(cardX + insetPad + 8, cardY + insetPad + 8, Math.min(insetW - 16, 224), 22, 6);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 10px "Inter", system-ui, sans-serif';
      ctx.fillText(`ĐỐI CHỨNG • ${citation.slice(0, 22).toUpperCase()}`, cardX + insetPad + 16, cardY + insetPad + 23);

      const wordCnt = String(scene.voiceover || '').trim().split(/\s+/).filter(Boolean).length;
      const scDur = Math.max(2, Math.round((scene.endSec || 8) - (scene.startSec || 0)));
      const metrics =
        scene.sceneMetrics && scene.sceneMetrics.length > 0
          ? scene.sceneMetrics
          : [
              { label: 'NHỊP ĐỌC THOẠI', value: `${wordCnt} từ`, delta: `${scDur}s` },
              { label: 'NGUỒN TƯ LIỆU', value: citation.slice(0, 14), delta: hasVideo ? 'VIDEO B-ROLL' : 'HD PHOTO' },
              { label: 'CHẤT LƯỢNG XUẤT', value: `${W}×${H}`, delta: 'FULL HD' },
            ];

      const chartStartY = cardY + insetPad + insetH + 18;
      const barAnim = Math.min(1, (progress - beat2Start) / 0.16);

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px monospace';
      ctx.fillText('DỮ LIỆU PHÂN TÍCH THỜI GIAN THỰC', cardX + insetPad, chartStartY);

      metrics.slice(0, 3).forEach((m, mIdx) => {
        const rowY = chartStartY + 14 + mIdx * (isPortrait ? 30 : 40);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 11px "Inter", system-ui, sans-serif';
        ctx.fillText(String(m.label || '').slice(0, 20), cardX + insetPad, rowY + 10);

        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 11px monospace';
        const valStr = String(m.value || '');
        const deltaStr = m.delta ? ` (${m.delta})` : '';
        ctx.fillText(`${valStr}${deltaStr}`.slice(0, 21), cardX + insetPad + insetW * 0.5, rowY + 10);

        const trackY = rowY + 16;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.roundRect(cardX + insetPad, trackY, insetW, 7, 3.5);
        ctx.fill();

        const targetPct = 0.58 + ((mIdx * 17 + Math.round(clockSec * 2)) % 36) / 100;
        const barColors = ['#38bdf8', '#10b981', '#f59e0b'];
        ctx.fillStyle = barColors[mIdx % barColors.length];
        ctx.beginPath();
        ctx.roundRect(cardX + insetPad, trackY, Math.max(16, insetW * Math.min(0.95, targetPct) * barAnim), 7, 3.5);
        ctx.fill();
      });

      ctx.restore();
    }

    // Beat 3: Secondary Multi-Angle Inset + Optical Transition Shimmer
    if (isBeat3) {
      const beat3T = Math.min(1, (progress - beat3Start) / 0.1);
      ctx.save();
      ctx.globalAlpha = 0.92 * beat3T;
      if (hasSecImg && hasVideo) {
        const pipW = W * 0.22;
        const pipH = pipW * 0.58;
        const px = W - pipW - W * 0.032;
        const py = H * 0.16;
        ctx.fillStyle = 'rgba(9, 11, 18, 0.85)';
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(px - 4, py - 4, pipW + 8, pipH + 8, 12);
        ctx.fill();
        ctx.stroke();
        drawCoverMedia(ctx, secImg!, W, H, px, py, pipW, pipH);
      }
      if (progress > 0.93) {
        const flashAlpha = ((progress - 0.93) / 0.07) * 0.22;
        ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }

    // Top-Left Source Citation & Multi-Shot Beat Badge (crisp 1:1 coords)
    ctx.save();
    const beatTag = isBeat1
      ? hasVideo
        ? 'BEAT 1/3 • LIVE B-ROLL'
        : 'BEAT 1/3 • TOÀN CẢNH'
      : isBeat2
        ? 'BEAT 2/3 • ĐỐI CHỨNG & DATA'
        : 'BEAT 3/3 • TRỌNG TÂM';
    const badgeTxt = `${beatTag}  |  NGUỒN: ${citation.slice(0, 26)}`;
    ctx.font = 'bold 10.5px monospace';
    const badgeW = Math.min(W * 0.62, ctx.measureText(badgeTxt).width + 28);
    ctx.fillStyle = 'rgba(9, 11, 18, 0.74)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(W * 0.026, H * 0.032, badgeW, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hasVideo ? '#22c55e' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(W * 0.026 + 12, H * 0.032 + 12, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(badgeTxt, W * 0.026 + 21, H * 0.032 + 15.5);
    ctx.restore();
  };

  // Dynamic Context Callout Card (Top-Right HUD — tự động thích ứng theo đúng Chủ đề & Thể loại dự án)
  const drawDynamicContextCalloutCard = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    scene: StoryboardScene,
    sceneIdx: number,
    totalScenes: number,
    progress: number,
    clockSec: number
  ) => {
    let badge: string;
    let specs: string[];
    let accent: string;

    if (isHardwareKeynoteProject) {
      const hwPresets = [
        {
          badge: 'AEROSPACE TITANIUM ARCHITECTURE',
          specs: ['CHASSIS: BRUSHED TITANIUM', 'DISPLAY: LTPO OLED 120HZ', 'HDR PEAK: 3,000+ NITS'],
          accent: '#38bdf8',
        },
        {
          badge: 'NEXT-GEN 2NM SILICON ENGINE',
          specs: ['PROCESS: 2NM GAA ARCHITECTURE', 'NEURAL NPU: ON-DEVICE AI', 'RAY TRACING: HARDWARE ACCEL'],
          accent: '#facc15',
        },
        {
          badge: 'PRO OPTICAL CAMERA SYSTEM',
          specs: ['MAIN SENSOR: 48MP RAW LOG', 'TELEPHOTO: PERISCOPE ZOOM', 'STABILIZATION: 3D SENSOR SHIFT'],
          accent: '#10b981',
        },
      ];
      const p = hwPresets[sceneIdx % hwPresets.length];
      badge = p.badge;
      specs = p.specs;
      accent = p.accent;
    } else {
      const domainLabels: Record<string, { label: string; color: string }> = {
        geopolitics: { label: 'HỒ SƠ ĐỊA CHÍNH TRỊ • 24H', color: '#ef4444' },
        news: { label: 'BẢN TIN THỜI SỰ TRỰC TIẾP', color: '#dc2626' },
        finance: { label: 'DỮ LIỆU VĨ MÔ & THỊ TRƯỜNG', color: '#0ea5e9' },
        science: { label: 'TƯ LIỆU KHOA HỌC & VŨ TRỤ', color: '#38bdf8' },
        history: { label: 'HỒ SƠ LỊCH SỬ & DI SẢN', color: '#f59e0b' },
        food: { label: 'VĂN HÓA ẨM THỰC ĐẶC SẮC', color: '#f97316' },
        travel: { label: 'HÀNH TRÌNH KHÁM PHÁ', color: '#10b981' },
        sports: { label: 'TIÊU ĐIỂM THỂ THAO', color: '#22c55e' },
        'ai-cyber': { label: 'CÔNG NGHỆ & BÁN DẪN AI', color: '#06b6d4' },
        'animation-3d': { label: 'HOẠT HÌNH 3D PIXAR • ĐẾM SỐ', color: '#22c55e' },
      };
      const meta = domainLabels[effectiveDomain] || domainLabels.news;
      badge = meta.label;
      accent = meta.color;

      const cleanSubj = extractCleanSubject(project.title).slice(0, 28).toUpperCase();
      const tagStr =
        (project.metadata?.tags || [])
          .slice(0, 2)
          .map((t) => `#${t.replace(/^#/, '')}`)
          .join(' ') || '#TinNong24h';

      specs = [
        `CHỦ ĐỀ: ${cleanSubj}`,
        `CẢNH: 0${sceneIdx + 1}/0${totalScenes} • ${(scene.cameraMotion || 'DOLLY-IN').toUpperCase()}`,
        `TAGS: ${tagStr.slice(0, 30)}`,
      ];
    }

    const cardW = Math.min(315, W * 0.28);
    const cardH = 106;
    const cardX = W - cardW - W * 0.035;
    const cardY = anamoLetterbox && aspectRatio === '16:9' ? H * 0.13 : H * 0.05;

    ctx.save();
    const slideAlpha = Math.min(1, progress * 6);
    ctx.globalAlpha = slideAlpha * 0.94;

    ctx.fillStyle = 'rgba(9, 9, 15, 0.82)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = accent;
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`◆ ${badge}`, cardX + 12, cardY + 20);

    ctx.fillStyle = '#f4f4f5';
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    specs.forEach((line, idx) => {
      ctx.fillText(line, cardX + 12, cardY + 40 + idx * 17);
    });

    const barW = cardW - 24;
    const barY = cardY + cardH - 14;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(cardX + 12, barY, barW, 4, 2);
    ctx.fill();

    const fillW = barW * Math.min(1, 0.25 + progress * 0.75);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(cardX + 12, barY, fillW, 4, 2);
    ctx.fill();

    const pulse = 0.5 + 0.5 * Math.sin(clockSec * 6);
    ctx.fillStyle = accent;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.arc(cardX + cardW - 14, cardY + 16, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  // Trường quay Đồ họa Thời sự & Phim tài liệu khi ảnh đang tải (Không bao giờ vẽ nhầm mô hình iPhone)
  const drawEditorialBroadcastStage = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clockSec: number,
    scene: StoryboardScene
  ) => {
    ctx.save();
    const isNewsLike =
      effectiveGenre === 'news-broadcast' ||
      effectiveDomain === 'geopolitics' ||
      effectiveDomain === 'news';
    const primaryHue = isNewsLike ? '220, 38, 38' : '14, 165, 233';

    const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, W * 0.05, W * 0.5, H * 0.5, W * 0.8);
    bg.addColorStop(0, isNewsLike ? '#1e1b2e' : '#0f172a');
    bg.addColorStop(0.65, '#090d16');
    bg.addColorStop(1, '#030712');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // World coordinate grid lines
    ctx.strokeStyle = `rgba(${primaryHue}, 0.14)`;
    ctx.lineWidth = 1;
    const step = Math.max(36, Math.round(W / 22));
    const drift = (clockSec * 14) % step;
    for (let x = -step + drift; x < W + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = step * 0.5; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

  // Ambient editorial glow backdrop (không vẽ radar quay giả tạo)
    const cx = W * 0.5;
    const cy = H * 0.46;
    const ambientGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.min(W, H) * 0.42);
    ambientGlow.addColorStop(0, `rgba(${primaryHue}, 0.14)`);
    ambientGlow.addColorStop(1, 'rgba(9, 9, 11, 0)');
    ctx.fillStyle = ambientGlow;
    ctx.fillRect(0, 0, W, H);

    // Center headline preview while HD photo streams in
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.max(15, Math.round(W * 0.022))}px Inter, system-ui, sans-serif`;
    const cleanHead = (scene.headline || extractCleanSubject(project.title)).slice(0, 56);
    ctx.fillText(cleanHead, cx, cy + 6);
    ctx.restore();
  };

  // GÓI ĐỒ HỌA BẢN TIN TRUYỀN HÌNH 24H (Live Bug + Lower-Third + Dải chữ chạy Tin nóng 60fps)
  const drawNewsBroadcastPackage = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    scene: StoryboardScene,
    sceneIdx: number,
    totalScenes: number,
    progress: number,
    clockSec: number
  ) => {
    ctx.save();
    const isFinance = effectiveGenre === 'finance-analysis' || effectiveDomain === 'finance';
    const primaryColor = isFinance ? '#0284c7' : '#dc2626';
    const padX = W * 0.04;
    const topY = anamoLetterbox && aspectRatio === '16:9' ? H * 0.13 : H * 0.045;

    // 1. Top-Left Live Broadcast Pill + Clock
    const livePulse = 0.45 + 0.55 * Math.abs(Math.sin(clockSec * 4.2));
    const badgeH = Math.max(24, Math.round(H * 0.04));
    const liveBoxW = Math.max(92, Math.round(W * 0.095));

    ctx.fillStyle = primaryColor;
    ctx.beginPath();
    ctx.roundRect(padX, topY, liveBoxW, badgeH, 5);
    ctx.fill();

    ctx.fillStyle = `rgba(255, 255, 255, ${livePulse})`;
    ctx.beginPath();
    ctx.arc(padX + 12, topY + badgeH / 2, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(10, Math.round(badgeH * 0.46))}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText('TRỰC TIẾP', padX + 21, topY + badgeH / 2 + 0.5);

    // Sub-pill right next to TRỰC TIẾP
    const channelLabel = isFinance ? 'TIÊU ĐIỂM VĨ MÔ & TÀI CHÍNH' : 'BẢN TIN THỜI SỰ QUỐC TẾ 24H';
    ctx.font = `700 ${Math.max(10, Math.round(badgeH * 0.44))}px Inter, system-ui, monospace`;
    const chanW = ctx.measureText(channelLabel).width + 22;
    ctx.fillStyle = 'rgba(9, 9, 14, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(padX + liveBoxW + 6, topY, chanW, badgeH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f4f4f5';
    ctx.fillText(channelLabel, padX + liveBoxW + 17, topY + badgeH / 2 + 0.5);

    // 2. Broadcast Lower-Third Headline Banner (positioned cleanly above ticker)
    const tickerH = Math.max(28, Math.round(H * 0.048));
    const tickerY = H - tickerH - (anamoLetterbox && aspectRatio === '16:9' ? H * 0.11 : 0);

    if (scene.headline) {
      const cleanHeadline = scene.headline.replace(/^\d+\.\s*/, '').trim();
      const bannerH = Math.max(32, Math.round(H * 0.056));
      const bannerY = tickerY - bannerH - Math.max(6, H * 0.01);
      const bannerW = Math.min(W - padX * 2, Math.max(W * 0.58, 420));
      const slideIn = Math.min(1, progress * 6);

      ctx.save();
      ctx.globalAlpha = 0.96 * slideIn;
      ctx.fillStyle = 'rgba(10, 12, 18, 0.88)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(padX, bannerY, bannerW, bannerH, 6);
      ctx.fill();
      ctx.stroke();

      // Left crimson/cobalt accent bar
      ctx.fillStyle = primaryColor;
      ctx.beginPath();
      ctx.roundRect(padX, bannerY, 6, bannerH, [6, 0, 0, 6]);
      ctx.fill();

      // Scene index tag
      ctx.fillStyle = isFinance ? '#38bdf8' : '#fca5a5';
      ctx.font = `700 ${Math.max(9, Math.round(bannerH * 0.25))}px monospace`;
      ctx.fillText(
        `PHÂN ĐOẠN 0${sceneIdx + 1}/0${totalScenes} • ${extractCleanSubject(project.title).slice(0, 38).toUpperCase()}`,
        padX + 16,
        bannerY + bannerH * 0.3
      );

      // Bold headline text
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.max(12, Math.round(bannerH * 0.4))}px Inter, system-ui, sans-serif`;
      ctx.fillText(cleanHeadline.slice(0, 68), padX + 16, bannerY + bannerH * 0.73);
      ctx.restore();
    }

    // 3. Bottom Scrolling Breaking News Ticker (60fps smooth marquee)
    ctx.fillStyle = 'rgba(8, 10, 15, 0.94)';
    ctx.fillRect(0, tickerY, W, tickerH);
    ctx.fillStyle = primaryColor;
    ctx.fillRect(0, tickerY, W, 2);

    const tagBoxW = Math.max(96, Math.round(W * 0.1));
    ctx.fillStyle = primaryColor;
    ctx.fillRect(0, tickerY, tagBoxW, tickerH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(10, Math.round(tickerH * 0.44))}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(isFinance ? 'THỊ TRƯỜNG' : 'TIN NÓNG 24H', 12, tickerY + tickerH / 2 + 1);

    const rawTicker =
      project.newsTickerText ||
      scenes
        .map((s) => (s.headline || '').replace(/^\d+\.\s*/, '').trim())
        .filter(Boolean)
        .join('   •   ') ||
      extractCleanSubject(project.title);
    const fullTickerStr = `${rawTicker}   •   ${rawTicker}   •   `;

    ctx.save();
    ctx.beginPath();
    ctx.rect(tagBoxW, tickerY, W - tagBoxW, tickerH);
    ctx.clip();

    ctx.fillStyle = '#f4f4f5';
    ctx.font = `600 ${Math.max(11, Math.round(tickerH * 0.44))}px Inter, system-ui, sans-serif`;
    const singleWidth = Math.max(300, ctx.measureText(`${rawTicker}   •   `).width);
    const scrollPx = (clockSec * 72) % singleWidth;
    ctx.fillText(fullTickerStr, tagBoxW + 16 - scrollPx, tickerY + tickerH / 2 + 1);
    ctx.restore();

    ctx.restore();
  };

  // Live 16-Band Audio Spectrum Visualizer (Bottom-Right HUD)
  const drawLiveAudioSpectrumHud = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clockSec: number,
    accentColor: string
  ) => {
    const barCount = 16;
    const barW = 3.5;
    const gap = 2.5;
    const totalW = barCount * (barW + gap) + 16;
    const boxH = 34;
    const boxX = W - totalW - W * 0.035;
    const boxY = (anamoLetterbox && aspectRatio === '16:9' ? H * 0.86 : H * 0.91) - boxH;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 9, 15, 0.72)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, totalW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < barCount; i++) {
      const wave =
        Math.abs(Math.sin(clockSec * 7.5 + i * 0.55)) * 0.65 +
        Math.abs(Math.cos(clockSec * 4.2 - i * 0.3)) * 0.35;
      const h = Math.max(4, wave * (boxH - 10));
      const bx = boxX + 8 + i * (barW + gap);
      const by = boxY + (boxH - h) / 2;

      ctx.fillStyle = i % 3 === 0 ? '#facc15' : accentColor;
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, h, 1.5);
      ctx.fill();
    }
    ctx.restore();
  };

  // SÂN KHẤU NHÂN VẬT HOẠT HÌNH 3D XƯƠNG KHỚP (Skeletal 3D Insect Rigging + Counting Badge 60fps)
  const draw3dAnimationInsectStage = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clockSec: number,
    sceneIdx: number,
    progress: number
  ) => {
    const countN = Math.max(1, Math.min(10, sceneIdx + 1));
    const palettes = [
      { body: '#22c55e', hi: '#86efac', belly: '#fef08a', wing: 'rgba(186,230,253,0.62)' },
      { body: '#eab308', hi: '#fef08a', belly: '#78350f', wing: 'rgba(224,242,254,0.65)' },
      { body: '#ef4444', hi: '#fca5a5', belly: '#1e293b', wing: 'rgba(254,226,226,0.58)' },
      { body: '#06b6d4', hi: '#a5f3fc', belly: '#fef9c3', wing: 'rgba(207,250,254,0.65)' },
      { body: '#a855f7', hi: '#e9d5ff', belly: '#fde047', wing: 'rgba(243,232,255,0.62)' },
    ];

    ctx.save();
    const cols = countN <= 5 ? countN : Math.ceil(countN / 2);
    const rows = countN <= 5 ? 1 : 2;
    const baseScale = countN <= 2 ? 1.0 : countN <= 5 ? 0.78 : 0.62;

    for (let i = 0; i < countN; i++) {
      const row = rows === 1 ? 0 : Math.floor(i / cols);
      const col = rows === 1 ? i : i % cols;
      const itemsInRow = rows === 1 ? countN : row === 0 ? cols : countN - cols;
      const spanW = W * 0.72;
      const startX = (W - spanW) / 2;
      const cx =
        itemsInRow === 1
          ? W * 0.5
          : startX + (col / Math.max(1, itemsInRow - 1)) * spanW;
      const baseGroundY = rows === 1 ? H * 0.72 : row === 0 ? H * 0.63 : H * 0.77;

      const phase = clockSec * 6.8 + i * 0.85;
      const jump = Math.max(0, Math.sin(phase));
      const jumpY = -jump * H * 0.075 * baseScale;
      const squashX = 1 + (1 - jump) * 0.08 - jump * 0.06;
      const squashY = 1 - (1 - jump) * 0.08 + jump * 0.08;
      const pal = palettes[i % palettes.length];
      const r = Math.min(W, H) * 0.048 * baseScale;

      // Ground contact shadow
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${0.38 * (1 - jump * 0.55)})`;
      ctx.beginPath();
      ctx.ellipse(cx, baseGroundY + r * 0.95, r * 1.15 * (1 - jump * 0.35), r * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(cx, baseGroundY + jumpY);
      ctx.scale(squashX, squashY);

      // Flapping 3D wings (20Hz)
      const wingAngle = Math.sin(clockSec * 38 + i) * 0.48;
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(dir * r * 0.35, -r * 0.35);
        ctx.rotate(dir * (0.55 + wingAngle));
        ctx.fillStyle = pal.wing;
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(dir * r * 0.7, -r * 0.2, r * 0.85, r * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Articulated legs
      const legKick = Math.sin(phase) * 0.35;
      ctx.strokeStyle = pal.body;
      ctx.lineWidth = Math.max(3, r * 0.22);
      ctx.lineCap = 'round';
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(dir * r * 0.35, r * 0.35);
        ctx.lineTo(dir * r * (0.75 + legKick * 0.3), r * (0.65 - jump * 0.2));
        ctx.lineTo(dir * r * 0.52, r * 0.95);
        ctx.stroke();
      }

      // 3D Shaded Thorax/Abdomen
      const bodyGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.2, r * 0.1, 0, 0, r * 1.05);
      bodyGrad.addColorStop(0, pal.hi);
      bodyGrad.addColorStop(0.55, pal.body);
      bodyGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.1, r * 0.72, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();

      // Waving Arms
      const armWave = Math.sin(clockSec * 9.5 + i * 1.3) * 0.55;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(dir * r * 0.55, -r * 0.1);
        ctx.lineTo(dir * r * 1.15, -r * (0.45 + dir * armWave * 0.45));
        ctx.stroke();
      }

      // 3D Head with Specular Highlight
      const headY = -r * 0.85;
      const headGrad = ctx.createRadialGradient(-r * 0.25, headY - r * 0.25, r * 0.08, 0, headY, r * 0.78);
      headGrad.addColorStop(0, pal.hi);
      headGrad.addColorStop(0.65, pal.body);
      headGrad.addColorStop(1, '#14532d');
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.arc(0, headY, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // Spring Antennae
      const antSway = Math.sin(clockSec * 8 + i) * r * 0.22;
      ctx.lineWidth = Math.max(2, r * 0.12);
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(dir * r * 0.28, headY - r * 0.62);
        ctx.quadraticCurveTo(
          dir * r * 0.55 + antSway,
          headY - r * 1.25,
          dir * r * 0.75 + antSway,
          headY - r * 1.35
        );
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(dir * r * 0.75 + antSway, headY - r * 1.35, r * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }

      // Big Glossy Pixar Eyes + Blink
      const isBlinking = Math.sin(clockSec * 3.1 + i * 1.7) > 0.94;
      for (const dir of [-1, 1]) {
        const ex = dir * r * 0.28;
        const ey = headY - r * 0.06;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(ex, ey, r * 0.22, isBlinking ? r * 0.03 : r * 0.25, 0, 0, Math.PI * 2);
        ctx.fill();
        if (!isBlinking) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(ex + dir * r * 0.03, ey, r * 0.12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex - r * 0.04, ey - r * 0.07, r * 0.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Lip-synced Singing Mouth
      const mouthOpen = 0.25 + 0.75 * Math.abs(Math.sin(clockSec * 11.5 + i * 0.5));
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.ellipse(0, headY + r * 0.32, r * 0.22, r * (0.06 + mouthOpen * 0.16), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // 3D Extruded Counting Number Badge (Top-Left, clamped safely inside margin)
    const badgeR = Math.min(W, H) * 0.075;
    const badgeX = Math.max(W * 0.14, badgeR + 28);
    const badgeY = Math.max(H * 0.18, badgeR + 24);
    const popScale = 1 + Math.sin(clockSec * 6.8) * 0.06 * Math.min(1, progress * 4);
    ctx.save();
    ctx.translate(badgeX, badgeY);
    ctx.scale(popScale, popScale);
    const numGrad = ctx.createRadialGradient(-badgeR * 0.3, -badgeR * 0.3, badgeR * 0.1, 0, 0, badgeR);
    numGrad.addColorStop(0, '#fef08a');
    numGrad.addColorStop(0.6, '#f59e0b');
    numGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = numGrad;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(badgeR * 1.15)}px Inter, system-ui, sans-serif`;
    ctx.fillText(String(countN), 0, 2);
    ctx.restore();

    ctx.restore();
  };

  // SÂN KHẤU HOẠT HÌNH 3D ĐỐI THOẠI ĐA NHÂN VẬT & NHIỀU KIỂU GIỌNG (3D Dialogue Stage + Shot-Reverse-Shot + Lip-Sync)
  const draw3dDialogueCinemaStage = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clockSec: number,
    sceneIdx: number,
    progress: number,
    scene: StoryboardScene
  ) => {
    ctx.save();

    const speakerId = scene.speakerId || 'tho-con';
    const cameraAngle = scene.cameraAngle || 'shot-reverse-shot';
    const isGardenScene = scene.sceneNumber === 6 || (scene.imageUrl && scene.imageUrl.includes('garden'));

    // Determine camera shot transformation
    let camZoom: number;
    let camPanX = 0;
    const camPanY = 0;

    if (cameraAngle === 'close-up-speaker') {
      camZoom = 1.28;
      if (speakerId === 'tho-con') camPanX = W * 0.08;
      else if (speakerId === 'cuu-bong') camPanX = -W * 0.08;
      else if (speakerId === 'meo-con') camPanX = -W * 0.12;
      else if (speakerId === 'bac-si') camPanX = W * 0.12;
    } else if (cameraAngle === 'shot-reverse-shot') {
      camZoom = 1.15;
      camPanX = speakerId === 'tho-con' ? W * 0.06 : -W * 0.06;
    } else if (cameraAngle === 'over-the-shoulder') {
      camZoom = 1.18;
      camPanX = speakerId === 'meo-con' ? -W * 0.08 : W * 0.08;
    } else if (cameraAngle === 'two-shot') {
      camZoom = 1.08;
    } else {
      // master-shot
      camZoom = 1.0;
    }

    // Apply camera motion easing
    const subtleBreath = Math.sin(clockSec * 1.5) * 0.015;
    ctx.translate(W / 2 + camPanX, H / 2 + camPanY);
    ctx.scale(camZoom + subtleBreath, camZoom + subtleBreath);
    ctx.translate(-W / 2, -H / 2);

    const groundY = H * 0.74;

    // 1. Pink Bunny (Thỏ Con)
    const drawBunny = (x: number, y: number, scale: number, isSpeaking: boolean, emotion: string) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      const hop = isSpeaking ? Math.abs(Math.sin(clockSec * 8)) * 14 : Math.sin(clockSec * 2) * 4;
      ctx.translate(0, -hop);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 105, 55, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Body
      const bodyGrad = ctx.createRadialGradient(-15, 30, 10, 0, 45, 65);
      bodyGrad.addColorStop(0, '#fbcfe8');
      bodyGrad.addColorStop(0.6, '#f472b6');
      bodyGrad.addColorStop(1, '#db2777');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(0, 45, 48, 56, 0, 0, Math.PI * 2);
      ctx.fill();

      // White belly
      ctx.fillStyle = '#fff1f2';
      ctx.beginPath();
      ctx.ellipse(0, 52, 28, 36, 0, 0, Math.PI * 2);
      ctx.fill();

      // Head
      const headGrad = ctx.createRadialGradient(-12, -35, 10, 0, -25, 52);
      headGrad.addColorStop(0, '#fce7f3');
      headGrad.addColorStop(0.7, '#f472b6');
      headGrad.addColorStop(1, '#db2777');
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.ellipse(0, -25, 45, 42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ears
      const earWiggleL = Math.sin(clockSec * 5) * 0.08;
      const earWiggleR = Math.sin(clockSec * 5 + 1) * 0.08;

      ctx.save();
      ctx.translate(-22, -60);
      ctx.rotate(-0.18 + earWiggleL);
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.ellipse(0, -38, 16, 46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fdf2f8';
      ctx.beginPath();
      ctx.ellipse(0, -36, 9, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(22, -60);
      ctx.rotate(0.18 + earWiggleR);
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.ellipse(0, -38, 16, 46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fdf2f8';
      ctx.beginPath();
      ctx.ellipse(0, -36, 9, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Eyes
      const blink = Math.sin(clockSec * 1.8) > 0.96;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 18, -32);
        if (blink) {
          ctx.strokeStyle = '#374151';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 8, 0, Math.PI);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.ellipse(0, 0, 11, 14, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e1b4b';
          ctx.beginPath();
          ctx.arc(side * 1.5, 1, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(side * 1.5 - 2.5, -2.5, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(side * 1.5 + 2, 3, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Cheeks
      ctx.fillStyle = 'rgba(244, 63, 94, 0.45)';
      ctx.beginPath();
      ctx.arc(-26, -18, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(26, -18, 9, 0, Math.PI * 2);
      ctx.fill();

      // Nose
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.ellipse(0, -18, 5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mouth
      const mouthOpen = isSpeaking ? (Math.sin(clockSec * 16) * 0.5 + 0.5) * 8 : 1.5;
      ctx.fillStyle = '#be123c';
      ctx.strokeStyle = '#881337';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (emotion === 'crying') {
        ctx.arc(0, -9 + mouthOpen * 0.5, 7 + mouthOpen * 0.4, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      } else {
        ctx.ellipse(0, -10 + mouthOpen * 0.3, 6, 2.5 + mouthOpen, 0, 0, Math.PI);
        ctx.fill();
        ctx.stroke();
      }

      // Tears
      if (emotion === 'crying') {
        const tearOff = (clockSec * 45) % 30;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(-22, -18 + tearOff * 0.6, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(22, -18 + tearOff * 0.6, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hands
      if (!isGardenScene && sceneIdx < 4) {
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.roundRect(-10, 20, 20, 32, 6);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-6, 14, 12, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-8, 28, 16, 14);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(-6, 34, 12, 2.5);
      } else {
        const clap = Math.sin(clockSec * 12) * 8;
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.ellipse(-28 + clap, 22, 11, 9, -0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(28 - clap, 22, 11, 9, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    // 2. Fluffy Sheep (Cừu Bông)
    const drawSheep = (x: number, y: number, scale: number, isSpeaking: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      const hop = isSpeaking ? Math.abs(Math.sin(clockSec * 8.5)) * 10 : Math.sin(clockSec * 2.2 + 0.5) * 3;
      ctx.translate(0, -hop);

      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 100, 56, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      const woolGrad = ctx.createRadialGradient(-10, 30, 15, 0, 40, 68);
      woolGrad.addColorStop(0, '#ffffff');
      woolGrad.addColorStop(0.7, '#f1f5f9');
      woolGrad.addColorStop(1, '#cbd5e1');

      ctx.fillStyle = woolGrad;
      const woolPuffs = [
        [-30, 35, 26], [30, 35, 26], [0, 48, 30],
        [-20, 65, 24], [20, 65, 24], [0, 20, 28],
        [-35, 15, 22], [35, 15, 22]
      ];
      for (const [px, py, pr] of woolPuffs) {
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      const headGrad = ctx.createRadialGradient(-10, -25, 10, 0, -18, 40);
      headGrad.addColorStop(0, '#fef3c7');
      headGrad.addColorStop(0.8, '#fde68a');
      headGrad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.ellipse(0, -18, 34, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = woolGrad;
      ctx.beginPath();
      ctx.arc(-14, -46, 15, 0, Math.PI * 2);
      ctx.arc(14, -46, 15, 0, Math.PI * 2);
      ctx.arc(0, -52, 17, 0, Math.PI * 2);
      ctx.fill();

      const earSwing = Math.sin(clockSec * 6) * 0.06;
      ctx.fillStyle = '#fde68a';
      ctx.save();
      ctx.translate(-30, -28);
      ctx.rotate(0.35 + earSwing);
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(30, -28);
      ctx.rotate(-0.35 - earSwing);
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 14, -22);
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-2, -2, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.ellipse(0, -10, 4, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      const mouthOpen = isSpeaking ? (Math.sin(clockSec * 15) * 0.5 + 0.5) * 7 : 1;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.ellipse(0, -3 + mouthOpen * 0.3, 5, 2 + mouthOpen, 0, 0, Math.PI);
      ctx.fill();

      const armWave = isSpeaking ? Math.sin(clockSec * 10) * 0.25 : 0;
      ctx.save();
      ctx.translate(28, 28);
      ctx.rotate(armWave);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(14, 0, 14, 8, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    // 3. Cute Kitten (Mèo Con Nơ Hồng)
    const drawKitten = (x: number, y: number, scale: number, isSpeaking: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      const hop = isSpeaking ? Math.abs(Math.sin(clockSec * 8)) * 9 : Math.sin(clockSec * 2.3 + 1) * 3;
      ctx.translate(0, -hop);

      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 95, 48, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      const kittenGrad = ctx.createRadialGradient(-10, 30, 10, 0, 40, 56);
      kittenGrad.addColorStop(0, '#fed7aa');
      kittenGrad.addColorStop(0.7, '#fb923c');
      kittenGrad.addColorStop(1, '#ea580c');
      ctx.fillStyle = kittenGrad;
      ctx.beginPath();
      ctx.ellipse(0, 42, 38, 48, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = kittenGrad;
      ctx.beginPath();
      ctx.ellipse(0, -22, 38, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = kittenGrad;
      ctx.beginPath();
      ctx.moveTo(-32, -32);
      ctx.lineTo(-24, -58);
      ctx.lineTo(-6, -42);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(32, -32);
      ctx.lineTo(24, -58);
      ctx.lineTo(6, -42);
      ctx.closePath();
      ctx.fill();

      // Pink Ribbon Bow
      ctx.save();
      ctx.translate(-24, -46);
      ctx.fillStyle = '#ec4899';
      ctx.beginPath();
      ctx.ellipse(-7, -4, 9, 6, -0.4, 0, Math.PI * 2);
      ctx.ellipse(7, -4, 9, 6, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, -4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 14, -24);
        ctx.fillStyle = '#065f46';
        ctx.beginPath();
        ctx.ellipse(0, 0, 7.5, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-2.5, -2.5, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.strokeStyle = '#fdba74';
      ctx.lineWidth = 1.5;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 18, -12);
        ctx.lineTo(side * 42, -16);
        ctx.moveTo(side * 18, -8);
        ctx.lineTo(side * 42, -6);
        ctx.stroke();
      }

      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.ellipse(0, -14, 4, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      const mouthOpen = isSpeaking ? (Math.sin(clockSec * 16) * 0.5 + 0.5) * 6 : 1;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.ellipse(0, -7 + mouthOpen * 0.3, 5, 2 + mouthOpen, 0, 0, Math.PI);
      ctx.fill();

      ctx.restore();
    };

    // 4. Doctor Bear (Bác Sĩ Gấu)
    const drawDoctorBear = (x: number, y: number, scale: number, isSpeaking: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      const breath = isSpeaking ? Math.sin(clockSec * 8) * 4 : Math.sin(clockSec * 2) * 2;
      ctx.translate(0, -breath);

      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 120, 68, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      const bearGrad = ctx.createRadialGradient(-15, 30, 20, 0, 50, 80);
      bearGrad.addColorStop(0, '#b45309');
      bearGrad.addColorStop(0.7, '#78350f');
      bearGrad.addColorStop(1, '#451a03');
      ctx.fillStyle = bearGrad;
      ctx.beginPath();
      ctx.ellipse(0, 50, 56, 70, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-32, 10);
      ctx.lineTo(32, 10);
      ctx.lineTo(44, 110);
      ctx.lineTo(-44, 110);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 35, 22, 0, Math.PI);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(0, 58, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bearGrad;
      ctx.beginPath();
      ctx.ellipse(0, -32, 48, 44, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bearGrad;
      ctx.beginPath();
      ctx.arc(-36, -64, 16, 0, Math.PI * 2);
      ctx.arc(36, -64, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(-36, -64, 8, 0, Math.PI * 2);
      ctx.arc(36, -64, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(0, -22, 22, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.ellipse(0, -26, 7, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-18, -38, 12, 0, Math.PI * 2);
      ctx.arc(18, -38, 12, 0, Math.PI * 2);
      ctx.moveTo(-6, -38);
      ctx.lineTo(6, -38);
      ctx.stroke();

      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(-18, -38, 4, 0, Math.PI * 2);
      ctx.arc(18, -38, 4, 0, Math.PI * 2);
      ctx.fill();

      const mouthOpen = isSpeaking ? (Math.sin(clockSec * 14) * 0.5 + 0.5) * 6 : 1;
      ctx.fillStyle = '#be123c';
      ctx.beginPath();
      ctx.ellipse(0, -14 + mouthOpen * 0.3, 6, 2.5 + mouthOpen, 0, 0, Math.PI);
      ctx.fill();

      ctx.restore();
    };

    const isRabbitSpeaking = speakerId === 'tho-con';
    const isSheepSpeaking = speakerId === 'cuu-bong';
    const isKittenSpeaking = speakerId === 'meo-con';
    const isDoctorSpeaking = speakerId === 'bac-si';

    if (sceneIdx === 0) {
      drawBunny(W * 0.5, groundY, 1.25, isRabbitSpeaking, 'crying');
      drawSheep(W * 0.2, groundY + 10, 0.95, false);
      drawKitten(W * 0.8, groundY + 10, 0.95, false);
    } else if (sceneIdx === 1) {
      drawSheep(W * 0.38, groundY, 1.25, isSheepSpeaking);
      drawBunny(W * 0.72, groundY + 15, 1.05, false, 'worried');
    } else if (sceneIdx === 2) {
      drawKitten(W * 0.38, groundY, 1.25, isKittenSpeaking);
      drawBunny(W * 0.72, groundY + 15, 1.05, false, 'happy');
    } else if (sceneIdx === 3) {
      drawDoctorBear(W * 0.36, groundY - 20, 1.15, isDoctorSpeaking);
      drawBunny(W * 0.72, groundY + 15, 1.05, false, 'happy');
    } else if (sceneIdx === 4) {
      drawBunny(W * 0.5, groundY, 1.3, isRabbitSpeaking, 'happy');
      drawSheep(W * 0.22, groundY + 12, 0.95, false);
      drawKitten(W * 0.78, groundY + 12, 0.95, false);
    } else {
      drawSheep(W * 0.25, groundY, 1.05, true);
      drawBunny(W * 0.5, groundY - 10, 1.15, true, 'happy');
      drawKitten(W * 0.75, groundY, 1.05, true);
    }

    // DIALOGUE HUD: 3D Speaker Identity Badge & Voice Pitch Meter
    const currentActor = project.characterActors?.find((a) => a.id === speakerId) || {
      name: scene.speakerName || 'Nhân vật 3D',
      voiceName: scene.voiceId || 'vi-child-female',
      voicePitch: scene.voicePitch || 1.35,
      voiceSpeed: scene.voiceSpeed || 1.05,
      themeColor: isRabbitSpeaking ? '#ec4899' : isSheepSpeaking ? '#0ea5e9' : isKittenSpeaking ? '#f59e0b' : '#10b981',
    };

    const hudX = W * 0.05;
    const hudY = H * 0.08;
    const hudW = Math.min(W * 0.46, 420);
    const hudH = 58;

    ctx.save();
    ctx.translate(hudX, hudY);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = currentActor.themeColor || '#ec4899';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = currentActor.themeColor || '#ec4899';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.roundRect(0, 0, hudW, hudH, 16);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = currentActor.themeColor || '#ec4899';
    ctx.beginPath();
    ctx.roundRect(0, 0, 8, hudH, [16, 0, 0, 16]);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`🎙️ ${currentActor.name.toUpperCase()}`, 20, 10);

    const pitchPercent = Math.round(((currentActor.voicePitch || 1) - 1) * 100);
    const pitchStr = pitchPercent >= 0 ? `+${pitchPercent}%` : `${pitchPercent}%`;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    ctx.fillText(
      `PITCH: ${pitchStr} • TỐC ĐỘ: ${Math.round((currentActor.voiceSpeed || 1) * 100)}% • ${scene.cameraAngle?.toUpperCase() || 'SHOT-REVERSE-SHOT'}`,
      20,
      32
    );

    const waveX = hudW - 55;
    for (let b = 0; b < 4; b++) {
      const bh = (Math.sin(clockSec * 16 + b * 1.5) * 0.5 + 0.5) * 22 + 6;
      ctx.fillStyle = currentActor.themeColor || '#ec4899';
      ctx.beginPath();
      ctx.roundRect(waveX + b * 9, hudH - 14 - bh, 5, bh, 2.5);
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  };

  // APPLE KEYNOTE SUBTLE 3D MOTION OVERLAY (Vòng sáng LiDAR & tia quét cạnh Titan tinh tế trên ảnh thực tế)
  const drawAppleKeynoteSubtleMotionOverlay = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    progress: number,
    sceneIdx: number
  ) => {
    ctx.save();
    const cx = W * 0.5;
    const cy = H * 0.5;
    const ringR = Math.min(W, H) * (0.34 + progress * 0.06);

    // Subtle rotating titanium precision arc
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.25 + sceneIdx * 0.8);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([12, 18]);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 1.35);
    ctx.stroke();
    ctx.setLineDash([]);

    // Travelling specular laser sweep across product silhouette
    const sweepX = (progress * 2 - 1) * (W * 0.38);
    const sweepGrad = ctx.createLinearGradient(sweepX - 45, -H * 0.3, sweepX + 45, H * 0.3);
    sweepGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    sweepGrad.addColorStop(0.5, 'rgba(248, 250, 252, 0.14)');
    sweepGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(-W / 2, -H / 2, W, H);
    ctx.restore();
  };

  // APPLE KEYNOTE CLEAN SCENE TITLE INTRO (Chỉ xuất hiện tinh tế 3.2s đầu mỗi phân cảnh rồi mờ dần)
  const drawAppleMinimalSceneTitle = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    scene: StoryboardScene,
    sceneIdx: number,
    totalScenes: number,
    sceneElapsed: number,
    sceneDuration: number
  ) => {
    if (!scene.headline) return;
    // Smooth fade-in (0 -> 0.4s), hold (0.4s -> 2.8s), smooth fade-out (2.8s -> 3.5s)
    const fadeWindow = Math.min(3.5, sceneDuration * 0.65);
    if (sceneElapsed > fadeWindow) return;

    let alpha = 1.0;
    if (sceneElapsed < 0.4) {
      alpha = sceneElapsed / 0.4;
    } else if (sceneElapsed > fadeWindow - 0.7) {
      alpha = Math.max(0, (fadeWindow - sceneElapsed) / 0.7);
    }

    const padX = W * 0.026;
    // Đặt tiêu đề phân cảnh thấp hơn hẳn vùng badge BEAT (H * 0.032 + 28px) để tuyệt đối không đè chữ
    const topY = anamoLetterbox && aspectRatio === '16:9' ? H * 0.165 : H * 0.095;
    const slideOffset = (1 - Math.min(1, sceneElapsed / 0.45)) * 14;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Minimalist chapter indicator
    ctx.font = `600 ${Math.max(11, Math.round(W * 0.011))}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    ctx.fillText(`0${sceneIdx + 1} / 0${totalScenes}`, padX, topY + slideOffset);

    // Editorial Apple Keynote Headline
    ctx.font = `700 ${Math.max(18, Math.round(W * 0.022))}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 10;
    ctx.fillText(scene.headline.replace(/^\d+\.\s*/, '').slice(0, 62), padX, topY + Math.max(24, H * 0.038) + slideOffset);

    ctx.restore();
  };

  // 3D AI PRESENTER & CHARACTER PIP OVERLAY (Thực thi thực tế Three.js WebGL2 3D Engine)
  const draw3dAiPresenterOverlay = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    clockSec: number,
    scene: StoryboardScene
  ) => {
    const threeMod = threeDStageModuleRef.current;
    if (!threeMod) {
      void ensureThreeDStageModule();
    }
    const renderedWebGl = threeMod
      ? threeMod.renderThreeDStageToCanvas(ctx, W, H, {
          clockSec,
          progress: 0.5,
          isSpeaking: isPlayingRef.current,
          mode: 'pip-host',
          customGltfAvatar: customGltfAvatarRef.current,
        })
      : false;
    if (renderedWebGl) return;

    const isPortrait = W < H;
    const cardW = isPortrait ? W * 0.24 : W * 0.14;
    const cardH = cardW * 1.18;
    const cx = W * 0.026 + cardW / 2;
    const cy = H - H * 0.14 - cardH / 2;

    ctx.save();
    // 3D Studio Backdrop Card với hiệu ứng kính mờ & viền ánh sáng Rim-Light
    const cardGrad = ctx.createLinearGradient(cx - cardW / 2, cy - cardH / 2, cx + cardW / 2, cy + cardH / 2);
    cardGrad.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
    cardGrad.addColorStop(1, 'rgba(30, 41, 59, 0.88)');
    ctx.fillStyle = cardGrad;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = Math.max(1.5, W * 0.0014);
    ctx.beginPath();
    ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, Math.round(cardW * 0.12));
    ctx.fill();
    ctx.stroke();

    // Clip bên trong khung 3D Presenter
    ctx.beginPath();
    ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, Math.round(cardW * 0.12));
    ctx.clip();

    // 3D Perspective Grid & Volumetric Rim Light
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    for (let g = -2; g <= 2; g++) {
      ctx.beginPath();
      ctx.moveTo(cx + g * (cardW * 0.2), cy + cardH * 0.15);
      ctx.lineTo(cx + g * (cardW * 0.36), cy + cardH * 0.52);
      ctx.stroke();
    }

    // Chuyển động thở & nghiêng đầu 3D (LivePortrait motion retargeting)
    const headBobY = Math.sin(clockSec * 2.4) * (cardH * 0.015);
    const headTilt = Math.sin(clockSec * 1.4) * 0.04;
    const avatarScale = cardW / 180;

    ctx.translate(cx, cy + cardH * 0.06 + headBobY);
    ctx.scale(avatarScale, avatarScale);
    ctx.rotate(headTilt);

    // Thân áo Vest 3D MC Studio
    const suitGrad = ctx.createLinearGradient(-48, 20, 48, 88);
    suitGrad.addColorStop(0, '#1e293b');
    suitGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = suitGrad;
    ctx.beginPath();
    ctx.roundRect(-52, 26, 104, 72, 26);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-16, 26);
    ctx.lineTo(0, 56);
    ctx.lineTo(16, 26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(-5, 32);
    ctx.lineTo(0, 62);
    ctx.lineTo(5, 32);
    ctx.closePath();
    ctx.fill();

    // Đầu & Khuôn mặt 3D tạo khối bằng Radial Gradient (Three.js shading)
    const skinGrad = ctx.createRadialGradient(-10, -28, 6, 0, -18, 46);
    skinGrad.addColorStop(0, '#fde6d2');
    skinGrad.addColorStop(0.65, '#f3c19d');
    skinGrad.addColorStop(1, '#d18e62');
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.ellipse(0, -18, 34, 40, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tóc 3D
    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.ellipse(0, -44, 36, 20, -0.06, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-34, -36, 6, 16, 3);
    ctx.roundRect(28, -36, 6, 16, 3);
    ctx.fill();

    // Mắt chớp tự nhiên (SadTalker blink cycle)
    const isBlink = Math.sin(clockSec * 1.9) > 0.96;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 13, -22);
      if (isBlink) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.5, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(0.5, 0.5, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-1, -1.2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Khẩu hình Lip-Sync đồng bộ theo nhịp giọng đọc Neural TTS
    const speakingNow = isPlaying && Boolean(scene.voiceover?.trim());
    const mouthOpen = speakingNow ? Math.max(1.5, Math.abs(Math.sin(clockSec * 14)) * 7.5) : 1.5;
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.ellipse(0, 4, 8.5, mouthOpen, 0, 0, Math.PI * 2);
    ctx.fill();
    if (mouthOpen > 4) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-5, 4 - mouthOpen * 0.7, 10, 2.2);
    }

    ctx.restore();

    // Nhãn badge 3D AI Presenter phía dưới thẻ
    ctx.save();
    ctx.fillStyle = 'rgba(2, 132, 199, 0.92)';
    ctx.beginPath();
    ctx.roundRect(cx - cardW / 2 + 8, cy + cardH / 2 - 22, cardW - 16, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.max(8.5, Math.round(cardW * 0.065))}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('MC AI 3D • LIP-SYNC', cx, cy + cardH / 2 - 11);
    ctx.restore();
  };

  // MASTER 3D CINEMATIC PROCEDURAL STAGE COMPOSITOR (6 Distinct High-Tech Scenes)
  const drawCinematicSceneStage = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    sceneIdx: number,
    progress: number,
    scene: StoryboardScene
  ) => {
    const headline = (scene.headline || '').toUpperCase();
    const isScene1 = sceneIdx === 0 || headline.includes('01') || headline.includes('LỘ DIỆN') || headline.includes('KỶ NGUYÊN');
    const isScene2 = sceneIdx === 1 || headline.includes('02') || headline.includes('BẢN LỀ') || headline.includes('TITAN');
    const isScene3 = sceneIdx === 2 || headline.includes('03') || headline.includes('MÀN HÌNH') || headline.includes('OLED') || headline.includes('120HZ');
    const isScene4 = sceneIdx === 3 || headline.includes('04') || headline.includes('NEURAL') || headline.includes('CHIP') || headline.includes('A19') || headline.includes('VI XỬ LÝ');
    const isScene5 = sceneIdx === 4 || headline.includes('05') || headline.includes('CAMERA') || headline.includes('QUANG HỌC');

    if (isScene1) {
      drawScene1_ObsidianReveal(ctx, W, H, t, progress);
    } else if (isScene2) {
      drawScene2_LiquidMetalHinge(ctx, W, H, t, progress);
    } else if (isScene3) {
      drawScene3_DualOledMultitasking(ctx, W, H, t, progress);
    } else if (isScene4 || scene.explodedView) {
      drawAppleExplodedHardwareView(ctx, W, H, t, progress);
    } else if (isScene5 || scene.apertureBlades) {
      drawAppleMechanicalApertureBlades(ctx, W, H, t, progress);
    } else {
      drawScene6_KeynoteGrandFinale(ctx, W, H, t, progress);
    }
  };

  // APPLE 3D HARDWARE EXPLODED VIEW (Linh kiện bóc tách đa tầng bay vào vị trí chính xác)
  const drawAppleExplodedHardwareView = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const easeAssembly = Math.min(1, Math.max(0, (progress - 0.15) * 1.5));
    // Easing cubic out
    const assembleFactor = 1 - Math.pow(1 - easeAssembly, 3);
    const explodeDist = (1 - assembleFactor) * Math.min(W, H) * 0.42;

    ctx.save();
    ctx.translate(cx, cy);

    // Deep space backdrop glow
    const deepGlow = ctx.createRadialGradient(0, 0, 10, 0, 0, Math.min(W, H) * 0.6);
    deepGlow.addColorStop(0, 'rgba(30, 41, 59, 0.4)');
    deepGlow.addColorStop(0.6, 'rgba(15, 23, 42, 0.2)');
    deepGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = deepGlow;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(W, H) * 0.6, 0, Math.PI * 2);
    ctx.fill();

    const bodyW = Math.min(W, H) * 0.42;
    const bodyH = bodyW * 2.05;

    // LAYER 1 (BACKMOST): Ceramic Shield Matte Glass Backplate
    ctx.save();
    ctx.translate(0, explodeDist * 1.2);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.roundRect(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 26);
    ctx.fill();
    ctx.stroke();

    // Subtle Apple Logo Silkscreen
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.arc(0, -bodyH * 0.05, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // LAYER 2: Copper MagSafe Induction Coil Array
    ctx.save();
    ctx.translate(0, explodeDist * 0.7);
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.75)'; // Copper gold
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -bodyH * 0.05, bodyW * 0.32, 0, Math.PI * 2);
    ctx.stroke();
    // Inner coils
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    for (let c = 1; c <= 4; c++) {
      ctx.beginPath();
      ctx.arc(0, -bodyH * 0.05, bodyW * 0.32 - c * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // LAYER 3: L-Shaped Silicon-Carbon Battery Pack (Dark Graphite)
    ctx.save();
    ctx.translate(0, explodeDist * 0.3);
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-bodyW * 0.42, -bodyH * 0.35, bodyW * 0.84, bodyH * 0.65, 12);
    ctx.fill();
    ctx.stroke();

    // Battery Specs Text
    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = '#71717a';
    ctx.fillText('APPLE SILICON-CARBON 5600mAh • 4.45V', -bodyW * 0.38, -bodyH * 0.28);
    ctx.restore();

    // LAYER 4 (CORE): Logic Board & Apple A20 Pro 2nm Chip
    ctx.save();
    ctx.translate(0, 0); // Center anchor
    // Logic Board dark substrate
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-bodyW * 0.42, -bodyH * 0.46, bodyW * 0.84, bodyH * 0.26, 10);
    ctx.fill();
    ctx.stroke();

    // Apple A20 Pro Central Die
    const chipSize = bodyW * 0.38;
    const chipGrad = ctx.createLinearGradient(-chipSize / 2, -chipSize / 2, chipSize / 2, chipSize / 2);
    chipGrad.addColorStop(0, '#111827');
    chipGrad.addColorStop(0.5, '#030712');
    chipGrad.addColorStop(1, '#1f2937');
    ctx.fillStyle = chipGrad;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#0284c7';
    ctx.shadowBlur = 15;
    ctx.beginPath();
    ctx.roundRect(-chipSize / 2, -bodyH * 0.35 - chipSize / 2, chipSize, chipSize, 8);
    ctx.fill();
    ctx.stroke();

    // Gold Circuit Traces & Glow
    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText('A20 PRO', 0, -bodyH * 0.35 + 4);
    ctx.font = '8px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('2nm TSMC N2P', 0, -bodyH * 0.35 + 16);
    ctx.textAlign = 'left';

    // 4 Titanium Torx Screws Flying In
    const screwExplode = (1 - assembleFactor) * 70;
    const screwOffsets = [
      { x: -bodyW * 0.38 - screwExplode, y: -bodyH * 0.44 - screwExplode },
      { x: bodyW * 0.38 + screwExplode, y: -bodyH * 0.44 - screwExplode },
      { x: -bodyW * 0.38 - screwExplode, y: -bodyH * 0.22 + screwExplode },
      { x: bodyW * 0.38 + screwExplode, y: -bodyH * 0.22 + screwExplode },
    ];
    screwOffsets.forEach((sc) => {
      ctx.save();
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Star torx slot
      ctx.strokeStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(sc.x - 2, sc.y);
      ctx.lineTo(sc.x + 2, sc.y);
      ctx.moveTo(sc.x, sc.y - 2);
      ctx.lineTo(sc.x, sc.y + 2);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();

    // LAYER 5 (FOREGROUND): Aerospace Titanium Grade 6 Outer Chassis
    ctx.save();
    ctx.translate(0, -explodeDist * 0.8);
    ctx.strokeStyle = '#e2e8f0'; // Brushed titanium
    ctx.lineWidth = 4.5;
    ctx.shadowColor = 'rgba(255, 255, 255, 0.4)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.roundRect(-bodyW / 2, -bodyH / 2, bodyW, bodyH, 26);
    ctx.stroke();

    // Antenna bands
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-bodyW / 2, -bodyH * 0.3);
    ctx.lineTo(-bodyW / 2 + 5, -bodyH * 0.3);
    ctx.moveTo(bodyW / 2, -bodyH * 0.3);
    ctx.lineTo(bodyW / 2 - 5, -bodyH * 0.3);
    ctx.stroke();
    ctx.restore();

    // Assembly Flash Beam on completion
    if (assembleFactor > 0.85) {
      const flashAlpha = (assembleFactor - 0.85) / 0.15 * Math.sin(t * 8);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, flashAlpha * 0.35)})`;
      ctx.fillRect(-W, -H, W * 2, H * 2);
    }

    // Callout Label HUD
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('3D EXPLODED HARDWARE VIEW • A20 PRO ARCHITECTURE', -bodyW * 0.5, bodyH * 0.52);
    ctx.restore();

    ctx.restore();
  };

  // APPLE MECHANICAL APERTURE BLADES & OPTICAL LENS (Macro thấu kính máy ảnh lá khẩu cơ học)
  const drawAppleMechanicalApertureBlades = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    _progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const lensR = Math.min(W, H) * 0.40;

    ctx.save();
    ctx.translate(cx, cy);

    // 1. Titanium Bezel Ring with Laser Engravings
    const rimGrad = ctx.createLinearGradient(-lensR, -lensR, lensR, lensR);
    rimGrad.addColorStop(0, '#f8fafc');
    rimGrad.addColorStop(0.3, '#94a3b8');
    rimGrad.addColorStop(0.7, '#475569');
    rimGrad.addColorStop(1, '#0f172a');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(0, 0, lensR + 7, 0, Math.PI * 2);
    ctx.stroke();

    // Laser Engraved Text on Ring
    ctx.font = 'bold 9px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.textAlign = 'center';
    ctx.fillText('APPLE FUSION OPTICS • 48MP F/1.4 - F/2.8 • SENSOR-SHIFT OIS • 24MM', 0, -lensR + 2);
    ctx.textAlign = 'left';

    // 2. Multi-Coated Sapphire Element (Deep Indigo, Emerald & Violet reflection)
    const glassGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, lensR);
    glassGrad.addColorStop(0, '#020617');
    glassGrad.addColorStop(0.4, '#0f172a');
    glassGrad.addColorStop(0.75, '#1e1b4b'); // Deep violet
    glassGrad.addColorStop(1, '#042f2e'); // Deep emerald green
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.arc(0, 0, lensR, 0, Math.PI * 2);
    ctx.fill();

    // 3. Mechanical 8-Blade Iris Aperture
    // Aperture opens and closes smoothly: f/1.4 wide open to f/2.8 tight
    const apertureCycle = (Math.sin(t * 1.5) + 1) / 2; // 0 to 1
    const irisR = lensR * (0.28 + apertureCycle * 0.32);
    const numBlades = 8;

    ctx.save();
    for (let b = 0; b < numBlades; b++) {
      const angle = (b * Math.PI * 2) / numBlades + (t * 0.08);
      ctx.save();
      ctx.rotate(angle);

      // Graphite blade polygon
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(irisR, 0);
      ctx.lineTo(lensR * 0.96, -lensR * 0.3);
      ctx.lineTo(lensR * 0.98, lensR * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
    ctx.restore();

    // 4. Central Aperture Opening: CMOS Sensor Visible Through Lens
    const sensorR = irisR * 0.95;
    const sensorGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, sensorR);
    sensorGrad.addColorStop(0, '#10b981'); // Green Bayer filter reflection
    sensorGrad.addColorStop(0.6, '#065f46');
    sensorGrad.addColorStop(1, '#022c22');
    ctx.fillStyle = sensorGrad;
    ctx.beginPath();
    ctx.arc(0, 0, sensorR, 0, Math.PI * 2);
    ctx.fill();

    // Sensor Micro-lens Grid Texture
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 0.8;
    for (let g = -sensorR; g <= sensorR; g += 8) {
      ctx.beginPath();
      ctx.moveTo(g, -sensorR);
      ctx.lineTo(g, sensorR);
      ctx.moveTo(-sensorR, g);
      ctx.lineTo(sensorR, g);
      ctx.stroke();
    }

    // 5. Specular Curved Glass Glare & Anamorphic Iris Rainbow
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, lensR * 0.82, -Math.PI * 0.45, -Math.PI * 0.15);
    ctx.stroke();

    // Subtle violet crescent rim
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, lensR * 0.72, Math.PI * 0.55, Math.PI * 0.85);
    ctx.stroke();

    // HUD readout: Current Aperture Value
    const currentFStop = (1.4 + (1 - apertureCycle) * 1.4).toFixed(1);
    ctx.font = 'bold 12px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`ƒ/${currentFStop}`, -lensR * 0.9, lensR * 0.9);
    ctx.font = '9px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('DYNAMIC MECHANICAL IRIS', -lensR * 0.9, lensR * 0.9 + 14);

    ctx.restore();
  };

  // SCENE 1: THE OBSIDIAN REVEAL
  const drawScene1_ObsidianReveal = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.5;

    // Perspective floor with laser grid
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.22)';
    ctx.lineWidth = 1.2;
    const horizon = H * 0.62;
    for (let i = -16; i <= 16; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * (W * 0.022), horizon);
      ctx.lineTo(cx + i * (W * 0.17), H);
      ctx.stroke();
    }

    // Glowing Circular LED Ring on Floor
    ctx.save();
    ctx.translate(cx, horizon + (H - horizon) * 0.42);
    ctx.scale(1, 0.28);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.shadowColor = '#0ea5e9';
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(W, H) * 0.44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Volumetric God Rays from top
    ctx.save();
    const rayGrad = ctx.createLinearGradient(cx, 0, cx, H * 0.7);
    rayGrad.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    rayGrad.addColorStop(0.5, 'rgba(99, 102, 241, 0.08)');
    rayGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(cx - W * 0.15, 0);
    ctx.lineTo(cx + W * 0.15, 0);
    ctx.lineTo(cx + W * 0.38, H * 0.7);
    ctx.lineTo(cx - W * 0.38, H * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Rising & Unfolding iPhone Duo
    const phoneW = Math.min(W, H) * 0.21;
    const phoneH = phoneW * 1.68;
    const riseY = cy + (1 - Math.min(1, progress * 1.8)) * 35;
    const unfoldAngle = (0.2 + progress * 0.45) * Math.sin(t * 1.2);

    ctx.save();
    ctx.translate(cx, riseY);

    // Dynamic Pedestal Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.beginPath();
    ctx.ellipse(0, phoneH * 0.54, phoneW * 1.4, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // LEFT WING (Folded Titanium + Rear Ceramic Glass)
    ctx.save();
    ctx.rotate(unfoldAngle * 0.3);
    ctx.fillStyle = '#181920';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-phoneW - 4, -phoneH / 2, phoneW, phoneH, 18);
    ctx.fill();
    ctx.stroke();

    // Rear Matte Finish & Glowing Insignia
    const matteGrad = ctx.createLinearGradient(-phoneW, -phoneH / 2, 0, phoneH / 2);
    matteGrad.addColorStop(0, '#0f172a');
    matteGrad.addColorStop(0.5, '#1e293b');
    matteGrad.addColorStop(1, '#090d16');
    ctx.fillStyle = matteGrad;
    ctx.beginPath();
    ctx.roundRect(-phoneW + 4, -phoneH / 2 + 8, phoneW - 12, phoneH - 16, 14);
    ctx.fill();

    // Apple & Duo Emblem
    ctx.fillStyle = '#38bdf8';
    ctx.shadowColor = '#0284c7';
    ctx.shadowBlur = 10;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(' DUO PRO', -phoneW * 0.75, 0);
    ctx.restore();

    // RIGHT WING (Luminous OLED Active)
    ctx.save();
    ctx.rotate(-unfoldAngle * 0.3);
    ctx.fillStyle = '#181920';
    ctx.strokeStyle = '#818cf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, -phoneH / 2, phoneW, phoneH, 18);
    ctx.fill();
    ctx.stroke();

    const oledGrad = ctx.createLinearGradient(0, -phoneH / 2, phoneW, phoneH / 2);
    oledGrad.addColorStop(0, '#090d16');
    oledGrad.addColorStop(0.4, '#38bdf8');
    oledGrad.addColorStop(0.8, '#6366f1');
    oledGrad.addColorStop(1, '#a855f7');
    ctx.fillStyle = oledGrad;
    ctx.beginPath();
    ctx.roundRect(8, -phoneH / 2 + 8, phoneW - 12, phoneH - 16, 14);
    ctx.fill();

    // Live Vertical Scanning Laser across chassis
    const laserY = -phoneH / 2 + ((Math.sin(t * 3.5) + 1) / 2) * phoneH;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(8, laserY);
    ctx.lineTo(phoneW - 4, laserY);
    ctx.stroke();
    ctx.restore();

    // Center Titanium Liquid Hinge Spine
    const spineGrad = ctx.createLinearGradient(-4, 0, 4, 0);
    spineGrad.addColorStop(0, '#0284c7');
    spineGrad.addColorStop(0.5, '#7dd3fc');
    spineGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(-3, -phoneH / 2 + 10, 6, phoneH - 20);

    ctx.restore();

    // Floating Holographic Tech Tags
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('◆ SYSTEM: AEROSPACE GRADE 5 TITANIUM', W * 0.06, horizon - 20);
    ctx.fillStyle = '#facc15';
    ctx.fillText('◆ ZERO-CREASE DUAL RETINA XDR 120HZ', W * 0.06, horizon);
    ctx.restore();
  };

  // SCENE 2: LIQUID-METAL HINGE & MACRO TITANIUM TOLERANCE
  const drawScene2_LiquidMetalHinge = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    _progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.5;

    // Technical CAD Blueprint Background Grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    const gridSize = 40;
    for (let x = 0; x < W; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Macro Spine Plate
    const spineW = Math.min(W, H) * 0.48;
    const spineH = spineW * 0.85;

    ctx.save();
    ctx.translate(cx, cy);

    // Titanium Outer Bevels
    const titanGrad = ctx.createLinearGradient(-spineW / 2, 0, spineW / 2, 0);
    titanGrad.addColorStop(0, '#334155');
    titanGrad.addColorStop(0.25, '#64748b');
    titanGrad.addColorStop(0.5, '#cbd5e1');
    titanGrad.addColorStop(0.75, '#64748b');
    titanGrad.addColorStop(1, '#334155');

    ctx.fillStyle = titanGrad;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-spineW / 2, -spineH / 2, spineW, spineH, 16);
    ctx.fill();
    ctx.stroke();

    // 4 Intermeshing Rotating Mechanical Gears (Smooth 60fps Rotation)
    const gearRadius = spineW * 0.11;
    const gearYPositions = [-spineH * 0.32, -spineH * 0.11, spineH * 0.11, spineH * 0.32];

    gearYPositions.forEach((gy, idx) => {
      const gearAngle = t * 2.5 * (idx % 2 === 0 ? 1 : -1);
      ctx.save();
      ctx.translate(0, gy);
      ctx.rotate(gearAngle);

      // Gear Body
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, gearRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Gear Teeth (12 cogs)
      for (let c = 0; c < 12; c++) {
        ctx.save();
        ctx.rotate((c * Math.PI) / 6);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-3, -gearRadius - 5, 6, 8);
        ctx.restore();
      }

      // Center Titanium Pivot
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, gearRadius * 0.38, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });

    // Precision Measuring Caliper Overlays
    const caliperW = spineW * 0.65;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-caliperW / 2, -spineH * 0.44);
    ctx.lineTo(caliperW / 2, -spineH * 0.44);
    ctx.moveTo(-caliperW / 2, -spineH * 0.44 - 8);
    ctx.lineTo(-caliperW / 2, -spineH * 0.44 + 8);
    ctx.moveTo(caliperW / 2, -spineH * 0.44 - 8);
    ctx.lineTo(caliperW / 2, -spineH * 0.44 + 8);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0.005mm ZERO-GAP TOLERANCE', 0, -spineH * 0.44 - 14);

    // Caliper for Thinness
    ctx.strokeStyle = '#ec4899';
    ctx.beginPath();
    ctx.moveTo(-spineW / 2 - 20, -spineH * 0.25);
    ctx.lineTo(-spineW / 2 - 20, spineH * 0.25);
    ctx.stroke();

    ctx.save();
    ctx.translate(-spineW / 2 - 32, 0);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#ec4899';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('4.8mm ULTRA-SLIM PROFILE', 0, 0);
    ctx.restore();

    ctx.restore();

    // Blueprint Callout Labels
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.fillText('ARCHITECTURE: MULTI-AXIS LIQUID METAL GEARS', W * 0.05, H * 0.88);
    ctx.fillText('CYCLE RATING: 500,000+ FOLD CERTIFIED', W * 0.05, H * 0.92);
    ctx.restore();
  };

  // SCENE 3: DUAL 120HZ OLED MULTITASKING (NLE Video Timeline + 3D CAD Wireframe)
  const drawScene3_DualOledMultitasking = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    _progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.5;

    // Floor Reflection Glow
    const floorGlow = ctx.createLinearGradient(0, H * 0.65, 0, H);
    floorGlow.addColorStop(0, 'rgba(56, 189, 248, 0.2)');
    floorGlow.addColorStop(0.5, 'rgba(168, 85, 247, 0.15)');
    floorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = floorGlow;
    ctx.fillRect(0, H * 0.65, W, H * 0.35);

    const screenW = Math.min(W, H) * 0.34;
    const screenH = screenW * 1.52;

    ctx.save();
    ctx.translate(cx, cy);

    // LEFT SCREEN: 4K NLE Video Editor Workspace
    ctx.save();
    ctx.translate(-screenW / 2 - 3, 0);

    // Bezel
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-screenW / 2, -screenH / 2, screenW, screenH, 14);
    ctx.fill();
    ctx.stroke();

    // Screen Content
    const innerPad = 8;
    const inW = screenW - innerPad * 2;
    const inH = screenH - innerPad * 2;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-screenW / 2 + innerPad, -screenH / 2 + innerPad, inW, inH, 10);
    ctx.fill();

    // Video Monitor inside screen
    const monH = inH * 0.48;
    const monGrad = ctx.createLinearGradient(-inW / 2, -inH / 2, inW / 2, -inH / 2 + monH);
    monGrad.addColorStop(0, '#1e1b4b');
    monGrad.addColorStop(0.5, '#0284c7');
    monGrad.addColorStop(1, '#06b6d4');
    ctx.fillStyle = monGrad;
    ctx.fillRect(-inW / 2 + 6, -inH / 2 + 6, inW - 12, monH);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('4K PRORES TIMELINE • 60FPS', -inW / 2 + 12, -inH / 2 + 20);

    // Audio Waveforms (3 tracks)
    const waveY = -inH / 2 + monH + 20;
    ctx.fillStyle = '#10b981';
    for (let w = 0; w < inW - 20; w += 4) {
      const h = (Math.sin(w * 0.15 + t * 4) + 1) * 7 + 3;
      ctx.fillRect(-inW / 2 + 10 + w, waveY - h / 2, 2.5, h);
    }

    // Playhead red line
    const playheadX = -inW / 2 + 10 + ((t * 40) % (inW - 20));
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(playheadX, -inH / 2 + monH + 10);
    ctx.lineTo(playheadX, inH / 2 - 10);
    ctx.stroke();

    ctx.restore();

    // RIGHT SCREEN: 3D Holographic CAD Viewport
    ctx.save();
    ctx.translate(screenW / 2 + 3, 0);

    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-screenW / 2, -screenH / 2, screenW, screenH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0a0915';
    ctx.beginPath();
    ctx.roundRect(-screenW / 2 + innerPad, -screenH / 2 + innerPad, inW, inH, 10);
    ctx.fill();

    // Rotating 3D Holographic Wireframe Cube
    const cubeSize = inW * 0.35;
    ctx.save();
    ctx.translate(0, -inH * 0.08);
    ctx.rotate(t * 0.8);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-cubeSize / 2, -cubeSize / 2, cubeSize, cubeSize);

    ctx.rotate(Math.PI / 4 + t * 0.4);
    ctx.strokeStyle = '#ec4899';
    ctx.strokeRect(-cubeSize * 0.4, -cubeSize * 0.4, cubeSize * 0.8, cubeSize * 0.8);

    // Glowing Vertex Dots
    [-cubeSize / 2, cubeSize / 2].forEach((vx) => {
      [-cubeSize / 2, cubeSize / 2].forEach((vy) => {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(vx, vy, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    ctx.restore();

    // CAD Telemetry HUD
    ctx.fillStyle = '#c084fc';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('3D VIEWPORT • METAL RAY TRACING', -inW / 2 + 12, inH / 2 - 28);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '8px monospace';
    ctx.fillText('VERTICES: 124,800 • FPS: 120.0', -inW / 2 + 12, inH / 2 - 14);

    ctx.restore();

    // Glowing Seamless Energy Seam Bridge
    const seamGrad = ctx.createLinearGradient(0, -screenH / 2, 0, screenH / 2);
    seamGrad.addColorStop(0, '#38bdf8');
    seamGrad.addColorStop(0.5, '#ffffff');
    seamGrad.addColorStop(1, '#a855f7');
    ctx.fillStyle = seamGrad;
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.fillRect(-1.5, -screenH / 2 + 12, 3, screenH - 24);

    ctx.restore();

    // HUD Top Tags
    ctx.save();
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('120Hz PROMOTION • DUAL RETINA XDR', W * 0.06, H * 0.14);
    ctx.fillStyle = '#facc15';
    ctx.fillText('3,200 NITS PEAK OUTDOOR HDR BRIGHTNESS', W * 0.06, H * 0.18);
    ctx.restore();
  };

  // SCENE 6: THE KEYNOTE GRAND FINALE
  const drawScene6_KeynoteGrandFinale = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    _progress: number
  ) => {
    const cx = W * 0.5;
    const cy = H * 0.48;

    // Anamorphic Blue Flare sweeping horizontally
    const flareY = H * 0.44;
    const flareGrad = ctx.createLinearGradient(0, flareY, W, flareY);
    flareGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    flareGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.15)');
    flareGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.4)');
    flareGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.15)');
    flareGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = flareGrad;
    ctx.fillRect(0, flareY - 5, W, 10);

    // Floating 3D Showcase of iPhone Duo
    const phoneW = Math.min(W, H) * 0.22;
    const phoneH = phoneW * 1.65;
    const floatY = cy + Math.sin(t * 1.5) * 8;
    const rotate3D = Math.sin(t * 0.8) * 0.18;

    ctx.save();
    ctx.translate(cx, floatY);
    ctx.rotate(rotate3D);

    // Glowing Pedestal Base
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, phoneH * 0.55, phoneW * 1.6, 20, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dual Screen Wings Flexing
    const flexAngle = 0.28 + Math.sin(t * 1.2) * 0.12;

    // Left Wing
    ctx.save();
    ctx.rotate(flexAngle);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-phoneW - 4, -phoneH / 2, phoneW, phoneH, 16);
    ctx.fill();
    ctx.stroke();

    const oledL = ctx.createLinearGradient(-phoneW, -phoneH / 2, 0, phoneH / 2);
    oledL.addColorStop(0, '#0284c7');
    oledL.addColorStop(0.5, '#6366f1');
    oledL.addColorStop(1, '#a855f7');
    ctx.fillStyle = oledL;
    ctx.beginPath();
    ctx.roundRect(-phoneW + 4, -phoneH / 2 + 8, phoneW - 12, phoneH - 16, 12);
    ctx.fill();
    ctx.restore();

    // Right Wing
    ctx.save();
    ctx.rotate(-flexAngle);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, -phoneH / 2, phoneW, phoneH, 16);
    ctx.fill();
    ctx.stroke();

    const oledR = ctx.createLinearGradient(0, -phoneH / 2, phoneW, phoneH / 2);
    oledR.addColorStop(0, '#ec4899');
    oledR.addColorStop(0.5, '#f59e0b');
    oledR.addColorStop(1, '#10b981');
    ctx.fillStyle = oledR;
    ctx.beginPath();
    ctx.roundRect(8, -phoneH / 2 + 8, phoneW - 12, phoneH - 16, 12);
    ctx.fill();
    ctx.restore();

    // Central Titanium Hinge
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-3, -phoneH / 2 + 10, 6, phoneH - 20);

    ctx.restore();

    // Floating Glassmorphic Feature Badges (Left & Right)
    const cardW = Math.min(W, H) * 0.28;
    const cardH = 34;

    const cards = [
      { text: 'MÀN HÌNH KÉP OLED 120HZ', x: W * 0.18, y: H * 0.32, color: '#38bdf8' },
      { text: 'CHIP A19 PRO 2NM SILICON', x: W * 0.18, y: H * 0.44, color: '#facc15' },
      { text: 'KHUNG TITAN HÀNG KHÔNG', x: W * 0.82, y: H * 0.32, color: '#10b981' },
      { text: 'CAMERA ĐIỆN ẢNH 8K PRORES', x: W * 0.82, y: H * 0.44, color: '#ec4899' },
    ];

    cards.forEach((c) => {
      ctx.save();
      ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 1.2;
      ctx.shadowColor = c.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect(c.x - cardW / 2, c.y - cardH / 2, cardW, cardH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    });

    // Grand Keynote Headline
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '800 20px Inter, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.fillText('IPHONE DUO • KỶ NGUYÊN MỚI ĐÃ ĐẾN', cx, H * 0.86);

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('SẢN XUẤT BỞI SYNAPES AI STUDIO • HOÀN TẤT XUẤT BẢN', cx, H * 0.91);
    ctx.restore();
  };


  // Atmospheric bokeh & volumetric dust particles
  const drawAtmosphericParticles = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    lighting: string
  ) => {
    const color =
      lighting === 'cyberpunk'
        ? '56, 189, 248'
        : lighting === 'rembrandt' || lighting === 'golden-hour'
          ? '251, 191, 36'
          : '255, 255, 255';

    for (let i = 0; i < 22; i++) {
      const px = ((Math.sin(i * 73.1 + t * 0.22) + 1) * 0.5) * W;
      const py = ((Math.cos(i * 41.7 + t * 0.3) + 1) * 0.5) * H;
      const radius = (i % 3) + 1.2;
      const alpha = 0.12 + 0.16 * Math.sin(t * 2 + i);
      ctx.fillStyle = `rgba(${color}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // Color Grade LUT Shader
  const drawColorGradeLut = (ctx: CanvasRenderingContext2D, W: number, H: number, lut: ColorGradeLut) => {
    if (lut === 'none') return;

    if (lut === 'teal-orange') {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, 'rgba(14, 165, 233, 0.14)'); // Teal highlights
      grad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(1, 'rgba(249, 115, 22, 0.15)'); // Warm orange shadows
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else if (lut === 'cyberpunk') {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, 'rgba(236, 72, 153, 0.16)'); // Magenta
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.16)'); // Electric cyan
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else if (lut === 'studio-clean') {
      const grad = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.6);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else if (lut === 'vintage-film') {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.09)'; // Warm sepia tone
      ctx.fillRect(0, 0, W, H);
    } else if (lut === 'monochrome') {
      // Desaturate genuinely using Canvas2D 'saturation' blend + mild contrast dark veil
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = 'hsl(0, 0%, 50%)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else if (lut === 'apple-keynote') {
      // Apple Keynote Master: Deep Obsidian blacks, slight cool silver metallic tint, subtle rim-light boost
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, 'rgba(240, 246, 255, 0.06)'); // Cool silver rim
      grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.08)');
      grad.addColorStop(1, 'rgba(10, 15, 26, 0.18)'); // Deep obsidian black
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
  };

  // Optical VFX Overlays
  const drawVfxOverlay = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    vfx: VfxOverlayType
  ) => {
    // Standard vignette on edges
    const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    if (vfx === 'film-grain') {
      // Dynamic noise film grain
      const grainCount = 35;
      for (let i = 0; i < grainCount; i++) {
        const gx = Math.random() * W;
        const gy = Math.random() * H;
        const gAlpha = Math.random() * 0.08;
        ctx.fillStyle = `rgba(255, 255, 255, ${gAlpha})`;
        ctx.fillRect(gx, gy, 2, 2);
      }
    } else if (vfx === 'light-leak') {
      // Optical anamorphic horizontal flare
      const flareY = H * 0.3 + Math.sin(t * 1.1) * 30;
      const flare = ctx.createLinearGradient(0, flareY, W, flareY);
      flare.addColorStop(0, 'rgba(56, 189, 248, 0)');
      flare.addColorStop(0.5, 'rgba(56, 189, 248, 0.18)');
      flare.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = flare;
      ctx.fillRect(0, flareY - 4, W, 8);
    } else if (vfx === 'apple-lens-flare' && isHardwareKeynoteProject) {
      // Apple Cinema Anamorphic Lens Flare (chỉ áp dụng cho dự án phần cứng Keynote)
      const flareY = H * 0.42 + Math.sin(t * 0.8) * 15;
      const flareGrad = ctx.createLinearGradient(0, flareY, W, flareY);
      flareGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      flareGrad.addColorStop(0.35, 'rgba(96, 165, 250, 0.08)');
      flareGrad.addColorStop(0.5, 'rgba(248, 250, 252, 0.28)');
      flareGrad.addColorStop(0.65, 'rgba(147, 197, 253, 0.08)');
      flareGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = flareGrad;
      ctx.fillRect(0, flareY - 3, W, 6);

      // Center optical star glint
      ctx.save();
      const glintX = W * (0.35 + (Math.sin(t * 0.5) + 1) * 0.15);
      const glintGrad = ctx.createRadialGradient(glintX, flareY, 0, glintX, flareY, 18);
      glintGrad.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      glintGrad.addColorStop(0.4, 'rgba(56, 189, 248, 0.2)');
      glintGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glintGrad;
      ctx.beginPath();
      ctx.arc(glintX, flareY, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  // Cinema HUD & Headline
  const drawCinemaHudAndHeadline = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    scene: StoryboardScene,
    sceneIdx: number,
    totalScenes: number,
    progress: number
  ) => {
    const padX = W * 0.045;
    const topY = anamoLetterbox && aspectRatio === '16:9' ? H * 0.13 : H * 0.05;

    // Scene Badge Pill
    ctx.save();
    ctx.font = `bold ${Math.max(11, Math.round(W * 0.014))}px monospace`;
    const badgeText = `SCENE 0${sceneIdx + 1}/0${totalScenes} • ${(scene.cameraMotion || 'DOLLY-IN').toUpperCase()} • 4K 60FPS`;
    const metrics = ctx.measureText(badgeText);
    const pillW = metrics.width + 24;
    const pillH = Math.max(22, Math.round(H * 0.042));

    ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(padX, topY, pillW, pillH, 6);
    ctx.fill();
    ctx.stroke();

    // Rec Red/Green Dot
    ctx.fillStyle = isPlaying ? '#10b981' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(padX + 11, topY + pillH / 2, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f4f4f5';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, padX + 20, topY + pillH / 2 + 1);

    // Headline Text
    if (scene.headline) {
      const slideIn = Math.min(1, progress * 5);
      const headY = topY + pillH + Math.max(18, H * 0.034);
      ctx.globalAlpha = slideIn;
      ctx.font = `800 ${Math.max(14, Math.round(W * 0.022))}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#38bdf8';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 8;
      ctx.fillText(scene.headline, padX + (1 - slideIn) * -20, headY);
    }

    ctx.restore();
  };

  // Kinetic Typography Subtitles
  const drawKineticSubtitles = (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    voiceover: string,
    progress: number,
    style: SubtitleStyle,
    position: SubtitlePosition,
    ratio: '16:9' | '9:16' | '4:5',
    avoidNewsLowerThird: boolean = false
  ) => {
    // Split subtitles cleanly along Vietnamese clause punctuation first (avoid mid-clause orphan chunks)
    const rawClauses = voiceover
      .trim()
      .split(/(?<=[,;:.!?])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    const maxChunkWords = ratio === '9:16' ? 5 : 8;
    const phraseChunks: Array<{ words: string[]; startWordIdx: number }> = [];
    let runningWordIdx = 0;
    for (const clause of rawClauses) {
      const cWords = clause.split(/\s+/).filter(Boolean);
      for (let i = 0; i < cWords.length; i += maxChunkWords) {
        const slice = cWords.slice(i, i + maxChunkWords);
        phraseChunks.push({ words: slice, startWordIdx: runningWordIdx });
        runningWordIdx += slice.length;
      }
    }
    const words = phraseChunks.flatMap((c) => c.words);
    if (words.length === 0) return;

    const activeWordIndex = Math.min(words.length - 1, Math.floor(progress * words.length));
    const activePhrase =
      phraseChunks.find(
        (c) => activeWordIndex >= c.startWordIdx && activeWordIndex < c.startWordIdx + c.words.length
      ) || phraseChunks[0];
    const chunkStart = activePhrase.startWordIdx;
    const chunkWords = activePhrase.words;

    const fontSize = ratio === '9:16' ? Math.round(W * 0.052) : Math.round(W * 0.026);
    let targetY = avoidNewsLowerThird ? H * 0.69 : H * 0.84;
    if (position === 'center') targetY = H * 0.5;
    if (position === 'top') targetY = H * 0.18;
    if (anamoLetterbox && ratio === '16:9' && position === 'bottom') {
      targetY = avoidNewsLowerThird ? H * 0.66 : H * 0.82;
    }

    if (style === 'apple-minimal') {
      // APPLE KEYNOTE MINIMALIST SUBTITLES (SF Pro / Inter font, frosted glass capsule, Safe-Zone width clamp)
      ctx.save();
      let appleFontSize = Math.round(fontSize * 0.88);
      ctx.font = `600 ${appleFontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", sans-serif`;
      ctx.textBaseline = 'middle';

      let spaceW = ctx.measureText(' ').width * 1.05;
      let wordWidths = chunkWords.map((w) => ctx.measureText(w).width);
      let totalLineW = wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, chunkWords.length - 1);
      let boxPadX = Math.round(appleFontSize * 1.2);
      const maxPillTextW = W * 0.88 - boxPadX * 2;
      if (totalLineW > maxPillTextW && totalLineW > 0) {
        appleFontSize = Math.max(11, Math.floor(appleFontSize * (maxPillTextW / totalLineW)));
        ctx.font = `600 ${appleFontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", sans-serif`;
        spaceW = ctx.measureText(' ').width * 1.05;
        wordWidths = chunkWords.map((w) => ctx.measureText(w).width);
        totalLineW = wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, chunkWords.length - 1);
        boxPadX = Math.round(appleFontSize * 1.1);
      }
      const boxPadY = Math.round(appleFontSize * 0.62);

      // Ultra-sleek frosted pill background
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(
        W / 2 - totalLineW / 2 - boxPadX,
        targetY - appleFontSize / 2 - boxPadY,
        totalLineW + boxPadX * 2,
        appleFontSize + boxPadY * 2,
        9999
      );
      ctx.fill();
      ctx.stroke();

      let cursorX = W / 2 - totalLineW / 2;
      chunkWords.forEach((word, idx) => {
        const globalIdx = chunkStart + idx;
        const isCurrent = globalIdx === activeWordIndex;
        const isPast = globalIdx < activeWordIndex;

        ctx.save();
        if (isCurrent) {
          ctx.fillStyle = '#38bdf8';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = 2;
        } else if (isPast) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
          ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
          ctx.shadowBlur = 0;
        }
        ctx.fillText(word, cursorX, targetY);
        ctx.restore();
        cursorX += wordWidths[idx] + spaceW;
      });
      ctx.restore();
      return;
    }

    ctx.save();
    let activeFontSize = fontSize;
    ctx.font = `800 ${activeFontSize}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    let spaceW = ctx.measureText(' ').width * 1.15;
    let wordWidths = chunkWords.map((w) => ctx.measureText(w).width);
    let totalLineW = wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, chunkWords.length - 1);

    const boxPadX = 18;
    const boxPadY = 12;
    const maxBoxTextW = W * 0.88 - boxPadX * 2;
    if (totalLineW > maxBoxTextW && totalLineW > 0) {
      activeFontSize = Math.max(12, Math.floor(activeFontSize * (maxBoxTextW / totalLineW)));
      ctx.font = `800 ${activeFontSize}px Inter, system-ui, sans-serif`;
      spaceW = ctx.measureText(' ').width * 1.15;
      wordWidths = chunkWords.map((w) => ctx.measureText(w).width);
      totalLineW = wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, chunkWords.length - 1);
    }

    // Background Container
    if (style === 'hormozi') {
      ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.4)';
      ctx.lineWidth = 1.5;
    } else if (style === 'capcut') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
    } else if (style === 'cyberpunk') {
      ctx.fillStyle = 'rgba(10, 10, 20, 0.9)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.strokeStyle = 'transparent';
    }

    ctx.beginPath();
    ctx.roundRect(
      W / 2 - totalLineW / 2 - boxPadX,
      targetY - activeFontSize / 2 - boxPadY,
      totalLineW + boxPadX * 2,
      activeFontSize + boxPadY * 2,
      10
    );
    ctx.fill();
    ctx.stroke();

    // Render words
    let cursorX = W / 2 - totalLineW / 2;
    chunkWords.forEach((word, idx) => {
      const globalIdx = chunkStart + idx;
      const isCurrent = globalIdx === activeWordIndex;
      const isPast = globalIdx < activeWordIndex;

      ctx.save();
      if (isCurrent) {
        // High-retention pop bounce scale
        const bounceScale = 1.15;
        const wordCenterX = cursorX + wordWidths[idx] / 2;
        ctx.translate(wordCenterX, targetY);
        ctx.scale(bounceScale, bounceScale);
        ctx.translate(-wordCenterX, -targetY);

        if (style === 'hormozi') {
          ctx.fillStyle = '#facc15';
          ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
          ctx.shadowBlur = 14;
        } else if (style === 'cyberpunk') {
          ctx.fillStyle = '#38bdf8';
          ctx.shadowColor = 'rgba(56, 189, 248, 0.95)';
          ctx.shadowBlur = 16;
        } else {
          ctx.fillStyle = '#38bdf8';
          ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
          ctx.shadowBlur = 8;
        }
      } else if (isPast) {
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      }

      ctx.fillText(word, cursorX, targetY);
      ctx.restore();

      cursorX += wordWidths[idx] + spaceW;
    });

    ctx.restore();
  };

  // DRAW CANVAS COMPOSITOR (60FPS REAL INTERNET PHOTOGRAPHY + BROADCAST HUD)
  const drawCinemaCanvas = (clockSec: number, overrideTimeSec?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;

    const activeTime = overrideTimeSec !== undefined ? overrideTimeSec : currentTimeRef.current;
    const activeIdx = getCurrentSceneIndex(activeTime);
    const scene = scenes[activeIdx] || scenes[0];
    if (!scene) return;

    const sceneDur = Math.max(1, scene.endSec - scene.startSec);
    const sceneElapsed = Math.max(0, activeTime - scene.startSec);
    const progress = Math.min(1, sceneElapsed / sceneDur);

    const framingVp = computeFramingViewport(W, H, project.framingMode);

    ctx.save();
    if (framingVp.isPillarbox43) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);
      ctx.beginPath();
      ctx.rect(framingVp.x, framingVp.y, framingVp.w, framingVp.h);
      ctx.clip();
    }

    // 1. Base Studio Background
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.45, W * 0.05, W * 0.5, H * 0.5, W * 0.85);
    bgGrad.addColorStop(0, '#13141f');
    bgGrad.addColorStop(0.6, '#08090d');
    bgGrad.addColorStop(1, '#020204');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Camera Motion Transforms (GSAP Power/Expo/Sine Easing + Punch-In Beat theo Edit Skill đang chọn)
    const cam = computeEasedCameraTransform(
      scene.cameraMotion || 'dolly-in',
      progress,
      clockSec,
      activeEditSkill,
      W,
      H
    );

    const skip2dCameraCrop =
      visualRenderMode === 'paper-art' || visualRenderMode === 'threejs-3d';

    ctx.save();
    if (!skip2dCameraCrop) {
      ctx.translate(W / 2 + cam.tx, H / 2 + cam.ty);
      ctx.rotate(cam.rot);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(-W / 2, -H / 2);
    }

    // 3. Render Visual Layer based on Genre & Visual Render Mode (Moving <video> B-Roll + HD Internet Photos)
    const vid = loadedVideosRef.current[scene.id];
    const img = loadedImagesRef.current[scene.id];
    const secImg = loadedSecondaryImagesRef.current[scene.id];

    const sceneHasRealVideoClip = Boolean(
      vid || scene.clipUrl || (scene.customMediaType === 'video' && scene.customMediaUrl)
    );

    const is3dAnimationProject =
      effectiveGenre === '3d-animation' || effectiveDomain === 'animation-3d';

    const isZodiac12Song3d =
      !sceneHasRealVideoClip &&
      is3dAnimationProject &&
      /12\s*con\s*giáp|mười\s*hai\s*con\s*giáp|tý\s*sửu\s*dần\s*mão|zodiac-3d|con\s*giáp/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.imageUrl || ''} ${scene.speakerId || ''}`
      );

    const isDragonflyRainSong3d =
      !sceneHasRealVideoClip &&
      is3dAnimationProject &&
      !isZodiac12Song3d &&
      /chuồn\s*chuồn|bay\s*thấp|bay\s*cao|dragonfly/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.voiceover || ''}`
      );

    const isSwampFrogPantomime3d =
      !sceneHasRealVideoClip &&
      !img &&
      is3dAnimationProject &&
      !isZodiac12Song3d &&
      !isDragonflyRainSong3d &&
      Boolean(project.pantomimeMode) &&
      /ếch|frog|đầm\s*lầy|swamp|cò|rắn|pantomime/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.headline || ''}`
      );

    const isMotherDuck3dFable =
      !sceneHasRealVideoClip &&
      is3dAnimationProject &&
      !isZodiac12Song3d &&
      !/đánh\s*răng|bàn\s*chải|nha\s*khoa/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.voiceover || ''}`
      ) &&
      /vịt\s*mẹ|đàn\s*vịt|vịt\s*con|lông\s*vàng|hvuA-jg9N7s|vit-me|dan-vit-con/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.speakerId || ''}`
      );

    const isCountryside3dFable =
      !sceneHasRealVideoClip &&
      is3dAnimationProject &&
      !isZodiac12Song3d &&
      !isMotherDuck3dFable &&
      /mất\s*bò|làm\s*chuồng|đàn\s*gà|gà\s*con|đồng\s*quê|chăn\s*trâu|be-ti|bo-vang|dan-ga-con/i.test(
        `${project.title} ${scene.visualPrompt || ''} ${scene.speakerId || ''}`
      );

    const isPaperArtMode = visualRenderMode === 'paper-art';
    const isThreeJs3dMode = visualRenderMode === 'threejs-3d';

    const isNewsOverlayActive =
      !is3dAnimationProject &&
      !isPaperArtMode &&
      (visualRenderMode === 'news-24h' ||
        (visualRenderMode === 'auto-genre' &&
          (effectiveGenre === 'news-broadcast' || effectiveGenre === 'finance-analysis')));

    const allowHardware3dOverlays =
      isHardwareKeynoteProject &&
      (visualRenderMode === 'threejs-3d' || visualRenderMode === 'auto-genre');

    // Chế độ Vẽ Tranh Giấy (Rough.js + Paper-Cut) hoặc Three.js 3D WebGL Stage toàn màn hình
    const useFullThreeJsStage =
      !sceneHasRealVideoClip &&
      (isThreeJs3dMode ||
        isCountryside3dFable ||
        isMotherDuck3dFable ||
        isZodiac12Song3d ||
        isDragonflyRainSong3d ||
        isSwampFrogPantomime3d);

    const drawCoreStageToContext = (
      targetCtx: CanvasRenderingContext2D,
      tW: number,
      tH: number,
      tClock: number,
      tIdx: number,
      tScene: StoryboardScene,
      tElapsed: number,
      tProgress: number,
      inGlTransition: boolean = false
    ) => {
      const tVid = loadedVideosRef.current[tScene.id];
      const tImg = loadedImagesRef.current[tScene.id];
      const tSecImg = loadedSecondaryImagesRef.current[tScene.id];
      const tPrevScene = tIdx > 0 ? scenes[tIdx - 1] : null;
      const tPrevImg = tPrevScene ? loadedImagesRef.current[tPrevScene.id] : null;
      const tSceneHasRealVideo = Boolean(
        tVid || tScene.clipUrl || (tScene.customMediaType === 'video' && tScene.customMediaUrl)
      );

      targetCtx.save();
      if (isPaperArtMode && !tSceneHasRealVideo) {
        renderPaperArtStageToCanvas(targetCtx, tW, tH, {
          clockSec: tClock,
          progress: tProgress,
          sceneIdx: tIdx,
          totalScenes: scenes.length,
          headline: tScene.headline || project.title,
          voiceover: tScene.voiceover || '',
          domain: effectiveDomain,
          subject: extractCleanSubject(project.title),
        });
        targetCtx.restore();
        return;
      }

      if (!tSceneHasRealVideo && isZodiac12Song3d) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedZodiac = threeMod
          ? threeMod.renderZodiac12Pixar3dStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              prevSceneIdx: tIdx > 0 ? tIdx - 1 : -1,
              sceneElapsedSec: tElapsed,
              isSpeaking: isPlayingRef.current || exportScope === 'full',
            })
          : false;
        if (renderedZodiac) {
          targetCtx.restore();
          return;
        }
      }

      if (!tSceneHasRealVideo && !tImg && isSwampFrogPantomime3d) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedSwamp = threeMod
          ? threeMod.renderPixarSwampFrogStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              cameraMotion: tScene.cameraMotion,
              isSpeaking: false,
              viewport: framingVp,
            })
          : false;
        if (renderedSwamp) {
          targetCtx.restore();
          return;
        }
      }

      if (!tSceneHasRealVideo && isDragonflyRainSong3d) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedDragonfly = threeMod
          ? threeMod.renderDragonflyRainSong3dStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              isSpeaking: isPlayingRef.current || exportScope === 'full',
            })
          : false;
        if (renderedDragonfly) {
          targetCtx.restore();
          return;
        }
      }

      if (!tSceneHasRealVideo && isMotherDuck3dFable) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedDuck = threeMod
          ? threeMod.renderMotherDuckAndDucklings3dStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              cameraAngle: tScene.cameraAngle,
              isSpeaking: isPlayingRef.current || exportScope === 'full',
            })
          : false;
        if (renderedDuck) {
          targetCtx.restore();
          return;
        }
      }

      if (!tSceneHasRealVideo && isCountryside3dFable) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedFable = threeMod
          ? threeMod.renderPixarCountrysideStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              speakerId: tScene.speakerId,
              cameraAngle: tScene.cameraAngle,
              isSpeaking: isPlayingRef.current || exportScope === 'full',
            })
          : false;
        if (renderedFable) {
          targetCtx.restore();
          return;
        }
      }

      if (!tSceneHasRealVideo && useFullThreeJsStage) {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const rendered3d = threeMod
          ? threeMod.renderThreeDStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              cameraMotion: tScene.cameraMotion || 'orbit',
              isSpeaking: isPlayingRef.current || exportScope === 'full',
              mode: 'full-stage',
              customGltfAvatar: customGltfAvatarRef.current,
            })
          : false;
        if (rendered3d) {
          targetCtx.restore();
          return;
        }
      }

      const drawn = drawPrimaryMediaBackdrop(
        targetCtx,
        tW,
        tH,
        tProgress,
        tElapsed,
        tVid,
        tImg,
        tPrevImg || undefined,
        tSecImg,
        inGlTransition,
        framingVp
      );

      if (drawn) {
        if (allowHardware3dOverlays && !tSceneHasRealVideo) {
          const isExplodedScene =
            tScene.explodedView === true || tScene.appleMotion3d === 'exploded-chip';
          const isApertureScene =
            tScene.apertureBlades === true || tScene.appleMotion3d === 'aperture-zoom';

          if (isExplodedScene) {
            targetCtx.save();
            targetCtx.fillStyle = 'rgba(3, 7, 18, 0.58)';
            targetCtx.fillRect(0, 0, tW, tH);
            drawAppleExplodedHardwareView(targetCtx, tW, tH, tClock, tProgress);
            targetCtx.restore();
          } else if (isApertureScene) {
            targetCtx.save();
            targetCtx.fillStyle = 'rgba(3, 7, 18, 0.52)';
            targetCtx.fillRect(0, 0, tW, tH);
            drawAppleMechanicalApertureBlades(targetCtx, tW, tH, tClock, tProgress);
            targetCtx.restore();
          } else if (tScene.appleMotion3d && tScene.appleMotion3d !== 'none') {
            drawAppleKeynoteSubtleMotionOverlay(targetCtx, tW, tH, tClock, tProgress, tIdx);
          }
        } else if (is3dAnimationProject && !tSceneHasRealVideo && !project.pantomimeMode) {
          const isInsectCountingStage =
            /côn\s*trùng|cào\s*cào|châu\s*chấu|bọ\s*rùa|đếm\s*số|insect|grasshopper/i.test(
              `${project.title} ${tScene.visualPrompt || ''}`
            );
          if (project.dialogueMode || tScene.speakerId || tScene.cameraAngle) {
            draw3dDialogueCinemaStage(targetCtx, tW, tH, tClock, tIdx, tProgress, tScene);
          } else if (isInsectCountingStage) {
            draw3dAnimationInsectStage(targetCtx, tW, tH, tClock, tIdx, tProgress);
          }
        }
      } else if (is3dAnimationProject) {
        const isInsectCountingStage =
          /côn\s*trùng|cào\s*cào|châu\s*chấu|bọ\s*rùa|đếm\s*số|insect|grasshopper/i.test(
            `${project.title} ${tScene.visualPrompt || ''}`
          );
        if (project.dialogueMode || tScene.speakerId || tScene.cameraAngle) {
          draw3dDialogueCinemaStage(targetCtx, tW, tH, tClock, tIdx, tProgress, tScene);
        } else if (isInsectCountingStage) {
          draw3dAnimationInsectStage(targetCtx, tW, tH, tClock, tIdx, tProgress);
        } else {
          drawCinematicSceneStage(targetCtx, tW, tH, tClock, tIdx, tProgress, tScene);
        }
      } else if (isHardwareKeynoteProject) {
        drawCinematicSceneStage(targetCtx, tW, tH, tClock, tIdx, tProgress, tScene);
      } else {
        const threeMod = threeDStageModuleRef.current;
        if (!threeMod) void ensureThreeDStageModule();
        const renderedFallback3d = threeMod
          ? threeMod.renderThreeDStageToCanvas(targetCtx, tW, tH, {
              clockSec: tClock,
              progress: tProgress,
              sceneIdx: tIdx,
              cameraMotion: tScene.cameraMotion || 'orbit',
              isSpeaking: isPlayingRef.current,
              mode: 'full-stage',
              customGltfAvatar: customGltfAvatarRef.current,
            })
          : false;
        if (!renderedFallback3d) {
          drawEditorialBroadcastStage(targetCtx, tW, tH, tClock, tScene);
        }
      }
      targetCtx.restore();
    };

    // GPU WebGL GL-Transitions giữa phân cảnh (kiểm soát trực tiếp bởi Kho Skills & Prompt)
    const activeCoreRepos = getActiveCoreVideoRepos();
    const glTransitionsEnabled = activeCoreRepos.some((r) => r.id === 'core-gl-transitions');
    const isHardCutTransition = !glTransitionsEnabled || scene.transition?.trim().toLowerCase() === 'cut';
    const transitionDuration = isHardCutTransition ? 0 : activeEditSkill.transitionDurationSec;
    const normalizedHint = normalizeTransitionHint(scene.transition);
    const prevTransitionScene = activeIdx > 0 ? scenes[activeIdx - 1] : null;
    if (
      transitionDuration > 0 &&
      sceneElapsed < transitionDuration &&
      prevTransitionScene &&
      typeof document !== 'undefined'
    ) {
      if (!glFromCanvasRef.current) glFromCanvasRef.current = document.createElement('canvas');
      if (!glToCanvasRef.current) glToCanvasRef.current = document.createElement('canvas');
      const fromC = glFromCanvasRef.current;
      const toC = glToCanvasRef.current;
      const tW = Math.min(1280, W);
      const tH = Math.round((tW * H) / W);
      if (fromC.width !== tW || fromC.height !== tH) {
        fromC.width = tW;
        fromC.height = tH;
        toC.width = tW;
        toC.height = tH;
      }
      const fCtx = fromC.getContext('2d');
      const tCtx = toC.getContext('2d');
      if (fCtx && tCtx) {
        drawCoreStageToContext(
          fCtx,
          tW,
          tH,
          clockSec,
          activeIdx - 1,
          prevTransitionScene,
          Math.max(1, (prevTransitionScene.endSec || 6) - (prevTransitionScene.startSec || 0)),
          0.98,
          true
        );
        drawCoreStageToContext(tCtx, tW, tH, clockSec, activeIdx, scene, sceneElapsed, progress, true);
        ctx.restore(); // thoát transform camera 1 giây để apply shader transition toàn khung chuẩn 1:1
        applyGlSceneTransition(
          ctx,
          fromC,
          toC,
          W,
          H,
          sceneElapsed / transitionDuration,
          pickSceneTransitionPreset(
            activeIdx,
            isPaperArtMode,
            normalizedHint || scene.transition,
            activeEditSkill.transitionPool
          )
        );
        ctx.save();
      } else {
        drawCoreStageToContext(ctx, W, H, clockSec, activeIdx, scene, sceneElapsed, progress, false);
      }
    } else {
      drawCoreStageToContext(ctx, W, H, clockSec, activeIdx, scene, sceneElapsed, progress, false);
    }
    lastGlSceneIdxRef.current = activeIdx;

    const backdropDrawn = Boolean(vid || img || secImg || isPaperArtMode || useFullThreeJsStage);

    // 3.5 Optical 2.5D Cinema Pass (Volumetric God-Rays, Shallow-DOF Bokeh, Directional Motion Streak)
    if (!isPaperArtMode) {
      drawCinematicOpticalPass(ctx, framingVp, {
        clockSec,
        lightingStyle: scene.lightingStyle || 'volumetric',
        cameraMotion: scene.cameraMotion || 'dolly-in',
        isStaticKeyframe: !sceneHasRealVideoClip && !useFullThreeJsStage,
      });
    }

    // Subtle atmospheric bokeh particles over dark cinema frames only (không rắc bụi lên tranh giấy)
    if (!isNewsOverlayActive && !isPaperArtMode) {
      drawAtmosphericParticles(ctx, W, H, clockSec, scene.lightingStyle || 'volumetric');
    }

    ctx.restore();

    if (framingVp.isPillarbox43) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, framingVp.x, H);
      ctx.fillRect(framingVp.x + framingVp.w, 0, W - (framingVp.x + framingVp.w), H);
    }

    // Chỉ phủ bảng đối chứng dữ liệu khi người dùng chủ động bật chế độ Bản Tin + HUD (xóa bỏ tình trạng dán đè Wikimedia xấu xí mặc định)
    if (
      backdropDrawn &&
      isNewsOverlayActive &&
      showBroadcastHud &&
      !is3dAnimationProject &&
      !allowHardware3dOverlays &&
      !isPaperArtMode &&
      !useFullThreeJsStage
    ) {
      drawMultiShotOverlayCards(ctx, W, H, scene, progress, clockSec, vid, img, secImg);
    }

    if (!isPaperArtMode) {
      // 4. Color Grading LUT Overlay
      drawColorGradeLut(ctx, W, H, activeLut);

      // 5. Optical VFX Overlays (Film grain, light leaks, vignette, Apple lens flare)
      drawVfxOverlay(ctx, W, H, clockSec, activeVfx);

      // 6. Subtle Top & Bottom Broadcast Gradient Scrim for 100% Text Readability
      const topScrim = ctx.createLinearGradient(0, 0, 0, H * 0.2);
      topScrim.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      topScrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, W, H * 0.2);

      const botScrim = ctx.createLinearGradient(0, H * 0.72, 0, H);
      botScrim.addColorStop(0, 'rgba(0, 0, 0, 0)');
      botScrim.addColorStop(1, 'rgba(0, 0, 0, 0.68)');
      ctx.fillStyle = botScrim;
      ctx.fillRect(0, H * 0.72, W, H * 0.28);
    }

    // 7. Cinema Letterbox 2.39:1
    if (anamoLetterbox && aspectRatio === '16:9') {
      const barH = H * 0.11;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    }

    // 8. Gói Đồ Họa theo Thể Loại (tắt HUD khi Pantomime Kịch Câm để giữ khung hình điện ảnh thuần túy)
    if (!isPaperArtMode && !project.pantomimeMode) {
      if (isNewsOverlayActive) {
        drawNewsBroadcastPackage(ctx, W, H, scene, activeIdx, scenes.length, progress, clockSec);
        if (showBroadcastHud) {
          drawDynamicContextCalloutCard(
            ctx,
            W,
            H,
            scene,
            activeIdx,
            scenes.length,
            progress,
            clockSec
          );
          drawLiveAudioSpectrumHud(ctx, W, H, clockSec, '#ef4444');
        }
      } else if (showBroadcastHud && !isCountryside3dFable && !isMotherDuck3dFable && !isZodiac12Song3d) {
        drawCinemaHudAndHeadline(ctx, W, H, scene, activeIdx, scenes.length, progress);
        drawDynamicContextCalloutCard(
          ctx,
          W,
          H,
          scene,
          activeIdx,
          scenes.length,
          progress,
          clockSec
        );
        drawLiveAudioSpectrumHud(ctx, W, H, clockSec, '#38bdf8');
      } else if (visualRenderMode !== 'clean-photo') {
        drawAppleMinimalSceneTitle(ctx, W, H, scene, activeIdx, scenes.length, sceneElapsed, sceneDur);
      }
    }

    // 9. Three.js WebGL 3D AI Presenter Lip-Sync Overlay (chỉ hiện PiP khi đang phát B-Roll, tránh trùng nhân vật 3D toàn màn hình)
    if (show3dPresenterHud && !project.pantomimeMode && !is3dAnimationProject && !useFullThreeJsStage && !isPaperArtMode) {
      draw3dAiPresenterOverlay(ctx, W, H, clockSec, scene);
    }

    // 10. Kinetic Typography Subtitles (tắt hoàn toàn trong chế độ Pantomime Kịch Câm)
    if (subtitleStyle !== 'off' && !project.pantomimeMode) {
      drawKineticSubtitles(
        ctx,
        W,
        H,
        scene.voiceover,
        progress,
        subtitleStyle,
        subtitlePosition,
        aspectRatio,
        isNewsOverlayActive
      );
    }

    ctx.restore();
  };

  // Real Video Export with Complete Mixed Stereo Audio & Turbo Speed Multiplier
  const handleExportFullTimelineVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExportingVideo) return;

    const prevSpeed = playbackSpeedRef.current;
    let isCancelled = false;

    try {
      isExportingVideoRef.current = true;
      setIsExportingVideo(true);
      setShowExportModal(true);
      setExportProgress(0);
      setExportStatusText(
        `Đang đo & nạp trước Neural TTS & BGM trộn Stereo (Tốc độ ${exportSpeedMultiplier}x)...`
      );

      // Nạp & đo chính xác toàn bộ giọng đọc Neural TTS + loại bỏ khoảng lặng dư
      setExportProgress(2);
      const measured =
        (await synthRef.current?.preloadAndMeasureScenesVoiceover(scenes, undefined, (done, total) => {
          if (!isCancelled) {
            setExportProgress(2 + Math.min(12, Math.round((done / Math.max(1, total)) * 12)));
          }
        })) || [];
      await new Promise((r) => setTimeout(r, 200));

      const startOffsetSec = exportScope === 'current' ? currentScene.startSec : 0;
      const exportAudioPlan = buildNonOverlappingExportAudioPlan(
        scenes,
        measured,
        activeEditSkill.breathGapSec || 0.24
      );
      const scopedMeasured =
        exportScope === 'current'
          ? exportAudioPlan.items.filter((m) => m.sceneId === currentScene.id)
          : exportAudioPlan.items;

      // Resume synthesizer and start Custom MP3 BGM (or studio ambient soundtrack fallback)
      synthRef.current?.resume();
      await synthRef.current?.startBgmTrack({
        url: project.musicTrack?.customBgmUrl,
        volume: project.musicTrack?.volume ?? 24,
        loop: project.musicTrack?.loop !== false,
        duckingEnabled: project.musicTrack?.duckingEnabled !== false,
        fadeInSec: project.musicTrack?.fadeInSec ?? 0.4,
        offsetSec: startOffsetSec,
        playbackRate: exportSpeedMultiplier,
        bpm: 118,
      });

      const canvasStream = canvas.captureStream(30);
      const audioTrack = synthRef.current?.getAudioStreamTrack();

      const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (audioTrack) {
        combinedTracks.push(audioTrack);
      }

      const combinedStream = new MediaStream(combinedTracks);

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : 'video/webm';

      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 8000000,
        audioBitsPerSecond: 192000,
      });

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (!isCancelled && e.data && e.data.size > 0) chunks.push(e.data);
      };

      const plannedDurSec =
        exportScope === 'current'
          ? Math.max(
              1,
              currentScene.endSec - currentScene.startSec,
              scopedMeasured[0]
                ? scopedMeasured[0].durationSec + (activeEditSkill.breathGapSec || 0.24)
                : 0
            )
          : Math.max(1, totalDuration, exportAudioPlan.totalDurationSec);

      // Lên lịch phát thoại liên tục & lấy đúng mốc kết thúc thực tế để không cắt chữ cuối
      let targetDurationSec = plannedDurSec;
      let actualStartMs = Date.now();

      recorder.onstop = async () => {
        playbackSpeedRef.current = prevSpeed;
        isExportingVideoRef.current = false;
        exportCancelRef.current = null;
        synthRef.current?.stopSceneVoiceover();
        synthRef.current?.stopCinematicSoundtrack();
        synthRef.current?.stopBgmTrack(0.05);
        setIsPlaying(false);

        if (isCancelled) {
          setIsExportingVideo(false);
          setExportProgress(0);
          setExportStatusText('Đã hủy kết xuất video.');
          return;
        }

        const rawBlob = new Blob(chunks, { type: mimeType });
        const recordedDurationMs = Math.max(1000, Date.now() - actualStartMs);
        const safeContainerDurationMs = Math.min(recordedDurationMs, Math.round(targetDurationSec * 1000) + 350);
        // Vá EBML Duration Header để mọi trình phát đọc được tổng thời lượng & tua chính xác
        const blob = await fixWebmDuration(rawBlob, safeContainerDurationMs);
        const url = URL.createObjectURL(blob);
        setIsExportingVideo(false);
        setExportProgress(100);
        setExportStatusText('Xuất bản thành công! Đang tải file về máy...');

        const filename = `${project.code || 'SYNAPES'}_${project.title.slice(0, 24).replace(/\s+/g, '_')}_Master_FHD.webm`;
        (window as unknown as { __SYNAPES_LAST_EXPORT?: Record<string, unknown> }).__SYNAPES_LAST_EXPORT = {
          filename,
          sizeBytes: blob.size,
          mimeType,
          durationSec: targetDurationSec,
          recordedDurationMs,
          resolution: `${canvas.width}x${canvas.height}`,
          completedAt: new Date().toISOString(),
        };

        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);

        setTimeout(() => {
          setShowExportModal(false);
        }, 250);
      };

      // Set playback to start, schedule sample-accurate non-overlapping narration & start recording
      playbackSpeedRef.current = exportSpeedMultiplier;
      seekToTime(startOffsetSec);
      setIsPlaying(true);

      if (!masterAudioUrl && isTtsEnabled && scopedMeasured.length > 0) {
        const schedRes = synthRef.current?.scheduleContinuousExportNarration(
          scopedMeasured,
          exportSpeedMultiplier,
          startOffsetSec
        );
        if (schedRes && schedRes.actualAudioEndSec > 0) {
          targetDurationSec = Math.max(targetDurationSec, schedRes.actualAudioEndSec + 0.35);
        }
      }
      const totalMs = Math.max(1000, Math.round((targetDurationSec * 1000) / exportSpeedMultiplier));

      actualStartMs = Date.now();
      recorder.start(250);

      const startMs = actualStartMs;

      const timer = setInterval(() => {
        if (isCancelled) {
          clearInterval(timer);
          return;
        }
        const elapsed = Date.now() - startMs;
        const pct = Math.min(99, Math.round((elapsed / totalMs) * 100));
        setExportProgress(pct);
        setExportStatusText(
          `Đang tổng hợp khung hình (${exportSpeedMultiplier}x) & lồng tiếng + BGM... (${pct}%)`
        );

        if (elapsed >= totalMs) {
          clearInterval(timer);
          if (recorder.state === 'recording') recorder.stop();
        }
      }, 200);

      exportCancelRef.current = () => {
        isCancelled = true;
        isExportingVideoRef.current = false;
        clearInterval(timer);
        playbackSpeedRef.current = prevSpeed;
        setIsPlaying(false);
        synthRef.current?.stopSceneVoiceover();
        synthRef.current?.stopCinematicSoundtrack();
        synthRef.current?.stopBgmTrack(0.05);
        if (recorder.state === 'recording') {
          recorder.stop();
        }
        setIsExportingVideo(false);
        setExportProgress(0);
        setExportStatusText('Đã hủy kết xuất video.');
      };
    } catch (err) {
      console.error('Export error:', err);
      playbackSpeedRef.current = prevSpeed;
      isExportingVideoRef.current = false;
      exportCancelRef.current = null;
      setIsExportingVideo(false);
      setIsPlaying(false);
      synthRef.current?.stopSceneVoiceover();
      synthRef.current?.stopCinematicSoundtrack();
      synthRef.current?.stopBgmTrack(0.05);
      alert('Không thể xuất video: ' + String(err));
    }
  };

  const buildOfflineExportAudioBuffer = async (
    startOffsetSec: number,
    exportDurSec: number
  ): Promise<AudioBuffer | null> => {
    const OfflineCtx =
      typeof window !== 'undefined'
        ? window.OfflineAudioContext ||
          (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
            .webkitOfflineAudioContext
        : undefined;
    if (!OfflineCtx) return null;

    const sampleRate = 48000;
    const totalSamples = Math.max(4800, Math.ceil(exportDurSec * sampleRate));
    const offlineCtx = new OfflineCtx(2, totalSamples, sampleRate);
    let hasAnyAudioSource = false;

    const copyIntoOfflineCtx = (srcBuf: AudioBuffer): AudioBuffer => {
      const chCount = Math.max(1, srcBuf.numberOfChannels);
      const copied = offlineCtx.createBuffer(chCount, srcBuf.length, srcBuf.sampleRate);
      for (let c = 0; c < chCount; c += 1) {
        copied.getChannelData(c).set(srcBuf.getChannelData(c));
      }
      return copied;
    };

    const decodeAudioFromUrl = async (url: string): Promise<AudioBuffer | null> => {
      if (!url) return null;
      try {
        const res = await fetch(url, {
          credentials: 'include',
          headers: url.startsWith('/api/') ? { ...getAuthHeaders() } : undefined,
        });
        if (!res.ok) return null;
        const ab = await res.arrayBuffer();
        return await offlineCtx.decodeAudioData(ab);
      } catch {
        return null;
      }
    };

    if (masterAudioUrl) {
      const masterBuf = await decodeAudioFromUrl(masterAudioUrl);
      if (masterBuf) {
        const src = offlineCtx.createBufferSource();
        src.buffer = masterBuf;
        const g = offlineCtx.createGain();
        g.gain.value = 1.0;
        src.connect(g);
        g.connect(offlineCtx.destination);
        const offset = Math.min(Math.max(0, startOffsetSec), Math.max(0, masterBuf.duration - 0.05));
        src.start(0, offset, Math.min(exportDurSec, Math.max(0.05, masterBuf.duration - offset)));
        hasAnyAudioSource = true;
      }
    } else if (isTtsEnabled && !project.pantomimeMode && scenes.length > 0) {
      const measured =
        (await synthRef.current?.preloadAndMeasureScenesVoiceover(scenes)) || [];
      const plan = buildNonOverlappingExportAudioPlan(
        scenes,
        measured,
        activeEditSkill.breathGapSec || 0.24
      );
      for (const item of plan.items) {
        const itemEnd = item.startSec + item.durationSec;
        if (itemEnd <= startOffsetSec || item.startSec >= startOffsetSec + exportDurSec) {
          continue;
        }
        const src = offlineCtx.createBufferSource();
        src.buffer = copyIntoOfflineCtx(item.audioBuffer);
        const g = offlineCtx.createGain();
        g.gain.value = 1.0;
        src.connect(g);
        g.connect(offlineCtx.destination);
        const whenSec = Math.max(0, item.startSec - startOffsetSec);
        const offsetSec = Math.max(0, startOffsetSec - item.startSec);
        src.start(whenSec, offsetSec);
        hasAnyAudioSource = true;
      }
    }

    // Mix $0 WebAudio Foley SFX cues per scene into the offline MP4 AAC export track
    for (const sc of scenes) {
      const cues =
        sc.foleyCues && sc.foleyCues.length > 0
          ? sc.foleyCues
          : project.pantomimeMode
            ? inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx)
            : [];
      for (const cue of cues) {
        const absCueSec = sc.startSec + Math.max(0, Number(cue.offsetSec) || 0);
        if (absCueSec < startOffsetSec || absCueSec >= startOffsetSec + exportDurSec) {
          continue;
        }
        const pcm = synthesizeFoleyPcm(cue.type, sampleRate);
        const foleyBuf = offlineCtx.createBuffer(1, pcm.length, sampleRate);
        foleyBuf.copyToChannel(new Float32Array(pcm), 0);
        const fSrc = offlineCtx.createBufferSource();
        fSrc.buffer = foleyBuf;
        const fGain = offlineCtx.createGain();
        fGain.gain.value = Math.max(0.05, Math.min(1, cue.volume ?? 0.78));
        fSrc.connect(fGain);
        fGain.connect(offlineCtx.destination);
        fSrc.start(Math.max(0, absCueSec - startOffsetSec));
        hasAnyAudioSource = true;
      }
    }

    if (project.musicTrack?.customBgmUrl) {
      const bgmBuf = await decodeAudioFromUrl(project.musicTrack.customBgmUrl);
      if (bgmBuf && bgmBuf.duration > 0.05) {
        const bgmSrc = offlineCtx.createBufferSource();
        bgmSrc.buffer = bgmBuf;
        bgmSrc.loop = project.musicTrack.loop !== false;
        const bgmGain = offlineCtx.createGain();
        const baseRatio = normalizeBgmVolumeRatio(project.musicTrack.volume ?? 24);
        bgmGain.gain.value =
          hasAnyAudioSource && project.musicTrack.duckingEnabled !== false
            ? Math.max(0.08, baseRatio * 0.65)
            : baseRatio;
        bgmSrc.connect(bgmGain);
        bgmGain.connect(offlineCtx.destination);
        bgmSrc.start(0, startOffsetSec % bgmBuf.duration);
        hasAnyAudioSource = true;
      }
    }

    // Mix native audio tracks embedded inside AI-generated / uploaded scene video clips (Veo 3, Kling, MMAudio, CogVideoX)
    const clipAudioCache = new Map<string, AudioBuffer | null>();
    for (const sc of scenes) {
      if (sc.endSec <= startOffsetSec || sc.startSec >= startOffsetSec + exportDurSec) continue;
      const rawClipSrc =
        sc.customMediaType === 'video' && sc.customMediaUrl
          ? sc.customMediaUrl
          : sc.clipUrl || '';
      const trimmedSrc = String(rawClipSrc || '').trim();
      if (!trimmedSrc || (!/^(blob:|data:|https:\/\/|\/api\/)/i.test(trimmedSrc))) continue;
      const fetchSrc =
        /^https:\/\//i.test(trimmedSrc) && !trimmedSrc.startsWith(window.location.origin)
          ? `/api/video-proxy?url=${encodeURIComponent(trimmedSrc)}`
          : trimmedSrc;
      let clipAudioBuf = clipAudioCache.get(fetchSrc);
      if (clipAudioBuf === undefined) {
        clipAudioBuf = await decodeAudioFromUrl(fetchSrc);
        clipAudioCache.set(fetchSrc, clipAudioBuf);
      }
      if (clipAudioBuf && clipAudioBuf.duration > 0.05) {
        const clipSrcNode = offlineCtx.createBufferSource();
        clipSrcNode.buffer = copyIntoOfflineCtx(clipAudioBuf);
        const clipGain = offlineCtx.createGain();
        clipGain.gain.value = 0.85;
        clipSrcNode.connect(clipGain);
        clipGain.connect(offlineCtx.destination);
        const trimOffset = Math.max(0, Number(sc.trimStartSec) || 0);
        const whenSec = Math.max(0, sc.startSec - startOffsetSec);
        const elapsedPastStart = Math.max(0, startOffsetSec - sc.startSec);
        const startPos = (trimOffset + elapsedPastStart) % clipAudioBuf.duration;
        const playDur = Math.min(
          Math.max(0.05, sc.endSec - Math.max(sc.startSec, startOffsetSec)),
          Math.max(0.05, clipAudioBuf.duration - startPos)
        );
        clipSrcNode.start(whenSec, startPos, playDur);
        hasAnyAudioSource = true;
      }
    }

    if (!hasAnyAudioSource) return null;
    try {
      return await offlineCtx.startRendering();
    } catch {
      return null;
    }
  };

  const exportWebCodecsMp4Core = async (options?: {
    skipDownload?: boolean;
    forceFullProject?: boolean;
    showPlayerModal?: boolean;
    onProgress?: (pct: number, msg: string) => void;
  }): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas || isExportingVideoRef.current) return null;
    if (!isWebCodecsExportSupported()) {
      if (!options?.skipDownload) {
        alert('Trình duyệt hiện tại chưa bật WebCodecs VideoEncoder. Vui lòng chọn "Bắt Đầu Xuất Video" (WebM) hoặc dùng Chrome/Edge bản mới.');
      }
      return null;
    }
    const prevSpeed = playbackSpeedRef.current;
    const prevPlaying = isPlayingRef.current;
    let isCancelled = false;
    exportCancelRef.current = () => {
      isCancelled = true;
    };
    try {
      isExportingVideoRef.current = true;
      setIsExportingVideo(true);
      if (options?.showPlayerModal !== false) {
        setShowExportModal(true);
      }
      setIsPlaying(false);
      setExportProgress(2);
      const initMsg = 'Đang trộn Audio Stereo (Giọng đọc + BGM) cho MP4 WebCodecs...';
      setExportStatusText(initMsg);
      options?.onProgress?.(2, initMsg);

      const useFull = options?.forceFullProject === true || exportScope !== 'current';
      const startOffsetSec = useFull ? 0 : currentScene.startSec;
      const exportDurSec = useFull
        ? Math.max(2, totalDuration)
        : Math.max(2, currentScene.endSec - currentScene.startSec);

      const mixedAudioBuffer = await buildOfflineExportAudioBuffer(startOffsetSec, exportDurSec);
      if (isCancelled) throw new Error('Đã hủy kết xuất MP4.');

      const safeFilename = `${project.code || 'SYNAPES'}_${project.title.slice(0, 24).replace(/\s+/g, '_')}_WebCodecs.mp4`;
      const result = await exportCanvasWithMediabunnyMp4({
        canvas,
        durationSec: exportDurSec,
        fps: 24,
        audioBuffer: mixedAudioBuffer,
        filename: safeFilename,
        preferFileSystemPicker: exportDurSec > 90,
        onRenderFrame: async (_frameIdx, tsSec) => {
          if (isCancelled) throw new Error('Đã hủy kết xuất MP4.');
          const timelineTime = Math.min(totalDuration, startOffsetSec + tsSec);
          const scIdx = scenes.findIndex(
            (s) => timelineTime >= s.startSec && timelineTime < s.endSec
          );
          const activeSc =
            scenes[
              scIdx !== -1
                ? scIdx
                : timelineTime >= totalDuration
                  ? Math.max(0, scenes.length - 1)
                  : 0
            ];
          if (activeSc) {
            const activeVid = loadedVideosRef.current[activeSc.id];
            if (activeVid && activeVid.readyState >= 1) {
              const dur =
                activeVid.duration && isFinite(activeVid.duration) && activeVid.duration > 0.1
                  ? activeVid.duration
                  : 5;
              const targetVidSec = resolveTrimmedVideoTime(
                Math.max(0, timelineTime - activeSc.startSec),
                dur,
                activeSc.trimStartSec,
                activeSc.trimEndSec,
                activeSc.playbackRate
              );
              if (!activeVid.paused) {
                try {
                  activeVid.pause();
                } catch {
                  /* ignore pause error */
                }
              }
              if (Math.abs(activeVid.currentTime - targetVidSec) > 0.02) {
                await new Promise<void>((resolve) => {
                  let done = false;
                  const finish = () => {
                    if (done) return;
                    done = true;
                    activeVid.removeEventListener('seeked', finish);
                    resolve();
                  };
                  activeVid.addEventListener('seeked', finish, { once: true });
                  setTimeout(finish, 180);
                  try {
                    activeVid.currentTime = targetVidSec;
                  } catch {
                    finish();
                  }
                });
              }
            }
          }
          currentTimeRef.current = timelineTime;
          drawCinemaCanvasRef.current(tsSec, timelineTime);
        },
        onProgress: (pct, msg) => {
          if (!isCancelled) {
            setExportProgress(pct);
            setExportStatusText(msg);
            options?.onProgress?.(pct, msg);
          }
        },
      });

      const sizeMbText = (result.byteLength / (1024 * 1024)).toFixed(2);
      if (result.blob) {
        const activeUser = getActiveSession();
        if (activeUser?.code && project?.id) {
          await saveProjectVideoBlobToIdb(activeUser.code, project.id, result.blob).catch(() => {});
        }
        const url = URL.createObjectURL(result.blob);
        (window as unknown as { __SYNAPES_LAST_EXPORT?: Record<string, unknown> }).__SYNAPES_LAST_EXPORT = {
          filename: safeFilename,
          sizeBytes: result.blob.size,
          durationMs: Math.round(exportDurSec * 1000),
          mimeType: 'video/mp4',
          url,
          completedAt: new Date().toISOString(),
        };
        onUpdateProject?.({ ...project, videoUrl: url });

        if (!options?.skipDownload) {
          const a = document.createElement('a');
          a.href = url;
          a.download = safeFilename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      }
      setExportProgress(100);
      setExportStatusText(`Xuất MP4 thành công (${sizeMbText} MB)!`);
      if (options?.showPlayerModal !== false) {
        setTimeout(() => setShowExportModal(false), 300);
      }
      return result.blob || null;
    } catch (err) {
      setExportStatusText('Lỗi xuất MP4 WebCodecs: ' + String((err as Error)?.message || err));
      return null;
    } finally {
      playbackSpeedRef.current = prevSpeed;
      isExportingVideoRef.current = false;
      exportCancelRef.current = null;
      setIsExportingVideo(false);
      if (prevPlaying) setIsPlaying(true);
    }
  };

  useEffect(() => {
    exportMp4ForPublishRef.current = (onProgress?: (pct: number, msg: string) => void) =>
      exportWebCodecsMp4Core({
        skipDownload: true,
        forceFullProject: true,
        showPlayerModal: false,
        onProgress,
      });
    exportMp4DownloadRef.current = () =>
      exportWebCodecsMp4Core({
        skipDownload: false,
        forceFullProject: true,
        showPlayerModal: true,
      });
  });

  const handleExportWebCodecsMp4 = async () => {
    await exportWebCodecsMp4Core({ skipDownload: false, showPlayerModal: true });
  };

  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => { });
    } else {
      document.exitFullscreen().catch(() => { });
    }
  };

  useEffect(() => {
    drawCinemaCanvasRef.current = drawCinemaCanvas;
    hotkeyHandlersRef.current = {
      handleToggleFullscreen,
      handleSnapshot4K,
      handleSplitScene,
      handleDuplicateScene,
      jumpScene,
    };
  });

  return (
    <div className="space-y-2 select-none" ref={containerRef}>
      {/* 1. NLE STUDIO EDITING TOOLBAR RIBBON */}
      <div className="p-2.5 sm:px-3.5 sm:py-2.5 rounded-2xl bg-[#161615] text-zinc-100 flex flex-wrap items-center justify-between gap-2.5 text-xs shadow-lg border border-white/[0.08]">
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Primary Studio Group */}
          <button
            type="button"
            onClick={onOpenVoiceStudio}
            className="px-3 py-1.5 rounded-xl bg-zinc-800/95 hover:bg-zinc-700 text-zinc-100 font-semibold flex items-center gap-1.5 transition cursor-pointer border border-white/10"
            title="Mở phòng thu lồng tiếng toàn video (Phím tắt: V)"
          >
            <Mic className="w-3.5 h-3.5 text-emerald-400" />
            <span>Phòng Thu Giọng</span>
          </button>

          {/* Edit Skill Preset Selector */}
          <div
            className="flex items-center gap-1.5 bg-zinc-900/90 border border-white/10 rounded-xl px-2.5 py-1.5"
            title={`Phong cách dựng phim NLE đang chạy: ${activeEditSkill.name} (${activeEditSkill.referenceRepo})`}
          >
            <Wand2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              data-testid="edit-skill-select"
              value={editSkillOverride}
              onChange={(e) => handleSelectEditSkill(e.target.value as EditSkillPresetId | 'auto')}
              className="bg-transparent text-[11px] font-medium text-zinc-100 focus:outline-none cursor-pointer pr-1"
            >
              <option value="auto" className="bg-zinc-900 text-zinc-100">
                Skill: Tự động ({activeEditSkill.shortLabel})
              </option>
              {EDIT_SKILL_LIST.map((sk) => (
                <option key={sk.id} value={sk.id} className="bg-zinc-900 text-zinc-100">
                  Skill: {sk.shortLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="h-5 w-px bg-white/10 hidden sm:block mx-0.5" />

          {/* Creative Editing Tools */}
          <button
            type="button"
            data-testid="open-transitions-btn"
            onClick={() => setShowTransitionModal(true)}
            className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 font-medium flex items-center gap-1.5 transition cursor-pointer border border-white/[0.08]"
            title="Chọn 16 hiệu ứng chuyển cảnh GPU GLSL (GL-Transitions) cho từng cảnh hoặc toàn bộ video"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Chuyển cảnh</span>
          </button>

          <button
            type="button"
            data-testid="open-lut-modal-btn"
            onClick={() => setShowLutPaletteModal(true)}
            className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 font-medium flex items-center gap-1.5 transition cursor-pointer border border-white/[0.08]"
            title="Chỉnh màu điện ảnh (LUT) & Hiệu ứng quang học (VFX)"
          >
            <Palette className="w-3.5 h-3.5 text-amber-300" />
            <span>Màu &amp; VFX</span>
          </button>

          <button
            type="button"
            data-testid="sync-voice-timeline-btn"
            onClick={handleAutoSyncVoiceTimeline}
            disabled={isSyncingVoiceTimeline}
            className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 disabled:opacity-60 text-zinc-200 font-medium flex items-center gap-1.5 transition cursor-pointer border border-white/[0.08]"
            title="Đo độ dài giọng Neural TTS thực tế từng cảnh và căn lại timeline khớp 1:1, tránh bị cắt mất chữ"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isSyncingVoiceTimeline ? 'animate-spin' : ''}`} />
            <span>{isSyncingVoiceTimeline ? 'Đang khớp...' : 'Đồng bộ Giọng'}</span>
          </button>

          <button
            type="button"
            data-testid="open-bgm-modal-btn"
            onClick={() => setShowBgmQuickModal(true)}
            className={`px-2.5 py-1.5 rounded-xl font-medium flex items-center gap-1.5 transition cursor-pointer border ${
              project.musicTrack?.customBgmUrl
                ? 'bg-emerald-950/90 hover:bg-emerald-900 text-emerald-200 border-emerald-500/35'
                : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border-white/[0.08]'
            }`}
            title="Tải file nhạc nền MP3/WAV riêng, chỉnh âm lượng & bật Auto-Ducking"
          >
            <Music className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {project.musicTrack?.customBgmUrl
                ? `BGM (${Math.round(normalizeBgmVolumeRatio(project.musicTrack.volume) * 100)}%)`
                : 'Nhạc Nền'}
            </span>
          </button>

          {/* Hidden BGM file input */}
          <input
            ref={bgmFileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac"
            className="hidden"
            onChange={(e) => {
              handleBgmFileSelected(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {/* Video Stitcher Button (Ghép Nối Video > 2 phút) */}
          {onOpenStitcherStudio && (
            <button
              type="button"
              onClick={onOpenStitcherStudio}
              className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 font-medium flex items-center gap-1.5 transition cursor-pointer border border-white/[0.08]"
              title="Ghép nối nhiều đoạn video (mỗi đoạn tối đa 2 phút) thành video dài 5–10 phút liền mạch"
            >
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>Ghép Nối</span>
            </button>
          )}

          {voiceSyncNotice && (
            <span className="px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/35 text-emerald-300 text-[10.5px] font-mono">
              {voiceSyncNotice}
            </span>
          )}
        </div>

        {/* Right Tools: Media Telemetry + Export Video */}
        <div className="flex items-center gap-2 flex-wrap ml-auto">
          <div
            data-testid="player-media-telemetry"
            className="px-2.5 py-1.5 rounded-xl bg-zinc-900/90 border border-white/[0.08] text-[10.5px] font-mono text-zinc-300 flex items-center gap-2"
            title="Tình trạng luồng Video B-Roll & Ảnh HD trực tuyến đã nạp"
          >
            <span className={`w-1.5 h-1.5 rounded-full ${loadedVideosCount > 0 ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span>{scenes.length} cảnh</span>
            <span className="text-zinc-600">•</span>
            <span className="text-emerald-300">{loadedVideosCount}/{scenes.length} B-Roll</span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-300">{loadedCount}/{scenes.length} Ảnh HD</span>
          </div>

          {/* Export Video Master Button */}
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-sm"
            title="Xuất file Video thực tế (.webm full âm thanh)"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất Video (HD)</span>
          </button>
        </div>
      </div>

      {/* 2. MAIN VIDEO VIEWPORT (HTML5 Canvas 60fps) */}
      <div
        className={`w-full mx-auto bg-zinc-950 rounded-2xl overflow-hidden relative border border-black/20 shadow-2xl flex items-center justify-center ${aspectRatio === '16:9'
          ? 'aspect-video'
          : aspectRatio === '4:5'
            ? 'aspect-[4/5] max-h-[540px]'
            : 'aspect-[9/16] max-h-[520px]'
          }`}
      >
        <canvas
          ref={canvasRef}
          width={aspectRatio === '16:9' ? 1920 : 1080}
          height={aspectRatio === '16:9' ? 1080 : aspectRatio === '4:5' ? 1350 : 1920}
          className="w-full h-full object-contain cursor-pointer"
          onClick={() => setIsPlaying((p) => !p)}
        />

        {/* Big tactile Play button when paused (no blur so paused canvas & PiP charts stay razor-sharp) */}
        {!isPlaying && (
          <div
            className="absolute inset-0 bg-black/10 flex items-center justify-center cursor-pointer"
            onClick={() => setIsPlaying(true)}
          >
            <div className="w-14 h-14 rounded-full bg-white/90 text-zinc-900 flex items-center justify-center shadow-xl transition hover:scale-110 active:scale-95">
              <Play className="w-6 h-6 ml-0.5 fill-zinc-900 text-zinc-900" />
            </div>
          </div>
        )}
      </div>

      {/* 3. MULTI-SCENE TIMELINE SCRUBBER & TRANSPORT CONTROLS */}
      <div className="p-3 rounded-xl bg-zinc-900 text-white space-y-2 border border-white/10 shadow-md">
        {/* Scrubber Bar with Scene Segments */}
        <div className="relative w-full h-4 bg-zinc-800 rounded-full overflow-hidden cursor-pointer flex items-center">
          {/* Scene boundaries indicators */}
          {scenes.map((s, idx) => {
            const leftPct = (s.startSec / totalDuration) * 100;
            const widthPct = ((s.endSec - s.startSec) / totalDuration) * 100;
            const isCurrent = currentSceneIndex === idx;
            return (
              <div
                key={s.id}
                onClick={(e) => {
                  e.stopPropagation();
                  seekToTime(s.startSec + 0.08);
                  onSelectScene?.(s.id);
                }}
                className={`absolute top-0 bottom-0 border-r border-zinc-950 transition ${isCurrent ? 'bg-indigo-600/35' : 'bg-transparent hover:bg-white/10'
                  }`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={`Cảnh ${s.sceneNumber}: ${s.headline || s.timeRange}`}
              />
            );
          })}

          {/* Progress fill */}
          <div
            ref={progressFillRef}
            className="h-full bg-indigo-500 pointer-events-none"
            style={{ width: `${(currentTime / totalDuration) * 100}%` }}
          />

          {/* Playhead thumb */}
          <div
            ref={playheadThumbRef}
            className="absolute top-0 bottom-0 w-2 bg-white rounded-full shadow-md pointer-events-none -ml-1"
            style={{ left: `${(currentTime / totalDuration) * 100}%` }}
          />

          {/* Direct click input */}
          <input
            ref={scrubberInputRef}
            type="range"
            min="0"
            max={totalDuration}
            step="0.05"
            defaultValue={currentTime}
            onChange={(e) => seekToTime(parseFloat(e.target.value))}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
          />
        </div>

        {/* Transport Buttons & Secondary Options */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
          {/* Left Transport controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => jumpScene(-1)}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
              title="Về phân cảnh trước (Shift + ←)"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="px-3 py-1.5 rounded-lg bg-white text-zinc-900 font-bold flex items-center gap-1.5 hover:bg-zinc-200 transition cursor-pointer shadow-sm"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-zinc-900" /> : <Play className="w-4 h-4 fill-zinc-900" />}
              <span>{isPlaying ? 'Tạm Dừng' : 'Phát Tiếp'}</span>
            </button>

            <button
              type="button"
              onClick={() => jumpScene(1)}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
              title="Sang phân cảnh kế tiếp (Shift + →)"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            {/* Time readout */}
            <div className="font-mono text-zinc-300 text-xs px-2 py-1 bg-zinc-800 rounded-md">
              <span ref={timeReadoutRef} className="text-white font-bold">{formatTime(currentTime)}</span> / {formatTime(totalDuration)}
            </div>

            {/* Speed selector */}
            <div className="flex items-center bg-zinc-800 rounded-md p-0.5 text-[10px] font-mono">
              {[1.0, 1.25, 1.5].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setPlaybackSpeed(sp)}
                  className={`px-1.5 py-0.5 rounded cursor-pointer ${playbackSpeed === sp ? 'bg-indigo-600 text-white font-bold' : 'text-zinc-400 hover:text-white'
                    }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          {/* Right controls: Subtitle Style, Letterbox, Audio Mute, Fullscreen */}
          <div className="flex items-center gap-2">
            {/* Subtitle Style Switcher */}
            <div className="flex items-center gap-1 bg-zinc-800 rounded-lg p-1 text-[11px]">
              <Subtitles className="w-3.5 h-3.5 text-zinc-400 ml-1" />
              {(['apple-minimal', 'netflix', 'hormozi', 'capcut', 'off'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setSubtitleStyle(style)}
                  className={`px-2 py-0.5 rounded capitalize transition cursor-pointer ${subtitleStyle === style ? 'bg-zinc-950 text-white font-semibold shadow-xs' : 'text-zinc-400 hover:text-white'
                    }`}
                >
                  {style === 'apple-minimal' ? 'Apple' : style}
                </button>
              ))}
            </div>

            {/* Subtitle Position */}
            <button
              type="button"
              onClick={() =>
                setSubtitlePosition((p) => (p === 'bottom' ? 'center' : p === 'center' ? 'top' : 'bottom'))
              }
              className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-mono capitalize transition cursor-pointer"
              title="Đổi vị trí phụ đề: Dưới / Giữa / Trên"
            >
              Vị trí: {subtitlePosition}
            </button>

            {/* Letterbox 2.39:1 toggle */}
            {aspectRatio === '16:9' && (
              <button
                type="button"
                onClick={() => setAnamoLetterbox((b) => !b)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono transition cursor-pointer ${anamoLetterbox ? 'bg-indigo-600 text-white font-bold' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                title="Bật/Tắt vạch đen điện ảnh 2.39:1"
              >
                2.39:1
              </button>
            )}

            {/* Audio Mute toggle */}
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              className={`p-1.5 rounded-lg transition cursor-pointer ${isMuted ? 'bg-rose-950 text-rose-300' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white'
                }`}
              title={isMuted ? 'Bật tiếng (Phím M)' : 'Tắt tiếng (Phím M)'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Fullscreen */}
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition cursor-pointer"
              title="Toàn màn hình (Phím F)"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 4. MODAL BỘ LỌC MÀU & HIỆU ỨNG (COLOR GRADE & VFX) */}
      {showLutPaletteModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
          onClick={(e) => e.target === e.currentTarget && setShowLutPaletteModal(false)}
        >
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-black/10 overflow-hidden flex flex-col p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-indigo-600" />
                <h3 className="font-bold text-zinc-950 text-sm">Bộ Lọc Màu & Hiệu Ứng Điện Ảnh</h3>
              </div>
              <button
                onClick={() => setShowLutPaletteModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-zinc-800 block mb-1.5">Màu Sắc Điện Ảnh (Color Grade LUT):</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'apple-keynote', name: 'Apple Keynote Master', desc: 'Đen sâu thẳm Obsidian & Ánh titan viền' },
                    { id: 'teal-orange', name: 'Teal & Orange (Hollywood)', desc: 'Điểm nhấn xanh ngọc & cam ấm' },
                    { id: 'cyberpunk', name: 'Cyberpunk Neon', desc: 'Sắc tím hồng neon & cyan tương phản' },
                    { id: 'studio-clean', name: 'Apple Studio Clean', desc: 'Trong trẻo, tối giản, ánh sáng trung tính' },
                    { id: 'vintage-film', name: 'Vintage 35mm Film', desc: 'Ấm áp hoài cổ, dải màu vàng nắng' },
                    { id: 'monochrome', name: 'Monochrome Noir', desc: 'Đen trắng điện ảnh sâu lắng' },
                    { id: 'none', name: 'Nguyên Bản (No LUT)', desc: 'Giữ nguyên màu sắc gốc của ảnh' },
                  ].map((lut) => (
                    <button
                      key={lut.id}
                      type="button"
                      onClick={() => setActiveLut(lut.id as ColorGradeLut)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${activeLut === lut.id
                          ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/20'
                          : 'bg-zinc-50 border-black/[0.06] hover:bg-zinc-100'
                        }`}
                    >
                      <div className="font-bold text-zinc-900">{lut.name}</div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">{lut.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-black/[0.06]">
                <label className="font-semibold text-zinc-800 block mb-1.5">Hiệu Ứng Quang Học (Optical VFX):</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'apple-lens-flare', name: 'Apple Anamorphic Flare', desc: 'Vệt sáng xanh pha lê lướt ngang kính' },
                    { id: 'film-grain', name: 'Hạt Phim 35mm (Film Grain)', desc: 'Chuyển động hạt phim cổ điển 60fps' },
                    { id: 'light-leak', name: 'Vệt Sáng (Anamorphic Streak)', desc: 'Vệt sáng quét ngang ống kính' },
                    { id: 'vignette', name: 'Vignette Quang Học', desc: 'Góc tối điện ảnh làm nổi bật chủ thể' },
                    { id: 'none', name: 'Tắt VFX', desc: 'Không áp dụng lớp phủ hiệu ứng' },
                  ].map((fx) => (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => setActiveVfx(fx.id as VfxOverlayType)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${activeVfx === fx.id
                          ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/20'
                          : 'bg-zinc-50 border-black/[0.06] hover:bg-zinc-100'
                        }`}
                    >
                      <div className="font-bold text-zinc-900">{fx.name}</div>
                      <div className="text-[10px] text-zinc-500 mt-0.5">{fx.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-black/[0.08] flex justify-end">
              <button
                type="button"
                onClick={() => setShowLutPaletteModal(false)}
                className="px-4 py-2 bg-zinc-900 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Hoàn Tất
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL XUẤT VIDEO (FULL AUDIO & STEREO MIXING EXPORT) */}
      {showExportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-200"
          onClick={(e) => !isExportingVideo && e.target === e.currentTarget && setShowExportModal(false)}
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-black/10 overflow-hidden flex flex-col p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <FileVideo className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-zinc-950 text-sm">Xuất Video Đầy Đủ Âm Thanh & Phụ Đề</h3>
              </div>
              {!isExportingVideo && (
                <button
                  onClick={() => setShowExportModal(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {!isExportingVideo ? (
              <div className="space-y-3.5 text-xs">
                <p className="text-zinc-600 leading-relaxed">
                  Hệ thống sẽ ghi hình trực tiếp toàn bộ dòng khung hình 60fps kèm <strong>3 luồng âm thanh Stereo</strong> (Nhạc nền BGM + Lồng tiếng Voiceover AI + Hiệu ứng SFX chuyển cảnh).
                </p>

                <div className="p-3 rounded-xl bg-zinc-50 border border-black/[0.06] space-y-2">
                  <div className="font-semibold text-zinc-800">Chọn phạm vi xuất:</div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'full'}
                      onChange={() => setExportScope('full')}
                      className="text-zinc-900 focus:ring-0"
                    />
                    <span className="text-zinc-900 font-medium">
                      Toàn bộ dự án ({scenes.length} phân cảnh • {formatTime(totalDuration)})
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'current'}
                      onChange={() => setExportScope('current')}
                      className="text-zinc-900 focus:ring-0"
                    />
                    <span className="text-zinc-900 font-medium">
                      Chỉ cảnh hiện tại (Cảnh {currentSceneIndex + 1} • {currentScene.endSec - currentScene.startSec}s)
                    </span>
                  </label>
                </div>

                {/* Chọn tốc độ kết xuất */}
                <div className="p-3 rounded-xl bg-zinc-50 border border-black/[0.06] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-800">Tốc độ kết xuất Video:</span>
                    <span className="text-[10.5px] font-mono text-emerald-700 font-semibold">
                      Ước tính ~{Math.max(1, Math.round((exportScope === 'current' ? Math.max(1, currentScene.endSec - currentScene.startSec) : Math.max(1, totalDuration)) / exportSpeedMultiplier))}s
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { val: 1 as const, label: '1x Chuẩn' },
                        { val: 2 as const, label: '2x Nhanh' },
                        { val: 4 as const, label: '4x Siêu tốc' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setExportSpeedMultiplier(opt.val)}
                        className={`px-2 py-1.5 rounded-lg text-[10.5px] font-semibold border transition cursor-pointer ${
                          exportSpeedMultiplier === opt.val
                            ? 'bg-zinc-900 text-white border-zinc-950 shadow-2xs'
                            : 'bg-white text-zinc-700 border-black/[0.08] hover:border-black/[0.2]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono">
                  <span>Định dạng: MP4 (H.264) / WebM (VP9 HD)</span>
                  <span>Âm thanh: Stereo 48kHz</span>
                </div>

                <div className="pt-2 flex flex-wrap justify-end gap-2 border-t border-black/[0.06]">
                  <button
                    type="button"
                    onClick={() => setShowExportModal(false)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-100 text-zinc-600 hover:text-zinc-900 font-medium transition cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleExportWebCodecsMp4}
                    className="px-3.5 py-2 bg-zinc-900 hover:bg-black text-white rounded-lg font-bold flex items-center gap-1.5 transition cursor-pointer shadow-md"
                    title="Kết xuất trực tiếp sang tệp MP4 H.264 bằng WebCodecs"
                    data-testid="btn-export-webcodecs-mp4"
                  >
                    <Download className="w-4 h-4 text-sky-400" />
                    <span>Xuất MP4 (WebCodecs)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportFullTimelineVideo}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold flex items-center gap-1.5 transition cursor-pointer shadow-md"
                  >
                    <Download className="w-4 h-4" />
                    <span>Bắt Đầu Xuất Video (WebM)</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 py-2 text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center animate-spin">
                  <RefreshCw className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-zinc-900 text-sm">Đang Kết Xuất Master Video...</h4>
                  <p className="text-zinc-500 text-xs font-mono mt-1">{exportStatusText}</p>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-zinc-100 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
                <div className="font-mono text-zinc-400 text-xs">{exportProgress}% hoàn tất</div>

                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={() => exportCancelRef.current?.()}
                    className="px-3.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold transition cursor-pointer"
                  >
                    Hủy kết xuất
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. MODAL KHO ẢNH THỰC TẾ INTERNET (REAL INTERNET IMAGE SEARCH & PROXY) */}
      {showInternetImageModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
          onClick={(e) => e.target === e.currentTarget && setShowInternetImageModal(false)}
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-black/10 overflow-hidden flex flex-col p-5 space-y-4 max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <div>
                  <h3 className="font-bold text-zinc-950 text-sm">
                    Kho Dữ Liệu Hình Ảnh Thực Tế Trên Internet (CORS-Safe HD Proxy)
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Đang chọn ảnh cho: <strong>Cảnh {currentSceneIndex + 1} ({currentScene?.headline})</strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowInternetImageModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={internetSearchQuery}
                  onChange={(e) => setInternetSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearchInternetImages(internetSearchQuery)}
                  placeholder="Nhập từ khóa tìm ảnh thực tế (VD: Tàu sân bay Mỹ Trung Đông, Giá vàng thế giới, Vũ trụ James Webb...)"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-black/15 focus:outline-none focus:border-zinc-900 text-zinc-900"
                />
              </div>
              <button
                type="button"
                onClick={() => handleSearchInternetImages(internetSearchQuery)}
                disabled={isSearchingInternet}
                className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer transition"
              >
                {isSearchingInternet ? 'Đang tìm...' : 'Tìm Trên Internet'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 overflow-y-auto pr-1 max-h-[420px]">
              {internetImages.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleApplyInternetImageToScene(item.proxyUrl)}
                  className="group rounded-xl overflow-hidden border border-black/10 hover:border-sky-500 bg-zinc-950 cursor-pointer transition flex flex-col shadow-xs"
                >
                  <div className="aspect-video w-full overflow-hidden bg-zinc-900 relative">
                    <img
                      src={item.proxyUrl}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-black/75 text-white text-[9px] font-mono">
                      Áp dụng ngay
                    </span>
                  </div>
                  <div className="p-2 bg-white">
                    <div className="text-[11px] font-bold text-zinc-900 line-clamp-1">{item.title}</div>
                    <div className="text-[9px] text-zinc-500 mt-0.5">{item.source}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. MODAL 16 CHUYỂN CẢNH GPU GL-TRANSITIONS */}
      {showTransitionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
          onClick={(e) => e.target === e.currentTarget && setShowTransitionModal(false)}
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-black/10 overflow-hidden flex flex-col p-5 space-y-4 max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-sky-600" />
                <div>
                  <h3 className="font-bold text-zinc-950 text-sm">
                    16 Hiệu Ứng Chuyển Cảnh GPU (GLSL Shader • GL-Transitions)
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Đang chọn cho: <strong>Cảnh {currentSceneIndex + 1}/{scenes.length}</strong> • Hiện tại:{' '}
                    <span className="font-mono text-sky-700">{currentScene?.transition || 'Auto theo Edit Skill'}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTransitionModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto pr-1 max-h-[380px]">
              {TRANSITION_PRESET_CATALOG.map((preset) => {
                const isActive = currentScene?.transition === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`p-3 rounded-xl border transition flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-500/20'
                        : 'bg-zinc-50/70 border-black/[0.07] hover:bg-zinc-100/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs text-zinc-900">{preset.label}</div>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-black/[0.08] text-[9px] font-mono text-zinc-600">
                        {preset.category}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500">
                      Shader: {preset.id} • Fallback: {preset.fallbackStyle}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleApplySceneTransition(preset.id, false)}
                        className="flex-1 py-1 px-2 rounded-lg bg-zinc-900 hover:bg-sky-600 text-white text-[10.5px] font-semibold transition cursor-pointer"
                      >
                        Cảnh này
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplySceneTransition(preset.id, true)}
                        className="flex-1 py-1 px-2 rounded-lg bg-white hover:bg-zinc-100 text-zinc-800 border border-black/15 text-[10.5px] font-semibold transition cursor-pointer"
                      >
                        Toàn video
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="p-3 rounded-xl border bg-zinc-50/70 border-black/[0.07] flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-xs text-zinc-900">Hard Cut (Cắt Thẳng Nhanh)</div>
                  <span className="px-1.5 py-0.5 rounded bg-white border border-black/[0.08] text-[9px] font-mono text-zinc-600">
                    Nhịp nhanh
                  </span>
                </div>
                <div className="text-[10px] font-mono text-zinc-500">Chuyển thẳng 0ms không hiệu ứng chồng hình</div>
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleApplySceneTransition('cut', false)}
                    className="flex-1 py-1 px-2 rounded-lg bg-zinc-900 hover:bg-sky-600 text-white text-[10.5px] font-semibold transition cursor-pointer"
                  >
                    Cảnh này
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplySceneTransition('cut', true)}
                    className="flex-1 py-1 px-2 rounded-lg bg-white hover:bg-zinc-100 text-zinc-800 border border-black/15 text-[10.5px] font-semibold transition cursor-pointer"
                  >
                    Toàn video
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 8. MODAL NHẠC NỀN MP3 / WAV & AUTO-DUCKING TRỰC TIẾP TRONG TRÌNH PHÁT */}
      {showBgmQuickModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
          onClick={(e) => e.target === e.currentTarget && setShowBgmQuickModal(false)}
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-black/10 overflow-hidden flex flex-col p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-black/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-zinc-950 text-sm">Quản Lý Nhạc Nền Video (MP3/WAV)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBgmQuickModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-zinc-50 border border-black/[0.06] space-y-1">
              <div className="text-xs font-bold text-zinc-900">
                {project.musicTrack?.customBgmFileName || project.musicTrack?.name || 'SYNAPES Ambient Score'}
              </div>
              <div className="text-[10.5px] text-zinc-500 font-mono">
                {project.musicTrack?.customBgmUrl ? 'File nhạc nền tải lên từ máy' : 'Nhạc nền tự động theo kịch bản'}
                {project.musicTrack?.customBgmDurationSec ? ` • ${project.musicTrack.customBgmDurationSec}s` : ''}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => bgmFileInputRef.current?.click()}
                className="flex-1 py-2 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{project.musicTrack?.customBgmUrl ? 'Đổi file MP3/WAV' : 'Tải file MP3/WAV từ máy'}</span>
              </button>
              {project.musicTrack?.customBgmUrl && onUpdateProject && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      ...project,
                      musicTrack: {
                        ...(project.musicTrack || { name: 'SYNAPES Ambient Score', license: 'Studio BGM', volume: 22 }),
                        name: 'SYNAPES Ambient Score',
                        license: 'Royalty-Free Studio BGM',
                        customBgmUrl: undefined,
                        customBgmFileName: undefined,
                        customBgmDurationSec: undefined,
                      },
                    })
                  }
                  className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer transition"
                >
                  Gỡ BGM
                </button>
              )}
            </div>

            {onUpdateProject && (
              <div className="space-y-3 text-xs pt-1">
                <div>
                  <div className="flex justify-between font-semibold text-zinc-700 mb-1">
                    <span>Âm lượng nhạc nền</span>
                    <span className="font-mono">
                      {Math.round(normalizeBgmVolumeRatio(project.musicTrack?.volume) * 100)}%
                    </span>
                  </div>
                  <input
                    data-testid="player-bgm-volume-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(normalizeBgmVolumeRatio(project.musicTrack?.volume) * 100)}
                    onChange={(e) => {
                      const nextVol = Number(e.target.value);
                      onUpdateProject({
                        ...project,
                        musicTrack: {
                          ...(project.musicTrack || { name: 'SYNAPES Ambient Score', license: 'Studio BGM', volume: nextVol }),
                          volume: nextVol,
                        },
                      });
                    }}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProject({
                        ...project,
                        musicTrack: {
                          ...(project.musicTrack || { name: 'SYNAPES Ambient Score', license: 'Studio BGM', volume: 24 }),
                          loop: project.musicTrack?.loop === false,
                        },
                      })
                    }
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      project.musicTrack?.loop !== false
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-zinc-50 text-zinc-600 border-black/10'
                    }`}
                  >
                    {project.musicTrack?.loop !== false ? '✓ Lặp lại toàn video' : 'Phát 1 lần'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProject({
                        ...project,
                        musicTrack: {
                          ...(project.musicTrack || { name: 'SYNAPES Ambient Score', license: 'Studio BGM', volume: 24 }),
                          duckingEnabled: project.musicTrack?.duckingEnabled === false,
                        },
                      })
                    }
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      project.musicTrack?.duckingEnabled !== false
                        ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                        : 'bg-zinc-50 text-zinc-600 border-black/10'
                    }`}
                  >
                    {project.musicTrack?.duckingEnabled !== false ? '✓ Auto-Ducking Giọng Nói' : 'Tắt Auto-Ducking'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
