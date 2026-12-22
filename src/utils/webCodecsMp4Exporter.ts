import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  StreamTarget,
  CanvasSource,
  AudioBufferSource,
  QUALITY_HIGH,
  type StreamTargetChunk,
} from 'mediabunny';

export interface WebCodecsExportOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  durationSec: number;
  fps?: number;
  audioBuffer?: AudioBuffer | null;
  filename?: string;
  preferFileSystemPicker?: boolean;
  onRenderFrame: (frameIndex: number, timestampSec: number) => Promise<void> | void;
  onProgress?: (percent: number, message: string) => void;
}

export interface WebCodecsExportResult {
  backend: 'mediabunny-stream-fs' | 'mediabunny-buffer-blob';
  mimeType: string;
  byteLength: number;
  blob?: Blob;
  filename: string;
}

interface WebCodecsWindow extends Window {
  VideoEncoder?: unknown;
  AudioEncoder?: unknown;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<{ createWritable: () => Promise<FileSystemWritableFileStream> }>;
}

export function isWebCodecsExportSupported(): boolean {
  const w = typeof window !== 'undefined' ? (window as WebCodecsWindow) : undefined;
  return Boolean(w && typeof w.VideoEncoder !== 'undefined' && typeof w.AudioEncoder !== 'undefined');
}

