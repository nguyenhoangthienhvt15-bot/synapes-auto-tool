import {
  CameraMotionVector,
  ContinuityCheckCriterion,
  ContinuityCompatibilityReport,
  MultiAi3dDetailTier,
  Project,
  StoryboardScene,
  VideoContinuityBible,
} from '../types';
import { inferFoleyCuesFromScene } from '../utils/foleySfxEngine';
import {
  compileMultiAi3dSceneSpec,
  deriveDeterministic3dSeed,
} from './multiAi3dPromptOptimizer';

export const SEALED_SEGMENT_DURATION_SEC = 10;

const MATCH_CUT_VECTOR_MAP: Record<CameraMotionVector, CameraMotionVector> = {
  'dolly-in': 'dolly-in',
  'dolly-out': 'pan-right',
  orbit: 'dolly-in',
  'pan-right': 'pan-right',
  'pan-left': 'pan-left',
  'crane-up': 'dolly-out',
  'fpv-zoom': 'dolly-in',
};

export function computeMatchCutEntryVector(exitVector?: CameraMotionVector): CameraMotionVector {
  if (!exitVector) return 'dolly-in';
  return MATCH_CUT_VECTOR_MAP[exitVector] || 'dolly-in';
}

export function deriveSeriesSeed(seriesId: string, episodeIndex: number, sceneNumber = 1): number {
  const base = deriveDeterministic3dSeed(seriesId);
  const safeEp = Math.max(1, Math.round(Number(episodeIndex) || 1));
  const safeSc = Math.max(1, Math.round(Number(sceneNumber) || 1));
  return base + safeEp * 100 + safeSc;
}

/**
 * Strictly seals a storyboard to an exact total duration (default 10.0s).
 * Keeps 3–4 tight beats with contiguous startSec/endSec so exported source clips
 * never exceed the 10-second production seal.
 */
export function normalizeStoryboardToSealedDuration(
  scenes: StoryboardScene[],
  targetTotalSec = SEALED_SEGMENT_DURATION_SEC
): StoryboardScene[] {
  const safeTarget = Math.max(4, Math.min(10, Number(targetTotalSec) || SEALED_SEGMENT_DURATION_SEC));
  const source = Array.isArray(scenes) ? scenes.filter(Boolean) : [];
  if (source.length === 0) return [];

  // Keep at most 4 tight beats for a 10s sealed micro-episode (e.g. 2.5s × 4 = 10.0s)
  let selected = source;
  if (source.length > 4) {
    // Preserve opening beat, climax beats, and closing beat so continuity endpoints stay intact
    const lastIdx = source.length - 1;
    const midA = Math.max(1, Math.floor(lastIdx * 0.35));
    const midB = Math.max(midA + 1, Math.floor(lastIdx * 0.7));
    selected = [source[0], source[midA], source[midB], source[lastIdx]];
  }

  const count = selected.length;
  const rawWeights = selected.map((s) => {
    const d = Number(s.endSec || 0) - Number(s.startSec || 0);
    return d > 0.5 ? d : 2.5;
  });
  const sumWeights = rawWeights.reduce((a, b) => a + b, 0) || count * 2.5;

  let cursor = 0;
  return selected.map((sc, idx) => {
    const isLast = idx === count - 1;
    const rawAlloc = (rawWeights[idx] / sumWeights) * safeTarget;
    const clampedDur = isLast
      ? Number(Math.max(1.5, safeTarget - cursor).toFixed(1))
      : Number(Math.max(1.8, Math.min(safeTarget - cursor - (count - 1 - idx) * 1.8, rawAlloc)).toFixed(1));
    const startSec = Number(cursor.toFixed(1));
    const endSec = isLast ? Number(safeTarget.toFixed(1)) : Number((startSec + clampedDur).toFixed(1));
    cursor = endSec;

    return {
      ...sc,
      id: idx + 1,
      sceneNumber: idx + 1,
      startSec,
      endSec,
      timeRange: `${startSec.toFixed(1)}s - ${endSec.toFixed(1)}s`,
    };
  });
}

