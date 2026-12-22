import {
  AIProviderConfig,
  CameraMotionVector,
  MultiAi3dDetailProfile,
  MultiAi3dDetailTier,
  Project,
  StoryboardScene,
  VideoAiEngineProvider,
  VideoContinuityBible,
} from '../types';

export interface MultiAiStageAssignment {
  stage: 'director-script' | 'keyframe-3d' | 'video-motion-3d';
  label: string;
  providerName: string;
  modelName: string;
  status: 'ready-free' | 'ready-byok' | 'local-fallback';
  detail: string;
}

export interface MultiAi3dExecutionPlan {
  detailTier: MultiAi3dDetailTier;
  sealedDurationSec: number;
  subClipCount: number;
  avgSubClipSec: number;
  averageDetailScore: number;
  stages: MultiAiStageAssignment[];
}

export function deriveDeterministic3dSeed(seedKey: string): number {
  const raw = String(seedKey || 'synapes_3d_default').trim();
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const positive = h >>> 0;
  return 100000 + (positive % 8900000);
}

function resolveGeometryLockSpec(
  project: Project,
  scene: StoryboardScene,
  detailTier: MultiAi3dDetailTier
): string {
  const sheets = Array.isArray(project.characterSheets) ? project.characterSheets : [];
  const activeIds = new Set(scene.characterIds || []);
  const matchedSheets =
    activeIds.size > 0
      ? sheets.filter((c) => activeIds.has(c.id))
      : sheets.slice(0, 4);

  const anchors = matchedSheets
    .map((c) => `${c.name}: ${c.visualAnchor}`)
    .filter(Boolean)
    .slice(0, 4);

  const styleTag =
    project.model3dStyle === '3d-claymation'
      ? 'tactile handcrafted 3D stop-motion claymation character rig, subtle fingerprint micro-relief, miniature studio diorama lens'
      : project.model3dStyle === 'cel-shading-npr'
        ? 'stylized 3D cel-shaded anime NPR character rig, crisp ink rim lines, expressive silhouette'
        : project.model3dStyle === '3d-isometric'
          ? 'precision 3D isometric miniature diorama geometry, crisp bevel edges, clean architectural scale'
          : project.model3dStyle === 'low-poly-3d'
            ? 'stylized faceted low-poly 3D art direction, sharp geometric planes, vibrant palette harmony'
            : project.model3dStyle === 'stylized-3d'
              ? 'stylized cinematic 3D Unreal/Blender PBR character rig, sculpted micro-anatomy, hand-painted roughness detail'
              : 'Pixar/DreamWorks theatrical 3D CGI character rig, appealing rounded silhouette, consistent limb proportions, anatomically accurate hands/fingers';

  const microLock =
    detailTier === 'ultra-micro-3d'
      ? 'locked facial topology, symmetric eye catchlights, rigid prop contact without clipping'
      : detailTier === 'cinema-pbr-3d'
        ? 'consistent face & silhouette geometry across frames'
        : 'stable 3D character proportions';

  return [
    styleTag,
    microLock,
    anchors.length > 0 ? `locked cast [${anchors.join(' | ')}]` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function resolvePbrMaterialSpec(detailTier: MultiAi3dDetailTier, pantomime?: boolean): string {
  if (detailTier === 'ultra-micro-3d') {
    return [
      'physically-based PBR shaders',
      'translucent subsurface scattering (SSS) on skin/foliage/fruits',
      'micro-specular wet surface roughness maps',
      'groomed fur/feather/scale normal micro-relief',
      'soft contact ambient occlusion',
      pantomime ? 'expressive glossy cornea highlights' : '',
    ]
      .filter(Boolean)
      .join(', ');
  }
  if (detailTier === 'cinema-pbr-3d') {
    return 'tactile PBR materials, subsurface scattering, crisp specular reflections, layered micro-textures';
  }
  return 'clean stylized 3D PBR shading, soft specular highlights';
}

function resolveLightingSpec(
  sceneLighting: StoryboardScene['lightingStyle'],
  continuityBible?: VideoContinuityBible
): string {
  const effective = sceneLighting || continuityBible?.lightingMood || 'volumetric';
  const paletteHint = continuityBible?.colorPaletteAnchor
    ? `, locked color palette: ${continuityBible.colorPaletteAnchor}`
    : '';
  switch (effective) {
    case 'golden-hour':
      return `warm golden-hour rim backlighting, diagonal volumetric sunbeams, soft green bounce fill${paletteHint}`;
    case 'cyberpunk':
      return `moody low-key cool dark-teal twilight key light, crisp cyan rim separation, atmospheric haze${paletteHint}`;
    case 'rembrandt':
      return `cinematic Rembrandt key-to-fill contrast, soft forest mist depth separation${paletteHint}`;
    case 'studio-clean':
      return `balanced three-point studio softbox lighting, crisp catchlights, clean shadow rolloff${paletteHint}`;
    default:
      return `volumetric global illumination, diagonal god-rays, atmospheric depth scattering${paletteHint}`;
  }
}

function resolveOpticalLensSpec(
  scene: StoryboardScene,
  project: Project,
  prevScene?: StoryboardScene,
  continuityBible?: VideoContinuityBible
): string {
  const motion: CameraMotionVector =
    scene.cameraMotion || continuityBible?.recommendedEntryVector || 'dolly-in';
  const angle = scene.cameraAngle || 'two-shot';
  const lens =
    angle === 'close-up-speaker'
      ? '85mm macro prime lens, f/1.8 creamy shallow DOF bokeh'
      : angle === 'over-the-shoulder'
        ? '50mm cinema prime, foreground OTS rack-focus shallow DOF'
        : '35mm anamorphic theatrical lens, natural depth of field bokeh';
  const framing =
    project.framingMode === '4:3-pillarbox'
      ? 'classic 4:3 centered theatrical framing'
      : project.aspectRatio === '9:16'
        ? 'vertical 9:16 dynamic framing'
        : 'widescreen 16:9 cinema composition';
  const handoff =
    prevScene?.cameraMotion
      ? `match-cut momentum from previous ${prevScene.cameraMotion} into ${motion}`
      : continuityBible?.recommendedEntryVector
        ? `series match-cut entry ${continuityBible.recommendedEntryVector} -> ${motion}`
        : `smooth ${motion} camera move`;
  return `${lens}, ${framing}, ${handoff}`;
}

function resolvePhysicsMotionSpec(
  scene: StoryboardScene,
  project: Project,
  detailTier: MultiAi3dDetailTier
): string {
  const baseMotion = project.pantomimeMode
    ? 'expressive non-verbal pantomime acting, elastic squash-and-stretch comedy physics, exaggerated eye/brow timing'
    : 'natural character weight, grounded footsteps, expressive facial acting & eye contact';
  const secondary =
    detailTier === 'ultra-micro-3d'
      ? 'secondary motion on foliage/water ripples/feathers/props, 180-degree directional shutter motion blur, zero frame freezing'
      : 'fluid continuous motion, natural shutter motion blur';
  const sfxCue = scene.sfx ? `physical action synced to ${scene.sfx}` : '';
  return [baseMotion, secondary, sfxCue].filter(Boolean).join(', ');
}

function buildNegativeShieldPrompt(project: Project, detailTier: MultiAi3dDetailTier): string {
  const baseNeg = [
    'blurry',
    'lowres',
    'static slideshow',
    'morphing anatomy',
    'extra limbs',
    'extra fingers',
    'melted face',
    'identity flicker',
    'background warping',
    'jittering camera',
    'text overlay',
    'subtitles',
    'watermark',
    'logo',
    'cartoon 2d flat clip art',
  ];
  if (project.pantomimeMode) {
    baseNeg.push('talking mouth dialogue', 'speech bubbles', 'news ticker', 'HUD overlay');
  }
  if (detailTier === 'ultra-micro-3d') {
    baseNeg.push('plastic clay artifacts', 'blown highlights', 'broken prop grip');
  }
  return baseNeg.join(', ');
}

function adaptPromptForVideoAiProvider(params: {
  provider: VideoAiEngineProvider;
  coreAction: string;
  geometryLock: string;
  pbrMaterialSpec: string;
  lightingSpec: string;
  opticalLensSpec: string;
  physicsMotionSpec: string;
  continuityNote: string;
}): { adapterName: string; prompt: string } {
  const {
    provider,
    coreAction,
    geometryLock,
    pbrMaterialSpec,
    lightingSpec,
    opticalLensSpec,
    physicsMotionSpec,
    continuityNote,
  } = params;

  if (provider === 'comfyui-kaggle-gpu' || provider === 'wavespeed') {
    // Wan2.2 FLF2V / Wan2.1 excels with compact motion-first, visual-token dense prompt
    // Place continuityNote right after coreAction so series anchor is never truncated.
    return {
      adapterName: 'wan2.2-flf2v-motion-first',
      prompt: [
        coreAction,
        continuityNote,
        physicsMotionSpec,
        geometryLock,
        pbrMaterialSpec,
        lightingSpec,
        opticalLensSpec,
      ]
        .filter(Boolean)
        .join('. ')
        .slice(0, 1400),
    };
  }

  if (provider === 'zhipu-cogvideox') {
    // CogVideoX responds best to clean narrative sentences: Subject -> Continuity -> Action -> Environment -> Camera
    return {
      adapterName: 'cogvideox-structured-cinema',
      prompt: [
        `Scene: ${coreAction}.`,
        continuityNote ? `Continuity: ${continuityNote}.` : '',
        `3D Characters & Style: ${geometryLock}.`,
        `Materials & Light: ${pbrMaterialSpec}; ${lightingSpec}.`,
        `Camera & Motion: ${opticalLensSpec}; ${physicsMotionSpec}.`,
      ]
        .filter(Boolean)
        .join(' ')
        .slice(0, 1400),
    };
  }

  if (
    provider === 'kling-official' ||
    provider === 'runway' ||
    provider === 'google-veo' ||
    provider === 'fal-ai'
  ) {
    return {
      adapterName: `${provider}-theatrical-3d`,
      prompt: [
        coreAction,
        `[3D Geometry] ${geometryLock}`,
        `[PBR & Lighting] ${pbrMaterialSpec}, ${lightingSpec}`,
        `[Cinematography & Physics] ${opticalLensSpec}, ${physicsMotionSpec}`,
        continuityNote ? `[Series Continuity] ${continuityNote}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 1400),
    };
  }

  return {
    adapterName: 'universal-multi-ai-3d',
    prompt: [
      coreAction,
      geometryLock,
      pbrMaterialSpec,
      lightingSpec,
      opticalLensSpec,
      physicsMotionSpec,
      continuityNote,
    ]
      .filter(Boolean)
      .join(', ')
      .slice(0, 1250),
  };
}

/**
 * Compiles a 6-layer 3D Micro-Detail + Cross-Segment Continuity Video AI prompt
 * tailored to the active Video AI provider.
 */
export function compileMultiAi3dSceneSpec(params: {
  scene: StoryboardScene;
  project: Project;
  provider?: VideoAiEngineProvider;
  detailTier?: MultiAi3dDetailTier;
  continuityBible?: VideoContinuityBible;
  prevScene?: StoryboardScene;
}): MultiAi3dDetailProfile {
  const {
    scene,
    project,
    provider = 'comfyui-kaggle-gpu',
    prevScene,
  } = params;
  const continuityBible = params.continuityBible || project.continuityBible;
  const detailTier: MultiAi3dDetailTier =
    params.detailTier || project.multiAi3dDetailTier || 'ultra-micro-3d';

  const coreAction = String(scene.visualPrompt || scene.headline || project.title || '3D animated scene').trim();
  const geometryLock = resolveGeometryLockSpec(project, scene, detailTier);
  const pbrMaterialSpec = resolvePbrMaterialSpec(detailTier, project.pantomimeMode);
  const lightingSpec = resolveLightingSpec(scene.lightingStyle, continuityBible);
  const opticalLensSpec = resolveOpticalLensSpec(scene, project, prevScene, continuityBible);
  const physicsMotionSpec = resolvePhysicsMotionSpec(scene, project, detailTier);
  const negativePrompt = buildNegativeShieldPrompt(project, detailTier);

  const continuityNote = continuityBible
    ? `Series "${continuityBible.seriesTitle}" Ep.${continuityBible.episodeIndex}, environment: ${continuityBible.environmentAnchor}, carry forward from: ${continuityBible.terminalNarrativeBeat}`
    : '';

  const seedBase =
    continuityBible?.seedBase || deriveDeterministic3dSeed(`${project.id}:${project.title}`);
  const continuitySeed =
    Number.isFinite(Number(scene.continuitySeed)) && Number(scene.continuitySeed) > 0
      ? Math.round(Number(scene.continuitySeed))
      : seedBase + (continuityBible?.episodeIndex || 1) * 100 + (scene.sceneNumber || scene.id || 1);

  const adapted = adaptPromptForVideoAiProvider({
    provider,
    coreAction,
    geometryLock,
    pbrMaterialSpec,
    lightingSpec,
    opticalLensSpec,
    physicsMotionSpec,
    continuityNote,
  });

  // Compute deterministic 3D detail quality score (0-100)
  let detailScore = detailTier === 'ultra-micro-3d' ? 58 : detailTier === 'cinema-pbr-3d' ? 48 : 38;
  if ((project.characterSheets?.length || 0) > 0) detailScore += 14;
  if (scene.imageUrl || scene.customMediaUrl) detailScore += 10;
  if (scene.endFrameImageUrl) detailScore += 8;
  if (continuityBible) detailScore += 10;
  detailScore = Math.max(0, Math.min(100, detailScore));

  return {
    detailTier,
    geometryLock,
    pbrMaterialSpec,
    lightingSpec,
    opticalLensSpec,
    physicsMotionSpec,
    negativePrompt,
    providerAdapter: adapted.adapterName,
    compiledPrompt: adapted.prompt,
    continuitySeed,
    detailScore,
  };
}

/**
 * Produces a transparent 3-Stage Multi-AI orchestration plan for the project
 * (Director LLM -> Keyframe/Character 3D AI -> Video Motion AI) respecting 10s sealed duration.
 */
export function buildMultiAi3dExecutionPlan(
  project: Project,
  aiConfig: AIProviderConfig
): MultiAi3dExecutionPlan {
  const detailTier: MultiAi3dDetailTier = project.multiAi3dDetailTier || 'ultra-micro-3d';
  const scenes = project.storyboard || [];
  const totalSec =
    scenes.reduce((acc, s) => Math.max(acc, Number(s.endSec) || 0), 0) ||
    project.sealedDurationSec ||
    project.duration ||
    10;
  const sealedDurationSec = project.sealedDurationSec || Math.min(10, Math.max(2, Math.round(totalSec)));
  const subClipCount = Math.max(1, scenes.length || 4);
  const avgSubClipSec = Number((sealedDurationSec / subClipCount).toFixed(2));

  // Stage 1: Script & Continuity Director AI
  const activeLlm = aiConfig.activeProvider || aiConfig.mode || 'gemini';
  const llmKeyMap: Record<string, { name: string; model: string; hasKey: boolean }> = {
    gemini: {
      name: 'Google Gemini Director',
      model: aiConfig.gemini?.model || 'gemini-2.0-flash',
      hasKey: Boolean(aiConfig.gemini?.apiKey?.trim()),
    },
    openai: {
      name: 'OpenAI GPT Director',
      model: aiConfig.openai?.model || 'gpt-4o',
      hasKey: Boolean(aiConfig.openai?.apiKey?.trim()),
    },
    claude: {
      name: 'Anthropic Claude Director',
      model: aiConfig.claude?.model || 'claude-3-7-sonnet',
      hasKey: Boolean(aiConfig.claude?.apiKey?.trim()),
    },
    deepseek: {
      name: 'DeepSeek Director',
      model: aiConfig.deepseek?.model || 'deepseek-chat',
      hasKey: Boolean(aiConfig.deepseek?.apiKey?.trim()),
    },
    grok: {
      name: 'xAI Grok Director',
      model: aiConfig.grok?.model || 'grok-2',
      hasKey: Boolean(aiConfig.grok?.apiKey?.trim()),
    },
  };
  const chosenLlm = llmKeyMap[activeLlm] || llmKeyMap.gemini;

  // Stage 2: 3D Keyframe & Character Sheet AI
  const hasComfyWorker = Boolean(aiConfig.videoAiEngine?.workerUrl?.trim());
  const hasGeminiKey = Boolean(aiConfig.gemini?.apiKey?.trim());
  const hasHfKey = Boolean(aiConfig.threeDEngine?.apiKey?.trim());
  const keyframeStage: MultiAiStageAssignment = hasComfyWorker
    ? {
        stage: 'keyframe-3d',
        label: 'Tầng 2: Vẽ Keyframe & Khóa Nhân Vật 3D',
        providerName: 'ComfyUI Kaggle Dual-T4 (Flux + IPAdapter)',
        modelName: 'flux1-schnell-fp8 + IPAdapterFaceID',
        status: 'ready-free',
        detail: 'Miễn phí $0 trên GPU Kaggle, khóa khuôn mặt đa nhân vật',
      }
    : hasGeminiKey
      ? {
          stage: 'keyframe-3d',
          label: 'Tầng 2: Vẽ Keyframe & Khóa Nhân Vật 3D',
          providerName: 'Gemini 2.0 Flash Image (Multi-Ref)',
          modelName: 'gemini-2.0-flash-exp-image-generation',
          status: 'ready-byok',
          detail: 'Hỗ trợ truyền tới 4 ảnh tham chiếu nhân vật đồng bộ',
        }
      : hasHfKey
        ? {
            stage: 'keyframe-3d',
            label: 'Tầng 2: Vẽ Keyframe & Khóa Nhân Vật 3D',
            providerName: 'HuggingFace Inference (FLUX.1-schnell)',
            modelName: 'black-forest-labs/FLUX.1-schnell',
            status: 'ready-free',
            detail: 'Free Token $0 sinh Keyframe PBR 3D nhanh',
          }
        : {
            stage: 'keyframe-3d',
            label: 'Tầng 2: Vẽ Keyframe & Khóa Nhân Vật 3D',
            providerName: 'Three.js WebGL2 Studio ($0 Nội Bộ)',
            modelName: 'swampFrogStage3d / PBR Stage',
            status: 'local-fallback',
            detail: 'Render 3D WebGL2 cục bộ 0đ khi chưa gắn Key ảnh ngoài',
          };

  // Stage 3: Video AI Motion Engine
  const vidProvider: VideoAiEngineProvider = aiConfig.videoAiEngine?.provider || 'comfyui-kaggle-gpu';
  const hasVidKey = Boolean(aiConfig.videoAiEngine?.apiKey?.trim());
  const videoStage: MultiAiStageAssignment =
    vidProvider === 'comfyui-kaggle-gpu' && hasComfyWorker
      ? {
          stage: 'video-motion-3d',
          label: 'Tầng 3: Sinh Chuyển Động Video AI 3D',
          providerName: 'ComfyUI Kaggle 2×T4 (Wan2.2 FLF2V)',
          modelName: aiConfig.videoAiEngine?.modelId || 'wan2.2-flf2v-fp8',
          status: 'ready-free',
          detail: `Tự nối khung đầu-cuối Auto-Chain cho ${subClipCount} đoạn (${avgSubClipSec}s/đoạn)`,
        }
      : hasVidKey
        ? {
            stage: 'video-motion-3d',
            label: 'Tầng 3: Sinh Chuyển Động Video AI 3D',
            providerName: vidProvider,
            modelName: aiConfig.videoAiEngine?.modelId || vidProvider,
            status: 'ready-byok',
            detail: `Đóng gói 6 tầng chi tiết 3D + Negative Shield (${subClipCount} beat ≤ 10s)`,
          }
        : {
            stage: 'video-motion-3d',
            label: 'Tầng 3: Sinh Chuyển Động Video AI 3D',
            providerName: 'WebCodecs H.264 + 2.5D/3D Optical ($0)',
            modelName: 'Mediabunny + GL-Transitions + Foley DSP',
            status: 'local-fallback',
            detail: 'Xuất trực tiếp MP4 10s niêm phong trên trình duyệt, sẵn sàng nâng cấp Kaggle GPU',
          };

  const scores = scenes.map((sc, idx) =>
    compileMultiAi3dSceneSpec({
      scene: sc,
      project,
      provider: vidProvider,
      detailTier,
      prevScene: idx > 0 ? scenes[idx - 1] : undefined,
    }).detailScore
  );
  const averageDetailScore =
    scores.length > 0
      ? Math.round(scores.reduce((sum, n) => sum + n, 0) / scores.length)
      : detailTier === 'ultra-micro-3d'
        ? 68
        : 55;

  return {
    detailTier,
    sealedDurationSec,
    subClipCount,
    avgSubClipSec,
    averageDetailScore,
    stages: [
      {
        stage: 'director-script',
        label: 'Tầng 1: Đạo Diễn Kịch Bản & Continuity Bible',
        providerName: chosenLlm.hasKey ? chosenLlm.name : 'Synapes Continuity Director ($0 Nội Bộ)',
        modelName: chosenLlm.hasKey ? chosenLlm.model : 'deterministic-continuity-v2',
        status: chosenLlm.hasKey ? 'ready-byok' : 'local-fallback',
        detail: project.continuityBible
          ? `Khóa chuỗi Tập #${project.continuityBible.episodeIndex} (${project.continuityBible.seriesId})`
          : 'Khởi tạo Continuity DNA & khóa 10 giây chuẩn',
      },
      keyframeStage,
      videoStage,
    ],
  };
}