export async function isWebCodecsMp4ConfigSupported(): Promise<boolean> {
  if (!isWebCodecsExportSupported()) return false;
  try {
    const VE = (window as unknown as { VideoEncoder?: { isConfigSupported?: (cfg: Record<string, unknown>) => Promise<{ supported?: boolean }> } }).VideoEncoder;
    if (!VE?.isConfigSupported) return true;
    const res = await VE.isConfigSupported({
      codec: 'avc1.42E01E',
      width: 1280,
      height: 720,
      framerate: 24,
      bitrate: 3_500_000,
    });
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

export interface BrowserExportCapabilities {
  webCodecs: boolean;
  fileSystemAccess: boolean;
  recommendedMode: 'stream-fs' | 'buffer-blob' | 'unsupported';
  warningMessage: string;
}

export function getBrowserExportCapabilities(): BrowserExportCapabilities {
  const w = typeof window !== 'undefined' ? (window as WebCodecsWindow) : undefined;
  const webCodecs = Boolean(w && typeof w.VideoEncoder !== 'undefined' && typeof w.AudioEncoder !== 'undefined');
  const fileSystemAccess = Boolean(w && typeof w.showSaveFilePicker === 'function');
  if (!webCodecs) {
    return {
      webCodecs: false,
      fileSystemAccess,
      recommendedMode: 'unsupported',
      warningMessage:
        'Trình duyệt hiện tại chưa hỗ trợ WebCodecs API (VideoEncoder/AudioEncoder). Vui lòng dùng Chrome/Edge desktop bản mới để xuất MP4 trực tiếp.',
    };
  }
  if (!fileSystemAccess) {
    return {
      webCodecs: true,
      fileSystemAccess: false,
      recommendedMode: 'buffer-blob',
      warningMessage:
        'Trình duyệt chưa hỗ trợ File System Access API (showSaveFilePicker); hệ thống sẽ tự động chuyển sang chế độ tải Blob MP4 qua bộ nhớ đệm.',
    };
  }
  return {
    webCodecs: true,
    fileSystemAccess: true,
    recommendedMode: 'stream-fs',
    warningMessage: '',
  };
}

/**
 * Hardware-accelerated MP4 H.264/AAC exporter powered by Vanilagy/mediabunny + WebCodecs.
 * Streams directly to disk via File System Access API (`showSaveFilePicker`) when supported
 * to prevent RAM bloat on long videos, falling back cleanly to BufferTarget Blob.
 */
export async function exportCanvasWithMediabunnyMp4(
  options: WebCodecsExportOptions
): Promise<WebCodecsExportResult> {
  const {
    canvas,
    durationSec,
    fps = 30,
    audioBuffer = null,
    filename = 'synapes-studio-export.mp4',
    preferFileSystemPicker = true,
    onRenderFrame,
    onProgress,
  } = options;

  if (!isWebCodecsExportSupported()) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ WebCodecs VideoEncoder/AudioEncoder để xuất MP4 trực tiếp.');
  }

  const safeFps = Math.max(15, Math.min(60, Math.round(fps)));
  const totalFrames = Math.max(1, Math.round(Math.max(1, durationSec) * safeFps));
  const frameDurationSec = 1 / safeFps;

  let writableStream: FileSystemWritableFileStream | null = null;
  let streamTargetBytes = 0;

  const win = typeof window !== 'undefined' ? (window as WebCodecsWindow) : undefined;
  if (preferFileSystemPicker && typeof win?.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'MP4 Video (H.264 / AAC)',
            accept: { 'video/mp4': ['.mp4'] },
          },
        ],
      });
      writableStream = await handle.createWritable();
    } catch {
      writableStream = null;
    }
  }

  let target: StreamTarget | BufferTarget;
  if (writableStream) {
    const sink = new WritableStream<StreamTargetChunk>({
      async write(chunk) {
        streamTargetBytes += chunk.data.byteLength;
        await writableStream!.write({
          type: 'write',
          data: chunk.data,
          position: chunk.position,
        });
      },
      async close() {
        await writableStream!.close();
      },
      async abort() {
        await writableStream!.abort();
      },
    });
    target = new StreamTarget(sink, { chunked: true });
  } else {
    target = new BufferTarget();
  }

  const format = new Mp4OutputFormat({ fastStart: writableStream ? false : 'in-memory' });
  const output = new Output({ format, target });

  const videoSource = new CanvasSource(canvas, {
    codec: 'avc',
    quality: QUALITY_HIGH,
  });
  output.addVideoTrack(videoSource, { frameRate: safeFps });

  let audioSource: AudioBufferSource | null = null;
  if (audioBuffer) {
    audioSource = new AudioBufferSource({
      codec: 'aac',
      quality: QUALITY_HIGH,
    });
    output.addAudioTrack(audioSource);
  }

  await output.start();
  onProgress?.(5, 'Đang khởi tạo bộ mã hóa phần cứng WebCodecs H.264 + Mediabunny...');

  if (audioSource && audioBuffer) {
    await audioSource.add(audioBuffer);
  }

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
    const timestampSec = frameIdx * frameDurationSec;
    await onRenderFrame(frameIdx, timestampSec);
    await videoSource.add(timestampSec, frameDurationSec);
    if (frameIdx % Math.max(1, Math.floor(safeFps / 2)) === 0 || frameIdx === totalFrames - 1) {
      const pct = Math.min(95, Math.round(((frameIdx + 1) / totalFrames) * 90) + 5);
      onProgress?.(pct, `Đang mã hóa WebCodecs frame ${frameIdx + 1}/${totalFrames}...`);
    }
  }

  await output.finalize();
  const mimeType = await output.getMimeType().catch(() => 'video/mp4');
  onProgress?.(100, 'Hoàn tất đóng gói MP4 H.264/AAC chuẩn FastStart!');

  if (target instanceof BufferTarget) {
    const buf = target.buffer || new ArrayBuffer(0);
    const blob = new Blob([buf], { type: mimeType || 'video/mp4' });
    return {
      backend: 'mediabunny-buffer-blob',
      mimeType,
      byteLength: buf.byteLength,
      blob,
      filename,
    };
  }

  return {
    backend: 'mediabunny-stream-fs',
    mimeType,
    byteLength: streamTargetBytes,
    filename,
  };
}

export interface StitchClipInput {
  url: string;
  durationSec: number;
}

export interface StitchClipsMp4Options {
  width?: number;
  height?: number;
  fps?: number;
  crossfadeSec?: number;
  audioBuffer?: AudioBuffer | null;
  filename?: string;
  onProgress?: (percent: number, message: string) => void;
}

