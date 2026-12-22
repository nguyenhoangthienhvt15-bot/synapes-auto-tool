import { FoleySfxCue, FoleySfxType, StoryboardScene } from '../types';

export interface FoleySfxCatalogItem {
  type: FoleySfxType;
  label: string;
  durationSec: number;
  keywords: RegExp;
}

export const FOLEY_SFX_CATALOG: FoleySfxCatalogItem[] = [
  {
    type: 'water_splash',
    label: 'Tỏm nước đầm lầy',
    durationSec: 0.75,
    keywords: /nước|ao|hồ|đầm lầy|splash|water|pond|lưỡi câu|mâm xôi|nhảy xuống|bơi/i,
  },
  {
    type: 'boing_stretch',
    label: 'Kéo căng bật nảy (Boing)',
    durationSec: 0.65,
    keywords: /kéo căng|súng cao su|bật|nảy|đàn hồi|slingshot|stretch|boing|phồng/i,
  },
  {
    type: 'whoosh_launch',
    label: 'Vút bay giữa không trung',
    durationSec: 0.55,
    keywords: /bay|lao|vút|xoay|tung|rơi|nhào lộn|launch|spin|whoosh|air/i,
  },
  {
    type: 'mud_slide',
    label: 'Trượt bùn & lá cây',
    durationSec: 0.85,
    keywords: /trượt|bùn|dốc|lá|skid|mud|slide|slope|đất/i,
  },
  {
    type: 'frog_croak',
    label: 'Tiếng ếch ộp hài hước',
    durationSec: 0.5,
    keywords: /ếch|ộp|túi thanh quản|croak|frog|ribbit|kêu/i,
  },
  {
    type: 'bonk_impact',
    label: 'Va chạm hoạt hình (Bonk)',
    durationSec: 0.4,
    keywords: /đụng|va|rớt|ngã|đập|trúng|bonk|crash|impact|cú đánh/i,
  },
  {
    type: 'creak_tension',
    label: 'Kéo dây / cành cây kẽo kẹt',
    durationSec: 0.65,
    keywords: /cành|dây|cần câu|cần trúc|siết|cuộn|giật|creak|rope|vine|rod/i,
  },
  {
    type: 'sparkle_victory',
    label: 'Lung linh chiến thắng',
    durationSec: 0.7,
    keywords: /chiến thắng|hân hoan|tỏa sáng|mỉm cười|lấp lánh|victory|grin|celebrat/i,
  },
  {
    type: 'suspense_sting',
    label: 'Nhấn hồi hộp / phát hiện',
    durationSec: 0.6,
    keywords: /rình|rắn|trăn|nghi ngờ|cò|giật mình|mặt nạ|night|snake|stork|suspense/i,
  },
];

export function inferFoleyCuesFromScene(
  visualPrompt: string,
  sfxHint?: string
): FoleySfxCue[] {
  const combined = `${String(visualPrompt || '')} ${String(sfxHint || '')}`.trim();
  const matched: FoleySfxCue[] = [];
  let offset = 0.25;

  for (const item of FOLEY_SFX_CATALOG) {
    if (item.keywords.test(combined)) {
      matched.push({
        id: `foley_${item.type}_${matched.length + 1}`,
        type: item.type,
        label: item.label,
        offsetSec: Number(offset.toFixed(2)),
        volume: 0.78,
      });
      offset = Math.min(2.2, offset + 0.65);
      if (matched.length >= 2) break;
    }
  }

  if (matched.length === 0) {
    matched.push({
      id: 'foley_whoosh_launch_1',
      type: 'whoosh_launch',
      label: 'Vút chuyển cảnh hoạt hình',
      offsetSec: 0.2,
      volume: 0.65,
    });
  }

  return matched;
}

