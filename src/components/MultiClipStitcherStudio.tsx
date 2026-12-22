import React, { useState } from 'react';
import { FoleySfxCue, FoleySfxType, Project, StoryboardScene } from '../types';
import {
  Layers,
  Sparkles,
  Film,
  Music,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Link2,
  Upload,
  Trash2,
  Download,
  Volume2,
  Scissors,
  X
} from 'lucide-react';
import { downloadCapCutDraftFile } from '../services/capcutDraftExporter';
import { getAuthHeaders, getActiveSession } from '../services/userProfileService';
import { saveProjectVideoBlobToIdb } from '../services/localAccountVaultIdb';
import { isWebCodecsExportSupported, exportCanvasWithMediabunnyMp4 } from '../utils/webCodecsMp4Exporter';
import {
  FOLEY_SFX_CATALOG,
  inferFoleyCuesFromScene,
  mixFoleyCuesToAudioBuffer,
  previewFoleyCue,
} from '../utils/foleySfxEngine';
import {
  collectOrderedSeriesChain,
  evaluateContinuityCompatibility,
} from '../services/videoContinuityChainService';

interface LocalStitcherClip {
  id: string;
  name: string;
  thumbnailUrl: string;
  videoUrl: string;
  sourceDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  playbackRate: number;
  durationSec: number;
  transition?: string;
  foleyCues?: FoleySfxCue[];
}

function computeClipEffectiveDuration(clip: Pick<LocalStitcherClip, 'trimStartSec' | 'trimEndSec' | 'playbackRate' | 'sourceDurationSec'>): number {
  const start = Math.max(0, Number(clip.trimStartSec) || 0);
  const end = Math.max(start + 0.4, Number(clip.trimEndSec) || Number(clip.sourceDurationSec) || 4);
  const rate = Math.max(0.5, Math.min(2.0, Number(clip.playbackRate) || 1));
  return Number(((end - start) / rate).toFixed(2));
}

interface MultiClipStitcherStudioProps {
  project: Project;
  allProjects?: Project[];
  onClose: () => void;
  onFinishStitching: (
    finalDurationSec: number,
    newClipCount: number,
    updatedPatch?: { videoUrl?: string; storyboard?: StoryboardScene[] }
  ) => void;
}