/**
 * Multi-Clip WebCodecs Master Stitcher:
 * Nạp lần lượt nhiều video clip (AI scene clips) vẽ vào Canvas 2D kèm crossfade mượt
 * và đóng gói thành 1 tệp Master MP4 H.264/AAC duy nhất bằng Mediabunny.
 */
export async function stitchVideoClipsToMp4(
  clips: StitchClipInput[],
  options: StitchClipsMp4Options = {}
): Promise<WebCodecsExportResult> {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error('Danh sách clip cần ghép nối không được để trống.');
  }
  if (!isWebCodecsExportSupported() || typeof document === 'undefined') {
    throw new Error('Trình duyệt hiện tại không hỗ trợ WebCodecs VideoEncoder/AudioEncoder để ghép Master MP4.');
  }

  const width = Math.max(320, Math.round(options.width || 1280));
  const height = Math.max(240, Math.round(options.height || 720));
  const fps = Math.max(15, Math.min(60, Math.round(options.fps || 30)));
  const crossfadeSec = Math.max(0, Math.min(1.0, options.crossfadeSec ?? 0.35));

  const validClips = clips
    .map((c) => ({ url: String(c.url || '').trim(), durationSec: Math.max(0.5, Number(c.durationSec) || 3) }))
    .filter((c) => Boolean(c.url));
  if (validClips.length === 0) {
    throw new Error('Không tìm thấy URL clip hợp lệ để ghép Master MP4.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo Canvas 2D cho trình ghép Master MP4.');
  }

  const videoEls = await Promise.all(
    validClips.map(
      (clip) =>
        new Promise<HTMLVideoElement>((resolve, reject) => {
          const v = document.createElement('video');
          v.crossOrigin = 'anonymous';
          v.muted = true;
          v.playsInline = true;
          v.preload = 'auto';
          v.onloadeddata = () => resolve(v);
          v.onerror = () => reject(new Error(`Không thể tải clip video để ghép: ${clip.url}`));
          v.src = clip.url;
        })
    )
  );

  const timeline: Array<{ idx: number; start: number; end: number }> = [];
  let cursor = 0;
  for (let i = 0; i < validClips.length; i += 1) {
    const start = cursor;
    const end = start + validClips[i].durationSec;
    timeline.push({ idx: i, start, end });
    cursor = end;
  }
  const totalDurationSec = cursor;

  const seekVideo = (video: HTMLVideoElement, localSec: number) =>
    new Promise<void>((resolve) => {
      const clamped = Math.max(0, Math.min((video.duration || 10) - 0.02, localSec));
      if (Math.abs(video.currentTime - clamped) < 0.015) {
        resolve();
        return;
      }
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked, { once: true });
      video.currentTime = clamped;
    });

  return await exportCanvasWithMediabunnyMp4({
    canvas,
    durationSec: totalDurationSec,
    fps,
    audioBuffer: options.audioBuffer ?? null,
    filename: options.filename || 'synapes-stitched-master.mp4',
    preferFileSystemPicker: false,
    onProgress: options.onProgress,
    onRenderFrame: async (_frameIdx, timestampSec) => {
      const seg =
        timeline.find((t) => timestampSec >= t.start && timestampSec < t.end) ||
        timeline[timeline.length - 1];
      const activeVideo = videoEls[seg.idx];
      await seekVideo(activeVideo, timestampSec - seg.start);

      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      ctx.drawImage(activeVideo, 0, 0, width, height);

      const elapsedInSeg = timestampSec - seg.start;
      if (seg.idx > 0 && crossfadeSec > 0 && elapsedInSeg < crossfadeSec) {
        const prevSeg = timeline[seg.idx - 1];
        const prevVideo = videoEls[prevSeg.idx];
        await seekVideo(prevVideo, prevSeg.end - prevSeg.start - 0.02);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, 1 - elapsedInSeg / crossfadeSec));
        ctx.drawImage(prevVideo, 0, 0, width, height);
        ctx.restore();
      }
    },
  });
}