function pseudoNoise(index: number): number {
  const x = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * Pure TypeScript 100% Free ($0) Cartoon Foley PCM Synthesizer.
 * Generates genuine non-silent finite waveforms (sine pitch sweeps, FM croaks, filtered splashes)
 * ready for AudioBuffer playback & WebCodecs AAC export.
 */
export function synthesizeFoleyPcm(
  type: FoleySfxType,
  sampleRate = 44100
): Float32Array {
  const meta = FOLEY_SFX_CATALOG.find((c) => c.type === type) || FOLEY_SFX_CATALOG[0];
  const length = Math.max(2048, Math.round(meta.durationSec * sampleRate));
  const out = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const norm = i / length;
    const attack = Math.min(1, t / 0.015);
    const decay = Math.exp(-norm * 4.2);
    const env = attack * decay;
    let sample = 0;

    switch (type) {
      case 'boing_stretch': {
        const freq = 190 + 340 * Math.pow(norm, 0.7) + 45 * Math.sin(2 * Math.PI * 18 * t);
        sample = Math.sin(2 * Math.PI * freq * t) * 0.72 * attack * Math.exp(-norm * 2.8);
        break;
      }
      case 'water_splash': {
        const dropFreq = 540 * Math.exp(-norm * 3.5) + 120;
        const droplet = Math.sin(2 * Math.PI * dropFreq * t) * 0.35 * Math.exp(-norm * 5.0);
        const splashNoise = pseudoNoise(i) * 0.65 * Math.exp(-norm * 3.6);
        sample = (droplet + splashNoise) * attack;
        break;
      }
      case 'whoosh_launch': {
        const sweep = 180 + 780 * Math.sin(Math.PI * norm);
        const air = pseudoNoise(i) * 0.45 * Math.sin(Math.PI * norm);
        sample = (Math.sin(2 * Math.PI * sweep * t) * 0.3 + air) * attack;
        break;
      }
      case 'mud_slide': {
        const grit = pseudoNoise(i) * 0.55 * (0.4 + 0.6 * Math.sin(Math.PI * norm));
        const squelch = Math.sin(2 * Math.PI * (220 - 110 * norm) * t) * 0.35;
        sample = (grit + squelch) * attack * Math.exp(-norm * 2.2);
        break;
      }
      case 'frog_croak': {
        const pulse = Math.max(0, Math.sin(2 * Math.PI * 16 * t));
        const base = 135 + 65 * Math.sin(Math.PI * norm);
        const mod = Math.sin(2 * Math.PI * 42 * t) * 35;
        sample = Math.sin(2 * Math.PI * (base + mod) * t) * (0.4 + 0.6 * pulse) * env * 0.8;
        break;
      }
      case 'bonk_impact': {
        const pitch = 420 * Math.exp(-norm * 9) + 95;
        sample = Math.sin(2 * Math.PI * pitch * t) * 0.85 * attack * Math.exp(-norm * 7.5);
        break;
      }
      case 'creak_tension': {
        const stickSlip = Math.sin(2 * Math.PI * (14 + 22 * norm) * t) > 0.1 ? 1 : 0.2;
        sample = Math.sin(2 * Math.PI * (310 + 90 * norm) * t) * stickSlip * 0.55 * env;
        break;
      }
      case 'sparkle_victory': {
        const chime =
          Math.sin(2 * Math.PI * 523.25 * t) * 0.32 +
          Math.sin(2 * Math.PI * 659.25 * t) * 0.3 +
          Math.sin(2 * Math.PI * 783.99 * t) * 0.28 +
          Math.sin(2 * Math.PI * 1046.5 * t) * 0.25;
        sample = chime * attack * Math.exp(-norm * 3.0);
        break;
      }
      case 'suspense_sting': {
        const bass = Math.sin(2 * Math.PI * (110 + 25 * Math.sin(8 * t)) * t) * 0.55;
        const dissonant = Math.sin(2 * Math.PI * 116.54 * t) * 0.45;
        sample = (bass + dissonant) * attack * Math.exp(-norm * 2.9);
        break;
      }
    }

    out[i] = Math.max(-0.98, Math.min(0.98, sample));
  }

  return out;
}

export async function previewFoleyCue(cue: FoleySfxCue): Promise<void> {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  try {
    const pcm = synthesizeFoleyPcm(cue.type, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
    buffer.copyToChannel(new Float32Array(pcm), 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1, cue.volume ?? 0.78));
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    src.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    void ctx.close().catch(() => {});
  }
}

export async function mixFoleyCuesToAudioBuffer(params: {
  totalDurationSec: number;
  clips: Array<{
    durationSec: number;
    foleyCues?: FoleySfxCue[];
  }>;
  sampleRate?: number;
}): Promise<AudioBuffer | null> {
  if (typeof window === 'undefined') return null;
  const OfflineCtx = window.OfflineAudioContext;
  if (!OfflineCtx) return null;

  const sampleRate = params.sampleRate || 44100;
  const totalSec = Math.max(1, Math.min(600, params.totalDurationSec || 1));
  const totalSamples = Math.max(sampleRate, Math.ceil(totalSec * sampleRate));
  const offline = new OfflineCtx(2, totalSamples, sampleRate);

  let cursorSec = 0;
  for (const clip of params.clips || []) {
    const clipDur = Math.max(0.2, Number(clip.durationSec) || 2);
    for (const cue of clip.foleyCues || []) {
      const startSec = cursorSec + Math.max(0, Math.min(clipDur - 0.1, Number(cue.offsetSec) || 0));
      if (startSec >= totalSec) continue;
      const pcm = synthesizeFoleyPcm(cue.type, sampleRate);
      const buf = offline.createBuffer(1, pcm.length, sampleRate);
      buf.copyToChannel(new Float32Array(pcm), 0);
      const src = offline.createBufferSource();
      src.buffer = buf;
      const gain = offline.createGain();
      gain.gain.value = Math.max(0.05, Math.min(1, cue.volume ?? 0.78));
      src.connect(gain);
      gain.connect(offline.destination);
      src.start(startSec);
    }
    cursorSec += clipDur;
  }

  try {
    return await offline.startRendering();
  } catch {
    return null;
  }
}

export function applyFoleyDefaultsToScenes(scenes: StoryboardScene[]): StoryboardScene[] {
  return (scenes || []).map((sc) => ({
    ...sc,
    foleyCues: sc.foleyCues && sc.foleyCues.length > 0 ? sc.foleyCues : inferFoleyCuesFromScene(sc.visualPrompt, sc.sfx),
  }));
}
