export type CinemaFramingMode = '16:9' | '9:16' | '4:5' | '4:3-pillarbox';

export interface FramingViewport {
  x: number;
  y: number;
  w: number;
  h: number;
  isPillarbox43: boolean;
}

/**
 * Computes exact viewport bounds inside the output canvas, supporting 4:3 classic cartoon
 * pillarbox inside a 16:9 frame (e.g. 960x720 centered inside 1280x720).
 */
export function computeFramingViewport(
  canvasW: number,
  canvasH: number,
  framingMode?: string
): FramingViewport {
  const safeW = Math.max(16, Math.round(canvasW || 1280));
  const safeH = Math.max(16, Math.round(canvasH || 720));
  if (framingMode === '4:3-pillarbox' && safeW > safeH) {
    const targetW = Math.min(safeW, Math.round((safeH * 4) / 3));
    const offsetX = Math.round((safeW - targetW) / 2);
    return {
      x: offsetX,
      y: 0,
      w: targetW,
      h: safeH,
      isPillarbox43: offsetX > 0,
    };
  }
  return {
    x: 0,
    y: 0,
    w: safeW,
    h: safeH,
    isPillarbox43: false,
  };
}

/**
 * Resolves exact video element seek timestamp respecting Mini-NLE sub-second trimStart/trimEnd
 * and Speed Ramp playbackRate (0.5x - 2.0x).
 */
export function resolveTrimmedVideoTime(
  localSceneTime: number,
  clipDuration: number,
  trimStartSec?: number,
  trimEndSec?: number,
  playbackRate?: number
): number {
  const safeClipDur = Number.isFinite(clipDuration) && clipDuration > 0.1 ? clipDuration : 5;
  const start = Math.max(0, Math.min(safeClipDur - 0.1, Number(trimStartSec) || 0));
  const rawEnd = Number(trimEndSec);
  const end =
    Number.isFinite(rawEnd) && rawEnd > start + 0.1
      ? Math.min(safeClipDur, rawEnd)
      : safeClipDur;
  const span = Math.max(0.1, end - start);
  const rate = Math.max(0.5, Math.min(2.0, Number(playbackRate) || 1));
  const scaledOffset = Math.max(0, Number(localSceneTime) || 0) * rate;
  return start + (scaledOffset % span);
}

export interface OpticalPassOptions {
  clockSec: number;
  lightingStyle?: string;
  cameraMotion?: string;
  isStaticKeyframe?: boolean;
}

/**
 * Renders lightweight 2D cinema optical passes ($0):
 * 1) Volumetric diagonal god-rays on backlit/golden-hour scenes,
 * 2) Shallow depth-of-field radial bokeh vignette to isolate foreground characters,
 * 3) Subtle directional motion streak when animating rapid pans on static keyframe stills.
 */
export function drawCinematicOpticalPass(
  ctx: CanvasRenderingContext2D,
  viewport: FramingViewport,
  options: OpticalPassOptions
): void {
  const { x, y, w, h } = viewport;
  const { clockSec = 0, lightingStyle = 'volumetric', cameraMotion = '', isStaticKeyframe = false } =
    options;

  ctx.save();
  if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  // 1. Diagonal Volumetric Sunbeams / God-Rays
  if (lightingStyle === 'volumetric' || lightingStyle === 'golden-hour') {
    const beamDrift = Math.sin(clockSec * 0.6) * (w * 0.04);
    const rayGrad = ctx.createLinearGradient(x + w * 0.15 + beamDrift, y, x + w * 0.75, y + h);
    const warmAlpha = lightingStyle === 'golden-hour' ? 0.14 : 0.09;
    rayGrad.addColorStop(0, `rgba(255, 232, 175, ${warmAlpha})`);
    rayGrad.addColorStop(0.55, `rgba(255, 240, 200, ${warmAlpha * 0.45})`);
    rayGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rayGrad;
    ctx.fillRect(x, y, w, h);
  }

  // 2. Shallow Depth-of-Field Bokeh Edge Falloff (subtle optical lens softness)
  const cx = x + w * 0.5;
  const cy = y + h * 0.48;
  const dofGrad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.32, cx, cy, Math.max(w, h) * 0.72);
  dofGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  dofGrad.addColorStop(0.72, 'rgba(0, 0, 0, 0.06)');
  dofGrad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
  ctx.fillStyle = dofGrad;
  ctx.fillRect(x, y, w, h);

  // 3. Subtle Directional Motion Streak for dynamic pans/zooms on keyframe stills
  if (isStaticKeyframe && (cameraMotion === 'fpv-zoom' || cameraMotion === 'pan-right' || cameraMotion === 'pan-left')) {
    const dir = cameraMotion === 'pan-left' ? -1 : 1;
    const streakGrad = ctx.createLinearGradient(
      dir > 0 ? x : x + w,
      y,
      dir > 0 ? x + w : x,
      y
    );
    streakGrad.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
    streakGrad.addColorStop(0.25, 'rgba(255, 255, 255, 0)');
    streakGrad.addColorStop(0.85, 'rgba(0, 0, 0, 0)');
    streakGrad.addColorStop(1, 'rgba(0, 0, 0, 0.08)');
    ctx.fillStyle = streakGrad;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}