function inferEnvironmentAnchor(project: Project): string {
  const joined = `${project.title} ${(project.storyboard || []).map((s) => s.visualPrompt).join(' ')}`;
  if (/đầm\s*lầy|ao\s*sen|bờ\s*ao|ếch|swamp|pond|lotus/i.test(joined)) {
    return 'sunlit wetland pond, muddy reed bank, glowing green lotus leaves, misty forest backdrop';
  }
  if (/rừng|forest|cây|suối|thác/i.test(joined)) {
    return 'lush enchanted 3D forest, mossy stones, volumetric sunbeams through canopy';
  }
  if (/thành\s*phố|city|cyber|phố|đêm|neon/i.test(joined)) {
    return 'cinematic stylized 3D cityscape, wet reflective pavement, atmospheric rim lights';
  }
  return `consistent stylized 3D world matching "${project.title.slice(0, 64)}"`;
}

function inferColorPaletteAnchor(lighting: VideoContinuityBible['lightingMood']): string {
  switch (lighting) {
    case 'golden-hour':
      return 'warm amber sunlight, emerald foliage, soft cream highlights';
    case 'cyberpunk':
      return 'deep twilight teal, cool cyan shadows, warm amber focal accents';
    case 'rembrandt':
      return 'rich cinematic shadows, warm golden key, forest emerald midtones';
    case 'studio-clean':
      return 'clean balanced daylight, vibrant character saturation, soft neutral fill';
    default:
      return 'volumetric golden-emerald daylight, crisp specular highlights, soft bokeh';
  }
}

/**
 * Extracts a deterministic Continuity Bible snapshot from an existing project
 * so the next 10-second episode inherits exact characters, framing, lighting,
 * seed family, camera exit->entry match-cut vector, and terminal frame.
 */