export const MultiClipStitcherStudio: React.FC<MultiClipStitcherStudioProps> = ({
  project,
  allProjects = [],
  onClose,
  onFinishStitching,
}) => {
  // Chuyển đổi storyboard thực tế của dự án thành danh sách clip trên Timeline (không chèn clip Unsplash giả)
  const initialClips: LocalStitcherClip[] = (project.storyboard || []).map((sc: StoryboardScene, idx: number) => {
    const rawDur = sc.endSec && sc.startSec !== undefined ? Math.max(1, sc.endSec - sc.startSec) : 5;
    const trimStart = Math.max(0, Number(sc.trimStartSec) || 0);
    const trimEnd = Math.max(trimStart + 0.4, Number(sc.trimEndSec) || rawDur);
    const rate = Math.max(0.5, Math.min(2.0, Number(sc.playbackRate) || 1));
    return {
      id: `clip-${sc.id || idx}`,
      name: `Phân cảnh ${sc.sceneNumber || idx + 1}`,
      thumbnailUrl: sc.imageUrl || project.thumbnailUrl || '',
      videoUrl: sc.clipUrl || project.videoUrl || '',
      sourceDurationSec: rawDur,
      trimStartSec: trimStart,
      trimEndSec: trimEnd,
      playbackRate: rate,
      durationSec: computeClipEffectiveDuration({
        sourceDurationSec: rawDur,
        trimStartSec: trimStart,
        trimEndSec: trimEnd,
        playbackRate: rate,
      }),
      transition: sc.transition || 'cut',
      foleyCues: sc.foleyCues && sc.foleyCues.length > 0 ? sc.foleyCues : inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx),
    };
  });

  const [clips, setClips] = useState<LocalStitcherClip[]>(initialClips);
  const [selectedClipId, setSelectedClipId] = useState<string>(initialClips[0]?.id || '');
  const [pantomimeMode, setPantomimeMode] = useState<boolean>(Boolean(project.pantomimeMode));
  const [framingMode, setFramingMode] = useState<'default' | '4:3-pillarbox'>(
    project.framingMode === '4:3-pillarbox' ? '4:3-pillarbox' : 'default'
  );
  const [selectedFoleyToAdd, setSelectedFoleyToAdd] = useState<FoleySfxType>('boing_stretch');
  const [stitchedVideoUrl, setStitchedVideoUrl] = useState<string>(project.videoUrl || '');
  const ownedTempBlobUrlsRef = React.useRef<Set<string>>(new Set());
  const handedOffBlobUrlsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    const tempSet = ownedTempBlobUrlsRef.current;
    const handedSet = handedOffBlobUrlsRef.current;
    return () => {
      for (const u of tempSet) {
        if (!handedSet.has(u)) {
          try {
            URL.revokeObjectURL(u);
          } catch {
            /* ignore */
          }
        }
      }
      tempSet.clear();
    };
  }, []);
  const [selectedBgm, setSelectedBgm] = useState<string>('Cyberpunk Ambient Synth (10min Commercial)');
  const [bgmVolume, setBgmVolume] = useState<number>(18);
  const [seriesLoadedBanner, setSeriesLoadedBanner] = useState<string>('');

  const orderedSeriesChain = React.useMemo(
    () => collectOrderedSeriesChain(allProjects, project),
    [allProjects, project]
  );

  const seriesPairScores = React.useMemo(() => {
    const scores: Array<{ fromEp: number; toEp: number; score: number; grade: string }> = [];
    for (let i = 0; i + 1 < orderedSeriesChain.length; i += 1) {
      const a = orderedSeriesChain[i];
      const b = orderedSeriesChain[i + 1];
      const rep = evaluateContinuityCompatibility(a, b);
      scores.push({
        fromEp: a.continuityBible?.episodeIndex || i + 1,
        toEp: b.continuityBible?.episodeIndex || i + 2,
        score: rep.totalScore,
        grade: rep.grade,
      });
    }
    return scores;
  }, [orderedSeriesChain]);

  const handleLoadSeriesChainToTimeline = () => {
    if (orderedSeriesChain.length < 2) return;
    const mergedClips: LocalStitcherClip[] = [];
    orderedSeriesChain.forEach((ep, epIdx) => {
      const epNum = ep.continuityBible?.episodeIndex || epIdx + 1;
      const epScenes = ep.storyboard || [];
      epScenes.forEach((sc, scIdx) => {
        const rawDur =
          sc.endSec && sc.startSec !== undefined ? Math.max(1, sc.endSec - sc.startSec) : 2.5;
        const trimStart = Math.max(0, Number(sc.trimStartSec) || 0);
        const trimEnd = Math.max(trimStart + 0.4, Number(sc.trimEndSec) || rawDur);
        const rate = Math.max(0.5, Math.min(2.0, Number(sc.playbackRate) || 1));
        mergedClips.push({
          id: `series-ep${epNum}-sc${sc.id || scIdx}-${mergedClips.length}`,
          name: `Tập ${epNum} • Cảnh ${sc.sceneNumber || scIdx + 1}`,
          thumbnailUrl: sc.imageUrl || ep.thumbnailUrl || '',
          videoUrl: sc.clipUrl || ep.videoUrl || '',
          sourceDurationSec: rawDur,
          trimStartSec: trimStart,
          trimEndSec: trimEnd,
          playbackRate: rate,
          durationSec: computeClipEffectiveDuration({
            sourceDurationSec: rawDur,
            trimStartSec: trimStart,
            trimEndSec: trimEnd,
            playbackRate: rate,
          }),
          transition: scIdx === 0 && epIdx > 0 ? 'cut' : sc.transition || 'crossfade',
          foleyCues:
            sc.foleyCues && sc.foleyCues.length > 0
              ? sc.foleyCues
              : inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx),
        });
      });
    });
    if (mergedClips.length > 0) {
      setClips(mergedClips);
      setSelectedClipId(mergedClips[0].id);
      const totalSec = mergedClips.reduce((acc, c) => acc + c.durationSec, 0);
      setSeriesLoadedBanner(
        `Đã nạp chuỗi liên kết ${orderedSeriesChain.length} tập (${mergedClips.length} phân cảnh • tổng ${totalSec.toFixed(1)}s) vào Timeline.`
      );
    }
  };
  const [voiceTrackActive, setVoiceTrackActive] = useState<boolean>(!project.pantomimeMode);

  // Modal dán URL ngoài
  const [showAddModal, setShowAddModal] = useState(false);
  const [customClipUrl, setCustomClipUrl] = useState('');
  const [customClipDuration, setCustomClipDuration] = useState(10);

  // Trạng thái ghép FFmpeg
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStep, setProcessStep] = useState('');
  const [processPercent, setProcessPercent] = useState(0);

  // Tính tổng thời lượng
  const totalDurationSec = Number(clips.reduce((acc, c) => acc + c.durationSec, 0).toFixed(1));
  const selectedClip = clips.find((c) => c.id === selectedClipId) || clips[0] || null;

  const updateClipNlePatch = (
    clipId: string,
    patch: Partial<Pick<LocalStitcherClip, 'trimStartSec' | 'trimEndSec' | 'playbackRate' | 'foleyCues'>>
  ) => {
    setClips((prev) =>
      prev.map((c) => {
        if (c.id !== clipId) return c;
        const merged = { ...c, ...patch };
        return {
          ...merged,
          durationSec: computeClipEffectiveDuration(merged),
        };
      })
    );
  };

  // Quy chuẩn YouTube 5 - 10 phút
  const isTooShort = totalDurationSec < 300; // < 5 phút
  const isTooLong = totalDurationSec > 600;  // > 10 phút
  const isPerfect = totalDurationSec >= 300 && totalDurationSec <= 600;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Keyboard shortcut: Press Escape to close studio or sub-modal
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddModal) {
          setShowAddModal(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAddModal, onClose]);

  const handleMoveClip = (index: number, direction: 'left' | 'right') => {
    if (direction === 'left' && index > 0) {
      const next = [...clips];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      setClips(next);
    } else if (direction === 'right' && index < clips.length - 1) {
      const next = [...clips];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      setClips(next);
    }
  };

  const handleDeleteClip = (id: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target?.videoUrl && ownedTempBlobUrlsRef.current.has(target.videoUrl) && !handedOffBlobUrlsRef.current.has(target.videoUrl)) {
        try {
          URL.revokeObjectURL(target.videoUrl);
        } catch {
          /* ignore */
        }
        ownedTempBlobUrlsRef.current.delete(target.videoUrl);
      }
      return prev.filter((c) => c.id !== id);
    });
  };

  const handleLoadLocalVideoFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const loadedClips: LocalStitcherClip[] = [];
    for (const file of Array.from(fileList)) {
      const objectUrl = URL.createObjectURL(file);
      ownedTempBlobUrlsRef.current.add(objectUrl);
      let durationSec = 10;
      let thumb = project.thumbnailUrl || '';
      try {
        const meta = await new Promise<{ dur: number; thumb: string }>((resolve) => {
          const vid = document.createElement('video');
          vid.preload = 'metadata';
          vid.muted = true;
          vid.playsInline = true;
          vid.src = objectUrl;
          const finish = (durVal: number, thumbVal: string) => {
            vid.onloadedmetadata = null;
            vid.onseeked = null;
            vid.onerror = null;
            resolve({ dur: durVal, thumb: thumbVal });
          };
          vid.onloadedmetadata = () => {
            const rawDur = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.round(vid.duration) : 10;
            try {
              vid.currentTime = Math.min(0.2, rawDur * 0.1);
            } catch {
              finish(rawDur, '');
            }
          };
          vid.onseeked = () => {
            let dataThumb = '';
            try {
              const c = document.createElement('canvas');
              c.width = 320;
              c.height = 180;
              const cx = c.getContext('2d');
              if (cx) {
                cx.drawImage(vid, 0, 0, c.width, c.height);
                dataThumb = c.toDataURL('image/jpeg', 0.75);
              }
            } catch {
              dataThumb = '';
            }
            const rawDur = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.round(vid.duration) : 10;
            finish(rawDur, dataThumb);
          };
          vid.onerror = () => finish(10, '');
          setTimeout(() => finish(10, ''), 2500);
        });
        durationSec = Math.max(1, meta.dur);
        if (meta.thumb) thumb = meta.thumb;
      } catch {
        // retain defaults
      }
      loadedClips.push({
        id: `clip-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.[^.]+$/, '') || `Clip cục bộ`,
        thumbnailUrl: thumb,
        videoUrl: objectUrl,
        sourceDurationSec: durationSec,
        trimStartSec: 0,
        trimEndSec: durationSec,
        playbackRate: 1,
        durationSec,
        transition: 'cut',
        foleyCues: inferFoleyCuesFromScene(file.name),
      });
    }
    if (loadedClips.length > 0) {
      setClips((prev) => [...prev, ...loadedClips]);
    }
  };

  const handleAddCustomClip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customClipUrl.trim()) return;

    const dur = Math.max(1, Number(customClipDuration) || 4);
    const newClip: LocalStitcherClip = {
      id: `clip-custom-${Date.now()}`,
      name: `Clip URL #${clips.length + 1}`,
      thumbnailUrl: project.thumbnailUrl || '',
      videoUrl: customClipUrl.trim(),
      sourceDurationSec: dur,
      trimStartSec: 0,
      trimEndSec: dur,
      playbackRate: 1,
      durationSec: dur,
      transition: 'cut',
      foleyCues: inferFoleyCuesFromScene(customClipUrl),
    };

    setClips([...clips, newClip]);
    setCustomClipUrl('');
    setShowAddModal(false);
  };

  const handleStartStitching = async () => {
    setIsProcessing(true);
    setProcessPercent(10);
    setProcessStep('Đang kiểm tra kết xuất FFmpeg trên máy chủ hoặc WebCodecs trên trình duyệt...');

    const updatedScenes: StoryboardScene[] = clips.map((c, i) => {
      const start = Number(clips.slice(0, i).reduce((sum, item) => sum + item.durationSec, 0).toFixed(2));
      const end = Number(clips.slice(0, i + 1).reduce((sum, item) => sum + item.durationSec, 0).toFixed(2));
      const origScene = project.storyboard?.[i];
      return {
        ...(origScene || {}),
        id: origScene?.id || i + 1,
        sceneNumber: i + 1,
        timeRange: `${start}s - ${end}s`,
        headline: c.name,
        voiceover: pantomimeMode ? '' : origScene?.voiceover ?? c.name,
        visualPrompt: origScene?.visualPrompt || c.name,
        startSec: start,
        endSec: end,
        trimStartSec: c.trimStartSec,
        trimEndSec: c.trimEndSec,
        playbackRate: c.playbackRate,
        foleyCues: c.foleyCues,
        clipUrl: c.videoUrl,
        transition: c.transition || 'cut',
      };
    });

    let masterVideoUrl = project.videoUrl || '';
    let stitchFeedback = `Đã liên kết ${clips.length} phân cảnh vào Timeline Master.`;
    let serverRenderedMp4 = false;

    try {
      const resp = await fetch('/api/video-stitch', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          projectId: project.id,
          aspectRatio: project.aspectRatio,
          clips,
          totalDurationSec,
          audioTrack: project.musicTrack,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        if (data.videoRendered && data.videoUrl) {
          serverRenderedMp4 = true;
          masterVideoUrl = String(data.videoUrl);
          setStitchedVideoUrl(masterVideoUrl);
          stitchFeedback =
            data.message || `Đã ghép & kết xuất MP4 hoàn chỉnh trên máy chủ (${clips.length} phân cảnh).`;
        } else {
          stitchFeedback = data.message || stitchFeedback;
        }
      }
    } catch {
      // Fallback gracefully to client WebCodecs render
    }

    if (!serverRenderedMp4) {
      const isVertical = project.aspectRatio === '9:16';
      const canvas = document.createElement('canvas');
      canvas.width = isVertical ? 720 : project.aspectRatio === '4:5' ? 720 : 1280;
      canvas.height = isVertical ? 1280 : project.aspectRatio === '4:5' ? 900 : 720;
      const ctx = canvas.getContext('2d');

      const safeClips = clips.slice(0, 40);
      const loadedVideos = new Map<string, HTMLVideoElement>();
      const playableObjectUrls = new Map<string, string>();

      const resolvePlayableUrl = async (rawSrc: string): Promise<string> => {
        const trimmed = String(rawSrc || '').trim();
        if (!trimmed) return '';
        if (playableObjectUrls.has(trimmed)) return playableObjectUrls.get(trimmed)!;
        if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
          playableObjectUrls.set(trimmed, trimmed);
          return trimmed;
        }
        try {
          const fetchTarget =
            /^https:\/\//i.test(trimmed) && !trimmed.startsWith(window.location.origin)
              ? `/api/video-proxy?url=${encodeURIComponent(trimmed)}`
              : trimmed;
          const res = await fetch(fetchTarget, {
            credentials: 'include',
            headers: fetchTarget.startsWith('/api/') ? { ...getAuthHeaders() } : undefined,
          });
          if (res.ok) {
            const blob = await res.blob();
            if (blob.size > 128) {
              const objUrl = URL.createObjectURL(blob);
              ownedTempBlobUrlsRef.current.add(objUrl);
              playableObjectUrls.set(trimmed, objUrl);
              return objUrl;
            }
          }
        } catch {
          // fallback to raw URL if direct fetch fails
        }
        playableObjectUrls.set(trimmed, trimmed);
        return trimmed;
      };

      setProcessPercent(18);
      setProcessStep('Đang nạp toàn bộ phân cảnh video (Server / HTTPS / Cục bộ)...');
      for (const clip of safeClips) {
        if (!clip.videoUrl || loadedVideos.has(clip.videoUrl)) continue;
        try {
          const playableUrl = await resolvePlayableUrl(clip.videoUrl);
          if (!playableUrl) continue;
          const vid = document.createElement('video');
          vid.muted = true;
          vid.playsInline = true;
          vid.crossOrigin = 'anonymous';
          vid.preload = 'auto';
          vid.src = playableUrl;
          await new Promise<void>((res) => {
            let doneFlag = false;
            const done = () => {
              if (!doneFlag) {
                doneFlag = true;
                res();
              }
            };
            vid.onloadeddata = done;
            vid.onerror = done;
            setTimeout(done, 4500);
          });
          if (vid.readyState >= 2 && vid.videoWidth > 0) {
            loadedVideos.set(clip.videoUrl, vid);
          }
        } catch {
          // fallback to title card rendering for unreadable clip
        }
      }

      const renderDurationSec = Math.min(Math.max(2, totalDurationSec), 600);
      const awaitSeeked = (vid: HTMLVideoElement, targetT: number) =>
        new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              vid.removeEventListener('seeked', finish);
              resolve();
            }
          };
          vid.addEventListener('seeked', finish, { once: true });
          setTimeout(finish, 450);
          vid.currentTime = targetT;
        });

      const renderStitchFrameAt = async (timestampSec: number) => {
        if (!ctx) return;
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        let acc = 0;
        let activeClip = safeClips[0];
        let localTime = 0;
        const scaleFactor = totalDurationSec > renderDurationSec ? totalDurationSec / renderDurationSec : 1;
        const timelineT = timestampSec * scaleFactor;
        for (const c of safeClips) {
          if (timelineT <= acc + c.durationSec || c === safeClips[safeClips.length - 1]) {
            activeClip = c;
            localTime = Math.max(0, timelineT - acc);
            break;
          }
          acc += c.durationSec;
        }

        const vid = activeClip?.videoUrl ? loadedVideos.get(activeClip.videoUrl) : undefined;
        const clipTrimStart = Math.max(0, activeClip?.trimStartSec || 0);
        const clipRate = Math.max(0.5, Math.min(2.0, activeClip?.playbackRate || 1));
        const sourceSeekSec = clipTrimStart + localTime * clipRate;
        const usePillarbox43 = framingMode === '4:3-pillarbox' && !isVertical;
        const drawW = usePillarbox43 ? Math.round((canvas.height * 4) / 3) : canvas.width;
        const drawX = usePillarbox43 ? Math.round((canvas.width - drawW) / 2) : 0;

        if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
          try {
            const targetT = vid.duration > 0 ? sourceSeekSec % vid.duration : 0;
            if (Math.abs(vid.currentTime - targetT) > 0.03) {
              await awaitSeeked(vid, targetT);
            }
            ctx.drawImage(vid, drawX, 0, drawW, canvas.height);
          } catch {
            ctx.fillStyle = '#18181b';
            ctx.fillRect(drawX, 0, drawW, canvas.height);
          }
        } else {
          ctx.fillStyle = '#18181b';
          ctx.fillRect(drawX, 0, drawW, canvas.height);
          ctx.fillStyle = '#f4f4f5';
          ctx.font = 'bold 34px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(activeClip?.name || project.title, canvas.width / 2, canvas.height / 2);
        }
      };

      if (ctx && safeClips.length > 0 && isWebCodecsExportSupported()) {
        try {
          setProcessStep('Đang hòa âm Giọng đọc + BGM + Âm thanh clip & kết xuất MP4...');
          const foleyBuf = await mixFoleyCuesToAudioBuffer({
            totalDurationSec: renderDurationSec,
            clips: safeClips,
          });

          let masterAudioBuffer: AudioBuffer | null = foleyBuf;
          const OfflineCtx =
            typeof window !== 'undefined'
              ? window.OfflineAudioContext ||
                (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
                  .webkitOfflineAudioContext
              : undefined;
          if (OfflineCtx) {
            const sr = 48000;
            const offline = new OfflineCtx(2, Math.max(4800, Math.ceil(renderDurationSec * sr)), sr);
            let hasAudio = false;
            const decodeUrl = async (url: string): Promise<AudioBuffer | null> => {
              if (!url) return null;
              try {
                const resolved = await resolvePlayableUrl(url);
                const r = await fetch(resolved, {
                  credentials: 'include',
                  headers: resolved.startsWith('/api/') ? { ...getAuthHeaders() } : undefined,
                });
                if (!r.ok) return null;
                return await offline.decodeAudioData(await r.arrayBuffer());
              } catch {
                return null;
              }
            };

            if (foleyBuf) {
              const src = offline.createBufferSource();
              src.buffer = foleyBuf;
              src.connect(offline.destination);
              src.start(0);
              hasAudio = true;
            }
            if (project.customAudioUrl) {
              const vBuf = await decodeUrl(project.customAudioUrl);
              if (vBuf) {
                const vSrc = offline.createBufferSource();
                vSrc.buffer = vBuf;
                vSrc.connect(offline.destination);
                vSrc.start(0, 0, Math.min(renderDurationSec, vBuf.duration));
                hasAudio = true;
              }
            }
            if (project.musicTrack?.customBgmUrl) {
              const bgmBuf = await decodeUrl(project.musicTrack.customBgmUrl);
              if (bgmBuf && bgmBuf.duration > 0.1) {
                const bSrc = offline.createBufferSource();
                bSrc.buffer = bgmBuf;
                bSrc.loop = true;
                const bGain = offline.createGain();
                bGain.gain.value = Math.max(0.05, Math.min(0.85, (bgmVolume || 18) / 100));
                bSrc.connect(bGain);
                bGain.connect(offline.destination);
                bSrc.start(0);
                hasAudio = true;
              }
            }
            let clipCursor = 0;
            for (const clip of safeClips) {
              if (clip.videoUrl && clipCursor < renderDurationSec) {
                const cBuf = await decodeUrl(clip.videoUrl);
                if (cBuf && cBuf.duration > 0.1) {
                  const cSrc = offline.createBufferSource();
                  cSrc.buffer = cBuf;
                  const cGain = offline.createGain();
                  cGain.gain.value = 0.8;
                  cSrc.connect(cGain);
                  cGain.connect(offline.destination);
                  const offset = Math.max(0, Number(clip.trimStartSec) || 0) % cBuf.duration;
                  cSrc.start(
                    clipCursor,
                    offset,
                    Math.min(clip.durationSec, Math.max(0.05, cBuf.duration - offset))
                  );
                  hasAudio = true;
                }
              }
              clipCursor += clip.durationSec;
            }
            if (hasAudio) {
              try {
                masterAudioBuffer = await offline.startRendering();
              } catch {
                masterAudioBuffer = foleyBuf;
              }
            }
          }

          const resMp4 = await exportCanvasWithMediabunnyMp4({
            canvas,
            durationSec: renderDurationSec,
            fps: 24,
            audioBuffer: masterAudioBuffer,
            filename: `${project.id}_stitched_master.mp4`,
            preferFileSystemPicker: totalDurationSec > 120,
            onRenderFrame: async (_frameIdx, ts) => {
              await renderStitchFrameAt(ts);
            },
            onProgress: (pct, msg) => {
              setProcessPercent(Math.min(95, Math.max(25, pct)));
              setProcessStep(msg);
            },
          });
          const sizeMbText = (resMp4.byteLength / (1024 * 1024)).toFixed(2);
          if (resMp4.blob) {
            const activeUser = getActiveSession();
            if (activeUser?.code && project?.id) {
              void saveProjectVideoBlobToIdb(activeUser.code, project.id, resMp4.blob);
            }
            masterVideoUrl = URL.createObjectURL(resMp4.blob);
            ownedTempBlobUrlsRef.current.add(masterVideoUrl);
            setStitchedVideoUrl(masterVideoUrl);
          }
          stitchFeedback = `Đã ghép & kết xuất MP4 (${sizeMbText} MB, WebCodecs) cho ${clips.length} phân cảnh.`;
        } catch {
          // Graceful fallback to timeline manifest persistence if browser lacks encoder codecs
        }
      }
    }

    setProcessPercent(100);
    setProcessStep(stitchFeedback);

    setIsProcessing(false);
    if (masterVideoUrl.startsWith('blob:')) {
      handedOffBlobUrlsRef.current.add(masterVideoUrl);
    }
    for (const sc of updatedScenes) {
      if (sc.clipUrl && sc.clipUrl.startsWith('blob:')) {
        handedOffBlobUrlsRef.current.add(sc.clipUrl);
      }
    }
    onFinishStitching(totalDurationSec, clips.length, {
      ...(masterVideoUrl !== (project.videoUrl || '') ? { videoUrl: masterVideoUrl } : {}),
      storyboard: updatedScenes,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#FBFBFA] text-zinc-900 flex flex-col select-none overflow-hidden animate-in fade-in duration-150">
      {/* Top Header: Command Bar */}
      <div className="h-13 px-5 bg-white border-b border-black/[0.08] flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-medium flex items-center gap-1.5 transition border border-black/[0.06] cursor-pointer"
            title="Thoát Timeline Studio (Esc)"
          >
            <X className="w-3.5 h-3.5" />
            <span>Thoát Studio</span>
            <span className="px-1 py-0.2 rounded bg-black/[0.06] text-[10px] text-zinc-500 font-mono">Esc</span>
          </button>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-bold text-zinc-950 tracking-tight">Timeline Studio</span>
            <span className="text-zinc-300">/</span>
            <span className="text-zinc-500 font-normal">Ghép Nối Video Dài YouTube (5–10 Phút)</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadCapCutDraftFile(project)}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer shadow-sm border border-zinc-800"
            title="Xuất kịch bản & timeline phân cảnh sang CapCut PC (draft_content.json)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Xuất CapCut PC (draft_content.json)</span>
          </button>
          <button
            onClick={onClose}
            className="btn-secondary cursor-pointer"
          >
            Hủy
          </button>
          <button
            onClick={handleStartStitching}
            disabled={isProcessing}
            className="btn-primary cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-zinc-400" />
            <span>Ghép Thành Video Hoàn Chỉnh</span>
          </button>
        </div>
      </div>

      {/* Series 10s Continuity Chain Bar */}
      {orderedSeriesChain.length >= 2 && (
        <div className="px-5 py-2 bg-emerald-50/70 border-b border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] flex-shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-emerald-950 inline-flex items-center gap-1">
              <Link2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Chuỗi Video 10s Liên Kết ({orderedSeriesChain.length} tập):</span>
            </span>
            {orderedSeriesChain.map((ep, idx) => {
              const epNum = ep.continuityBible?.episodeIndex || idx + 1;
              const epDur =
                ep.storyboard?.reduce((acc, s) => Math.max(acc, s.endSec || 0), 0) || ep.duration || 10;
              const pair = seriesPairScores[idx];
              return (
                <React.Fragment key={ep.id}>
                  <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-zinc-900 font-semibold">
                    Tập {epNum} ({epDur.toFixed(1)}s)
                  </span>
                  {pair && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                        pair.score >= 85
                          ? 'bg-emerald-700 text-white'
                          : pair.score >= 65
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      ⇄ {pair.score}/100
                    </span>
                  )}
                </React.Fragment>
              );
            })}
            {seriesLoadedBanner && (
              <span className="text-[10.5px] font-medium text-emerald-800">{seriesLoadedBanner}</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleLoadSeriesChainToTimeline}
            className="px-3 py-1 rounded-lg bg-zinc-900 hover:bg-black text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>Nạp Toàn Bộ Chuỗi ({orderedSeriesChain.length} Tập) Vào Timeline</span>
          </button>
        </div>
      )}

      {/* Main Workspace (Preview + Inspector) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 overflow-y-auto">

        {/* LEFT: MASTER PREVIEW */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="studio-card p-4 sm:p-5 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between pb-3 border-b border-black/[0.06] text-xs text-zinc-500">
              <span className="font-semibold text-zinc-900">Màn hình Xem trước Master</span>
              <span className="font-mono text-zinc-600 font-medium text-[11px]">16:9 Full HD 1080p</span>
            </div>

            <div className="w-full aspect-video bg-zinc-950 rounded-lg overflow-hidden relative border border-black/[0.08] flex items-center justify-center my-3 shadow-inner">
              <video
                src={stitchedVideoUrl}
                poster={project.thumbnailUrl}
                controls
                playsInline
                className="w-full h-full object-cover"
              />
            </div>

            <div className="pt-3 border-t border-black/[0.06] flex items-center justify-between text-[11px] text-zinc-500">
              <span>Đang kết hợp: <strong className="text-zinc-900 font-mono font-medium">{clips.length} phân cảnh</strong></span>
              <span className="font-mono text-[10px]">WebCodecs MP4 / Canvas Stitcher Engine</span>
            </div>
          </div>
        </div>

        {/* RIGHT: TIMELINE TELEMETRY & AUDIO */}
        <div className="lg:col-span-5 space-y-4">
          <div className="studio-card p-4 sm:p-5 space-y-4">

            {/* DURATION TELEMETRY */}
            <div>
              <div className="flex items-center justify-between mb-1.5 text-xs">
                <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-zinc-500" />
                  Tổng thời lượng video:
                </span>
                <span className="font-mono text-zinc-500 text-[11px]">Định hạn: 05:00 - 10:00</span>
              </div>

              {/* Status Box */}
              <div className="p-4 rounded-xl border border-black/[0.08] bg-zinc-50/70 text-center">
                <div className="text-3xl font-bold font-mono tracking-tight text-zinc-950">
                  {formatTime(totalDurationSec)} <span className="text-xs font-normal text-zinc-400">/ 10:00</span>
                </div>

                <div className="mt-2 text-xs font-medium flex items-center justify-center gap-1.5">
                  {isPerfect && (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-zinc-800">Đạt chuẩn thời lượng YouTube (5 - 10 phút)</span>
                    </>
                  )}
                  {isTooShort && (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      <span className="text-zinc-800">Chưa đạt tối thiểu 5 phút (Hiện tại: {formatTime(totalDurationSec)})</span>
                    </>
                  )}
                  {isTooLong && (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                      <span className="text-zinc-800">Vượt quá giới hạn tối đa 10 phút</span>
                    </>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-zinc-100 h-1.5 rounded-full overflow-hidden mt-2.5">
                <div
                  className="h-full rounded-full transition-all duration-300 bg-zinc-900"
                  style={{ width: `${Math.min(100, (totalDurationSec / 600) * 100)}%` }}
                ></div>
              </div>
            </div>

            {/* ADD CLIPS */}
            <div className="space-y-2 pt-3 border-t border-black/[0.06]">
              <span className="text-xs font-semibold text-zinc-800 block">Thêm đoạn clip:</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setShowAddModal(true)}
                  className="p-3 rounded-lg bg-zinc-50 hover:bg-zinc-100 border border-black/[0.06] text-left text-xs transition cursor-pointer"
                >
                  <div className="text-zinc-900 font-semibold mb-0.5 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-zinc-500" /> Dán link URL
                  </div>
                  <div className="text-[11px] text-zinc-500">Từ Kling / Runway / Drive</div>
                </button>

                <button
                  onClick={() => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.multiple = true;
                    input.accept = 'video/mp4,video/webm,video/quicktime';
                    input.onchange = () => {
                      void handleLoadLocalVideoFiles(input.files);
                    };
                    input.click();
                  }}
                  className="p-3 rounded-lg bg-zinc-50 hover:bg-zinc-100 border border-black/[0.06] text-left text-xs transition cursor-pointer"
                >
                  <div className="text-zinc-900 font-semibold mb-0.5 flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" /> Tải từ máy tính
                  </div>
                  <div className="text-[11px] text-zinc-500">Tệp MP4 có sẵn</div>
                </button>
              </div>
            </div>

            {/* MASTER AUDIO & PANTOMIME MINI-NLE */}
            <div className="space-y-3 pt-3 border-t border-black/[0.06] text-xs">
              <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-zinc-600" />
                Âm thanh Master & Nhịp cắt NLE ($0):
              </span>

              <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-zinc-900 font-semibold">Chế độ Kịch câm (Pantomime)</div>
                  <div className="text-[10px] text-zinc-600">Tắt lời thoại TTS, giữ Foley SFX + BGM</div>
                </div>
                <input
                  type="checkbox"
                  checked={pantomimeMode}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPantomimeMode(checked);
                    if (checked) setVoiceTrackActive(false);
                  }}
                  className="rounded text-zinc-900 w-4 h-4 cursor-pointer"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/[0.05] flex items-center justify-between gap-2">
                <div>
                  <div className="text-zinc-900 font-medium">Khung hình 4:3 Hoạt hình Cổ điển</div>
                  <div className="text-[10px] text-zinc-500">Pillarbox đen trong khung 16:9</div>
                </div>
                <select
                  value={framingMode}
                  onChange={(e) => setFramingMode(e.target.value === '4:3-pillarbox' ? '4:3-pillarbox' : 'default')}
                  className="bg-white border border-black/[0.1] rounded px-2 py-1 text-[11px] font-mono text-zinc-800"
                >
                  <option value="default">16:9 / 9:16 Gốc</option>
                  <option value="4:3-pillarbox">4:3 Pillarbox</option>
                </select>
              </div>

              {selectedClip && (
                <div className="p-3 rounded-lg bg-zinc-50 border border-black/[0.08] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5 text-zinc-600" />
                      Mini-NLE: {selectedClip.name}
                    </span>
                    <span className="font-mono text-[10px] text-emerald-700 font-semibold">
                      Out: {selectedClip.durationSec}s
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="text-[10px] text-zinc-500 block">In (s)</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max={Math.max(0.5, selectedClip.trimEndSec - 0.4)}
                        value={selectedClip.trimStartSec}
                        onChange={(e) =>
                          updateClipNlePatch(selectedClip.id, { trimStartSec: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full bg-white border border-black/[0.1] rounded px-2 py-1 text-[11px] font-mono"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-zinc-500 block">Out (s)</span>
                      <input
                        type="number"
                        step="0.1"
                        min={selectedClip.trimStartSec + 0.4}
                        max={Math.max(10, selectedClip.sourceDurationSec)}
                        value={selectedClip.trimEndSec}
                        onChange={(e) =>
                          updateClipNlePatch(selectedClip.id, {
                            trimEndSec: Math.max(selectedClip.trimStartSec + 0.4, Number(e.target.value) || 1.5),
                          })
                        }
                        className="w-full bg-white border border-black/[0.1] rounded px-2 py-1 text-[11px] font-mono"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-zinc-500 block">Tốc độ</span>
                      <select
                        value={selectedClip.playbackRate}
                        onChange={(e) =>
                          updateClipNlePatch(selectedClip.id, { playbackRate: Number(e.target.value) || 1 })
                        }
                        className="w-full bg-white border border-black/[0.1] rounded px-1.5 py-1 text-[11px] font-mono"
                      >
                        <option value={0.75}>0.75x</option>
                        <option value={1}>1.0x</option>
                        <option value={1.25}>1.25x</option>
                        <option value={1.5}>1.5x</option>
                        <option value={2}>2.0x</option>
                      </select>
                    </label>
                  </div>

                  <div className="pt-1 border-t border-black/[0.06] space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <select
                        value={selectedFoleyToAdd}
                        onChange={(e) => setSelectedFoleyToAdd(e.target.value as FoleySfxType)}
                        className="flex-1 bg-white border border-black/[0.1] rounded px-2 py-1 text-[10px]"
                      >
                        {FOLEY_SFX_CATALOG.map((item) => (
                          <option key={item.type} value={item.type}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const meta = FOLEY_SFX_CATALOG.find((x) => x.type === selectedFoleyToAdd);
                          if (!meta) return;
                          const nextCue: FoleySfxCue = {
                            id: `foley_${meta.type}_${Date.now()}`,
                            type: meta.type,
                            label: meta.label,
                            offsetSec: 0.2,
                            volume: 0.8,
                          };
                          updateClipNlePatch(selectedClip.id, {
                            foleyCues: [...(selectedClip.foleyCues || []), nextCue],
                          });
                        }}
                        className="px-2 py-1 rounded bg-zinc-900 text-white text-[10px] font-semibold cursor-pointer"
                      >
                        + Foley $0
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(selectedClip.foleyCues || []).map((cue) => (
                        <span
                          key={cue.id}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-black/[0.08] text-[10px]"
                        >
                          <button
                            type="button"
                            onClick={() => void previewFoleyCue(cue)}
                            className="inline-flex items-center gap-1 text-zinc-800 hover:text-emerald-700 cursor-pointer"
                            title="Nghe thử Foley SFX ($0)"
                          >
                            <Volume2 className="w-2.5 h-2.5" />
                            <span>{cue.label}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateClipNlePatch(selectedClip.id, {
                                foleyCues: (selectedClip.foleyCues || []).filter((f) => f.id !== cue.id),
                              })
                            }
                            className="text-zinc-400 hover:text-red-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="p-3 rounded-lg bg-zinc-50 border border-black/[0.05] flex items-center justify-between">
                <div>
                  <div className="text-zinc-900 font-medium">Lồng tiếng (Voiceover Track)</div>
                  <div className="text-[10px] text-zinc-500 font-mono">audio_voiceover_master.mp3</div>
                </div>
                <input
                  type="checkbox"
                  checked={voiceTrackActive && !pantomimeMode}
                  disabled={pantomimeMode}
                  onChange={(e) => setVoiceTrackActive(e.target.checked)}
                  className="rounded text-zinc-900 w-4 h-4 cursor-pointer disabled:opacity-40"
                />
              </div>

              <div className="p-3 rounded-lg bg-zinc-50 border border-black/[0.05] space-y-2">
                <div className="flex items-center justify-between text-zinc-600">
                  <span className="font-medium">Nhạc nền (BGM):</span>
                  <span className="font-mono text-[11px] text-zinc-900 font-semibold">{bgmVolume}%</span>
                </div>
                <select
                  value={selectedBgm}
                  onChange={(e) => setSelectedBgm(e.target.value)}
                  className="w-full bg-white border border-black/[0.1] rounded-lg p-2 text-xs text-zinc-800 focus:outline-none"
                >
                  <option value="Cyberpunk Ambient Synth (10min Commercial)">Cyberpunk Ambient Synth (10min Commercial)</option>
                  <option value="Lo-fi Chill Beats Study 10min">Lo-fi Chill Beats Study 10min</option>
                  <option value="Epic Cinematic Orchestral Build">Epic Cinematic Orchestral Build</option>
                </select>

                <input
                  type="range"
                  min="0"
                  max="50"
                  value={bgmVolume}
                  onChange={(e) => setBgmVolume(Number(e.target.value))}
                  className="w-full accent-zinc-900 cursor-pointer"
                />
              </div>
            </div>

          </div>
        </div>

      </div>

      {/* BOTTOM TIMELINE REEL */}
      <div className="h-52 bg-white border-t border-black/[0.08] p-3 flex flex-col justify-between flex-shrink-0">
        <div className="flex items-center justify-between text-xs mb-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-950 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-zinc-600" />
              Timeline Video ({clips.length} Phân Cảnh)
            </span>
            <span className="text-zinc-400 text-[11px]">Dùng phím điều hướng để đổi thứ tự</span>
          </div>

          <button
            onClick={() => {
              const newC: LocalStitcherClip = {
                id: `clip-${Date.now()}`,
                name: `Clip mới`,
                thumbnailUrl: project.thumbnailUrl || '',
                videoUrl: project.videoUrl || '',
                sourceDurationSec: 4,
                trimStartSec: 0,
                trimEndSec: 4,
                playbackRate: 1,
                durationSec: 4,
                transition: 'cut',
                foleyCues: inferFoleyCuesFromScene('Slapstick transition'),
              };
              setClips([...clips, newC]);
              setSelectedClipId(newC.id);
            }}
            className="btn-secondary cursor-pointer"
          >
            + Chèn Clip 10s
          </button>
        </div>

        {/* Clips Reel */}
        <div className="flex-1 flex items-center gap-2 overflow-x-auto pb-1 pt-1">
          {clips.map((clip, index) => (
            <div
              key={clip.id}
              onClick={() => setSelectedClipId(clip.id)}
              className={`relative flex-shrink-0 w-30 bg-zinc-50 border rounded-lg overflow-hidden group transition cursor-pointer ${
                selectedClip?.id === clip.id
                  ? 'border-zinc-900 ring-1 ring-zinc-900'
                  : 'border-black/[0.08] hover:border-black/20'
              }`}
            >
              <div className="h-16 w-full relative bg-zinc-950 flex items-center justify-center">
                {clip.thumbnailUrl ? (
                  <img
                    src={clip.thumbnailUrl}
                    alt={clip.name}
                    className="w-full h-full object-cover opacity-90"
                  />
                ) : (
                  <Film className="w-5 h-5 text-zinc-500" />
                )}
                <span className="absolute bottom-1 right-1 px-1 py-0.2 rounded bg-black/80 font-mono text-[9px] text-emerald-400 font-medium">
                  {clip.durationSec}s
                </span>
                <span className="absolute top-1 left-1 px-1 py-0.2 rounded bg-black/70 font-mono text-[9px] text-white">
                  #{index + 1}
                </span>

                <button
                  onClick={() => handleDeleteClip(clip.id)}
                  className="absolute top-1 right-1 w-4 h-4 rounded bg-black/80 text-white hover:text-red-500 flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>

              <div className="p-1 bg-white flex items-center justify-between text-[10px] border-t border-black/[0.04]">
                <button
                  onClick={() => handleMoveClip(index, 'left')}
                  disabled={index === 0}
                  className="px-1 py-0.5 rounded text-zinc-500 disabled:opacity-20 hover:text-zinc-900 cursor-pointer"
                >
                  ◀
                </button>

                <select
                  value={clip.transition}
                  onChange={(e) => {
                    const nextTransition = e.target.value as 'cut' | 'fade' | 'dissolve';
                    setClips((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, transition: nextTransition } : item))
                    );
                  }}
                  className="bg-transparent text-zinc-600 text-[9px] focus:outline-none font-mono"
                >
                  <option value="cut">Cut</option>
                  <option value="fade">Fade</option>
                  <option value="dissolve">Dissolve</option>
                </select>

                <button
                  onClick={() => handleMoveClip(index, 'right')}
                  disabled={index === clips.length - 1}
                  className="px-1 py-0.5 rounded text-zinc-500 disabled:opacity-20 hover:text-zinc-900 cursor-pointer"
                >
                  ▶
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between text-[10px] text-zinc-500">
          <span>{clips.length} phân cảnh • Tổng thời lượng: <strong className="text-zinc-900 font-mono font-medium">{formatTime(totalDurationSec)}</strong></span>
          <span className="font-mono">NLE Timeline Engine</span>
        </div>
      </div>

      {/* Modal dán URL ngoài */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 select-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
        >
          <div className="studio-card p-5 max-w-sm w-full shadow-2xl space-y-3 relative">
            <div className="flex items-center justify-between pb-2 border-b border-black/[0.06]">
              <h3 className="text-zinc-950 font-bold text-sm">Dán URL Video Ngoài</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-zinc-400 hover:text-zinc-800 text-sm p-1 rounded-md cursor-pointer"
                title="Đóng"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleAddCustomClip} className="space-y-3 text-xs">
              <div>
                <label className="text-zinc-700 font-medium block mb-1">Đường dẫn MP4 *</label>
                <input
                  type="url"
                  required
                  placeholder="https://..."
                  value={customClipUrl}
                  onChange={(e) => setCustomClipUrl(e.target.value)}
                  className="w-full bg-white border border-black/[0.1] rounded-lg px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 font-mono"
                />
              </div>

              <div>
                <label className="text-zinc-700 font-medium block mb-1">Thời lượng (Giây) *</label>
                <input
                  type="number"
                  min="3"
                  max="30"
                  required
                  value={customClipDuration}
                  onChange={(e) => setCustomClipDuration(Number(e.target.value))}
                  className="w-full bg-white border border-black/[0.1] rounded-lg px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 font-mono"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="btn-secondary cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn-primary cursor-pointer"
                >
                  Thêm Vào Timeline
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Processing Overlay */}
      {isProcessing && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="studio-card p-6 max-w-xs w-full text-center space-y-3 shadow-2xl">
            <div className="w-9 h-9 rounded-lg bg-zinc-100 flex items-center justify-center text-zinc-900 mx-auto border border-black/[0.06]">
              <Film className="w-4 h-4 animate-spin text-zinc-700" />
            </div>
            <h4 className="text-sm font-bold text-zinc-950">Đang Ghép Video Dài...</h4>
            <p className="text-zinc-500 text-xs font-mono">{processStep}</p>
            <div className="w-full bg-zinc-100 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-zinc-900 h-full rounded-full transition-all duration-300"
                style={{ width: `${processPercent}%` }}
              ></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