export function extractProjectContinuityBible(
  project: Project,
  terminalFrameOverride?: string
): VideoContinuityBible {
  const existing = project.continuityBible;
  const scenes = project.storyboard || [];
  const lastScene = scenes[scenes.length - 1];

  const seriesId =
    existing?.seriesId ||
    `SER_${String(project.id || 'SYNAPES')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(-8)
      .toUpperCase()}`;
  const seriesTitle =
    existing?.seriesTitle ||
    project.title.replace(/\s*[•|-]\s*Tập\s*\d+.*$/i, '').trim() ||
    'Chuỗi Video 3D 10s';
  const episodeIndex = Math.max(1, Math.round(Number(existing?.episodeIndex) || 1));
  const seedBase = existing?.seedBase || deriveDeterministic3dSeed(seriesId);

  const lightingMood: VideoContinuityBible['lightingMood'] =
    lastScene?.lightingStyle || existing?.lightingMood || 'golden-hour';
  const framingMode: VideoContinuityBible['framingMode'] =
    project.framingMode || existing?.framingMode || (project.aspectRatio === '9:16' ? '9:16' : '16:9');
  const cameraExitVector: CameraMotionVector =
    lastScene?.cameraMotion || existing?.cameraExitVector || 'dolly-in';
  const recommendedEntryVector = computeMatchCutEntryVector(cameraExitVector);

  const terminalFrameUrl =
    String(terminalFrameOverride || '').trim() ||
    String(lastScene?.endFrameImageUrl || '').trim() ||
    String(lastScene?.imageUrl || '').trim() ||
    String(existing?.terminalFrameUrl || '').trim() ||
    (typeof project.thumbnailUrl === 'string' && /^(?:data:image\/|https:\/\/|\/)/.test(project.thumbnailUrl)
      ? project.thumbnailUrl
      : '');

  const characterNames = Array.from(
    new Set(
      [
        ...(project.characterSheets || []).map((c) => c.name),
        ...(project.characterActors || []).map((c) => c.name),
        ...(existing?.characterNames || []),
      ]
        .map((n) => String(n || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 4);

  const terminalNarrativeBeat =
    String(lastScene?.headline || lastScene?.visualPrompt || existing?.terminalNarrativeBeat || project.title)
      .trim()
      .slice(0, 180);

  const nextEpisodeHook =
    existing?.nextEpisodeHook ||
    `Tiếp nối tức thì sau khoảnh khắc "${terminalNarrativeBeat.slice(0, 80)}" với góc máy ${recommendedEntryVector} giữ nguyên bối cảnh & nhân vật.`;

  return {
    seriesId,
    seriesTitle,
    episodeIndex,
    parentProjectId: existing?.parentProjectId,
    sealedDurationSec: project.sealedDurationSec || SEALED_SEGMENT_DURATION_SEC,
    seedBase,
    environmentAnchor: existing?.environmentAnchor || inferEnvironmentAnchor(project),
    colorPaletteAnchor: existing?.colorPaletteAnchor || inferColorPaletteAnchor(lightingMood),
    lightingMood,
    framingMode,
    model3dStyle: project.model3dStyle || existing?.model3dStyle,
    pantomimeMode: Boolean(project.pantomimeMode ?? existing?.pantomimeMode),
    cameraExitVector,
    recommendedEntryVector,
    terminalFrameUrl: terminalFrameUrl || undefined,
    terminalNarrativeBeat,
    nextEpisodeHook,
    audioMotif: project.musicTrack?.name || existing?.audioMotif || 'Nhạc Nền 3D Studio',
    characterNames,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Evaluates how seamlessly Episode N and Episode N+1 connect across 6 verifiable axes (0–100).
 */
export function evaluateContinuityCompatibility(
  prevProject: Project,
  nextProject: Project
): ContinuityCompatibilityReport {
  const prevBible = extractProjectContinuityBible(prevProject);
  const nextBible = extractProjectContinuityBible(nextProject);
  const criteria: ContinuityCheckCriterion[] = [];
  const recommendations: string[] = [];

  // 1. Series Chain Link (20 pts)
  const sameSeries = prevBible.seriesId === nextBible.seriesId;
  const sequentialEp =
    nextBible.parentProjectId === prevProject.id ||
    (sameSeries && nextBible.episodeIndex === prevBible.episodeIndex + 1);
  const seriesScore = sameSeries && sequentialEp ? 20 : sameSeries ? 14 : 0;
  criteria.push({
    id: 'seriesChainLink',
    label: 'Liên kết mã chuỗi & thứ tự Tập',
    score: seriesScore,
    maxScore: 20,
    passed: seriesScore >= 14,
    detail: sameSeries
      ? `Cùng Series ${prevBible.seriesId} (Tập ${prevBible.episodeIndex} → Tập ${nextBible.episodeIndex})`
      : 'Khác Series ID — chưa gắn cầu nối Continuity chính thức',
  });
  if (seriesScore < 20) {
    recommendations.push('Tạo Tập tiếp theo từ nút "Tạo Tập Tiếp Theo (10s Liên Kết)" để khóa chung Series ID.');
  }

  // 2. Framing & Aspect Ratio Lock (15 pts)
  const sameAspect = prevProject.aspectRatio === nextProject.aspectRatio;
  const sameFraming = prevBible.framingMode === nextBible.framingMode;
  const framingScore = sameAspect && sameFraming ? 15 : sameAspect ? 8 : 0;
  criteria.push({
    id: 'framingAndAspectLock',
    label: 'Đồng nhất tỷ lệ & khung hình',
    score: framingScore,
    maxScore: 15,
    passed: framingScore === 15,
    detail: sameFraming
      ? `Khớp tuyệt đối ${prevProject.aspectRatio} / ${prevBible.framingMode}`
      : `Lệch khung hình (${prevBible.framingMode} vs ${nextBible.framingMode})`,
  });
  if (framingScore < 15) {
    recommendations.push(`Đồng bộ framingMode về "${prevBible.framingMode}" để tránh nhảy viền khi ghép nối.`);
  }

  // 3. Character Cast Overlap (20 pts)
  const prevChars = new Set(prevBible.characterNames.map((c) => c.toLowerCase()));
  const nextChars = new Set(nextBible.characterNames.map((c) => c.toLowerCase()));
  let sharedChars = 0;
  prevChars.forEach((c) => {
    if (nextChars.has(c)) sharedChars += 1;
  });
  const unionChars = new Set([...prevChars, ...nextChars]).size;
  const charScore =
    unionChars === 0
      ? 12
      : Math.round((sharedChars / Math.max(1, Math.min(prevChars.size || 1, nextChars.size || 1))) * 20);
  criteria.push({
    id: 'characterCastOverlap',
    label: 'Khóa đồng bộ dàn nhân vật 3D',
    score: Math.min(20, charScore),
    maxScore: 20,
    passed: charScore >= 15,
    detail:
      unionChars === 0
        ? 'Chưa khai báo Character Sheet — khuyến nghị khóa ảnh nhân vật'
        : `Trùng khớp ${sharedChars}/${prevChars.size} nhân vật chủ chốt`,
  });
  if (charScore < 15) {
    recommendations.push('Giữ nguyên danh sách Character Sheet từ Tập trước để tránh biến dạng khuôn mặt.');
  }

  // 4. Visual Lighting, Pantomime & 3D Style (15 pts)
  const sameLighting = prevBible.lightingMood === nextBible.lightingMood;
  const samePantomime = Boolean(prevProject.pantomimeMode) === Boolean(nextProject.pantomimeMode);
  const sameStyle = (prevProject.model3dStyle || 'pixar-cgi') === (nextProject.model3dStyle || 'pixar-cgi');
  const visualScore = (sameLighting ? 6 : 2) + (samePantomime ? 5 : 0) + (sameStyle ? 4 : 0);
  criteria.push({
    id: 'visualLightingAndStyle',
    label: 'Đồng nhất ánh sáng & phong cách 3D',
    score: visualScore,
    maxScore: 15,
    passed: visualScore >= 11,
    detail: `Lighting: ${prevBible.lightingMood} → ${nextBible.lightingMood} • Pantomime: ${samePantomime ? 'Khớp' : 'Lệch'}`,
  });
  if (visualScore < 11) {
    recommendations.push('Giữ chung lightingStyle và chế độ Kịch câm/Thoại giữa các tập nối tiếp.');
  }

  // 5. Terminal Frame -> Entry Start-Frame Bridge (15 pts)
  const firstNextScene = nextProject.storyboard?.[0];
  const hasStartFrameBridge = Boolean(
    firstNextScene?.imageUrl ||
      firstNextScene?.referenceImageUrls?.length ||
      nextBible.terminalFrameUrl ||
      prevBible.terminalFrameUrl
  );
  const exactBridgeMatch = Boolean(
    prevBible.terminalFrameUrl &&
      (firstNextScene?.imageUrl === prevBible.terminalFrameUrl ||
        firstNextScene?.referenceImageUrls?.includes(prevBible.terminalFrameUrl))
  );
  const frameScore = exactBridgeMatch ? 15 : hasStartFrameBridge ? 10 : 4;
  criteria.push({
    id: 'terminalToEntryFrameBridge',
    label: 'Cầu nối khung hình cuối Tập N → đầu Tập N+1',
    score: frameScore,
    maxScore: 15,
    passed: frameScore >= 10,
    detail: exactBridgeMatch
      ? 'Đã khóa chính xác End-Frame Tập trước làm Start-Frame Cảnh #1 Tập sau'
      : hasStartFrameBridge
        ? 'Có khung hình tham chiếu đồng bộ giữa hai tập'
        : 'Chưa có ảnh khung cuối — hãy Vẽ Keyframe hoặc trích khung cuối trước khi render',
  });
  if (frameScore < 15) {
    recommendations.push('Bật Auto-Chain / chụp khung cuối Tập N để khóa điểm vào Cảnh #1 của Tập N+1.');
  }

  // 6. Camera Match-Cut & 10s Production Seal (15 pts)
  const prevDur =
    prevProject.storyboard?.reduce((acc, s) => Math.max(acc, s.endSec || 0), 0) || prevProject.duration || 0;
  const nextDur =
    nextProject.storyboard?.reduce((acc, s) => Math.max(acc, s.endSec || 0), 0) || nextProject.duration || 0;
  const bothSealed10s = prevDur > 0 && prevDur <= 10.5 && nextDur > 0 && nextDur <= 10.5;
  const entryMatchesCut =
    !firstNextScene?.cameraMotion || firstNextScene.cameraMotion === prevBible.recommendedEntryVector;
  const sealScore = (bothSealed10s ? 9 : 3) + (entryMatchesCut ? 6 : 2);
  criteria.push({
    id: 'cameraAndDurationSeal',
    label: 'Niêm phong 10 giây & Match-Cut Camera',
    score: sealScore,
    maxScore: 15,
    passed: sealScore >= 11,
    detail: `Thời lượng ${prevDur.toFixed(1)}s → ${nextDur.toFixed(1)}s • Camera vào: ${firstNextScene?.cameraMotion || 'auto'} (gợi ý ${prevBible.recommendedEntryVector})`,
  });
  if (!bothSealed10s) {
    recommendations.push('Niêm phong cả hai tập về chuẩn ≤ 10.0s để giữ nhịp dựng và tiết kiệm tài nguyên AI.');
  }

  const totalScore = criteria.reduce((sum, c) => sum + c.score, 0);
  const grade: ContinuityCompatibilityReport['grade'] =
    totalScore >= 85 ? 'seamless' : totalScore >= 68 ? 'good' : totalScore >= 45 ? 'partial' : 'mismatch';

  return {
    totalScore,
    grade,
    criteria,
    recommendations,
  };
}

/**
 * Generates Episode N+1 (strictly sealed to 10.0s) chained directly from Episode N,
 * carrying over Continuity Bible, Character Sheets, framing, lighting, BGM,
 * terminal-frame bridge, deterministic seed family, and Multi-AI 3D micro-detail specs.
 */
export function buildNextLinked10sEpisodeProject(params: {
  parentProject: Project;
  nextBeatConcept?: string;
  terminalFrameUrl?: string;
  detailTier?: MultiAi3dDetailTier;
}): Project {
  const { parentProject, nextBeatConcept, terminalFrameUrl } = params;
  const detailTier: MultiAi3dDetailTier =
    params.detailTier || parentProject.multiAi3dDetailTier || 'ultra-micro-3d';
  const parentBible = extractProjectContinuityBible(parentProject, terminalFrameUrl);
  const nextEpIdx = parentBible.episodeIndex + 1;
  const nextTitleBase = parentBible.seriesTitle;
  const nextConcept =
    String(nextBeatConcept || '').trim() ||
    `Diễn biến tiếp nối Tập ${nextEpIdx} sau cao trào "${parentBible.terminalNarrativeBeat.slice(0, 72)}"`;

  const nextBible: VideoContinuityBible = {
    ...parentBible,
    episodeIndex: nextEpIdx,
    parentProjectId: parentProject.id,
    sealedDurationSec: SEALED_SEGMENT_DURATION_SEC,
    terminalFrameUrl: parentBible.terminalFrameUrl,
    terminalNarrativeBeat: nextConcept,
    nextEpisodeHook: `Mở khóa chuyển cảnh sang Tập ${nextEpIdx + 1} (10s liên kết)`,
    updatedAt: new Date().toISOString(),
  };

  const entryMotion = parentBible.recommendedEntryVector;
  const lighting = parentBible.lightingMood;
  const charAnchorStr = (parentProject.characterSheets || [])
    .map((c) => `${c.name} (${c.visualAnchor})`)
    .slice(0, 4)
    .join('; ');
  const charPrefix = charAnchorStr ? `Locked 3D cast: ${charAnchorStr}. ` : '';
  const sharedRefs = [
    ...(parentBible.terminalFrameUrl ? [parentBible.terminalFrameUrl] : []),
    ...(parentProject.characterSheets || []).map((c) => c.referenceImageUrl).filter(Boolean),
  ].slice(0, 4);
  const allCharIds = (parentProject.characterSheets || []).map((c) => c.id);

  const beatDefs: Array<{
    headline: string;
    cameraAngle: StoryboardScene['cameraAngle'];
    cameraMotion: CameraMotionVector;
    action: string;
    sfxHint: string;
  }> = [
    {
      headline: `Tập ${nextEpIdx} • Nối khung Match-Cut (0–2.5s)`,
      cameraAngle: 'two-shot',
      cameraMotion: entryMotion,
      action: `Seamless direct continuation from previous episode ending (${parentBible.terminalNarrativeBeat.slice(0, 90)}). ${nextConcept}, immediate physical reaction in ${parentBible.environmentAnchor}`,
      sfxHint: 'whoosh launch creak setup',
    },
    {
      headline: `Tập ${nextEpIdx} • Đặc tả chi tiết 3D (2.5–5.0s)`,
      cameraAngle: 'close-up-speaker',
      cameraMotion: 'fpv-zoom',
      action: `Close-up expressive 3D acting and tactile prop interaction advancing ${nextConcept}, glistening PBR micro-details, shallow DOF bokeh`,
      sfxHint: 'boing stretch sparkle tension',
    },
    {
      headline: `Tập ${nextEpIdx} • Cao trào hành động (5.0–7.5s)`,
      cameraAngle: 'over-the-shoulder',
      cameraMotion: 'pan-right',
      action: `Dynamic comedic physical twist peak for ${nextConcept}, crisp secondary motion, directional shutter motion blur, full environmental continuity`,
      sfxHint: 'mud slide water splash bonk impact',
    },
    {
      headline: `Tập ${nextEpIdx} • Móc nối sang Tập ${nextEpIdx + 1} (7.5–10.0s)`,
      cameraAngle: 'shot-reverse-shot',
      cameraMotion: 'dolly-out',
      action: `Expressive cliffhanger reaction beat closing Episode ${nextEpIdx} in ${parentBible.environmentAnchor}, clean end-frame pose ready to bridge into Episode ${nextEpIdx + 1}`,
      sfxHint: 'frog croak suspense sting',
    },
  ];

  const baseId = `proj_ep${nextEpIdx}_${Date.now()}`;
  const rawScenes: StoryboardScene[] = beatDefs.map((b, idx) => {
    const startSec = Number((idx * 2.5).toFixed(1));
    const endSec = Number(((idx + 1) * 2.5).toFixed(1));
    const visualPrompt = `${charPrefix}${b.action}`.trim();
    const continuitySeed = deriveSeriesSeed(parentBible.seriesId, nextEpIdx, idx + 1);
    return {
      id: idx + 1,
      sceneNumber: idx + 1,
      timeRange: `${startSec.toFixed(1)}s - ${endSec.toFixed(1)}s`,
      startSec,
      endSec,
      headline: b.headline,
      voiceover: '',
      visualPrompt,
      imageUrl: idx === 0 && parentBible.terminalFrameUrl ? parentBible.terminalFrameUrl : undefined,
      referenceImageUrls: sharedRefs.length > 0 ? sharedRefs : undefined,
      characterIds: allCharIds.length > 0 ? allCharIds : undefined,
      cameraAngle: b.cameraAngle,
      cameraMotion: b.cameraMotion,
      lightingStyle: lighting,
      subtitleStyle: parentProject.pantomimeMode ? 'off' : 'netflix',
      subtitlePosition: 'bottom',
      transition: idx === 0 ? 'cut' : 'crossfade',
      sfx: b.sfxHint,
      foleyCues: inferFoleyCuesFromScene(visualPrompt, b.sfxHint),
      generateNativeAudio: true,
      continuitySeed,
      editSkillPreset: parentProject.editSkillPreset || (parentProject.pantomimeMode ? 'slapstick-pantomime-3d' : 'storytelling-3d'),
    };
  });

  const nextProject: Project = {
    ...parentProject,
    id: baseId,
    title: `${nextTitleBase} • Tập ${nextEpIdx} (10s Liên Kết)`,
    status: 'pending_approval',
    duration: SEALED_SEGMENT_DURATION_SEC,
    sealedDurationSec: SEALED_SEGMENT_DURATION_SEC,
    multiAi3dDetailTier: detailTier,
    continuityBible: nextBible,
    videoUrl: '',
    thumbnailUrl: parentBible.terminalFrameUrl || parentProject.thumbnailUrl,
    storyboard: normalizeStoryboardToSealedDuration(rawScenes, SEALED_SEGMENT_DURATION_SEC),
    createdAt: new Date().toISOString(),
    publishedUrls: undefined,
  };

  // Pre-compile Multi-AI 3D micro-detail specs on every scene so UI & Video AI use them immediately
  nextProject.storyboard = nextProject.storyboard.map((sc, idx) => {
    const spec = compileMultiAi3dSceneSpec({
      scene: sc,
      project: nextProject,
      detailTier,
      continuityBible: nextBible,
      prevScene: idx > 0 ? nextProject.storyboard[idx - 1] : undefined,
    });
    return {
      ...sc,
      negativePrompt: spec.negativePrompt,
      continuitySeed: spec.continuitySeed,
      multiAi3dSpec: spec,
    };
  });

  return nextProject;
}

/**
 * Collects all projects belonging to the same linked series, sorted by episodeIndex ascending.
 */
export function collectOrderedSeriesChain(
  allProjects: Project[],
  anchorProject: Project
): Project[] {
  const anchorBible = extractProjectContinuityBible(anchorProject);
  const matched = (allProjects || []).filter((p) => {
    if (p.id === anchorProject.id) return true;
    const b = p.continuityBible;
    if (!b) return false;
    return (
      b.seriesId === anchorBible.seriesId ||
      b.parentProjectId === anchorProject.id ||
      anchorBible.parentProjectId === p.id
    );
  });

  const deduped = Array.from(new Map(matched.map((p) => [p.id, p])).values());
  return deduped.sort((a, b) => {
    const epA = a.continuityBible?.episodeIndex || 1;
    const epB = b.continuityBible?.episodeIndex || 1;
    if (epA !== epB) return epA - epB;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}
