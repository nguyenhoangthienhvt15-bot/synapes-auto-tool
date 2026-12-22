import {
  AspectRatio,
  CharacterSheetEntry,
  FreeImageKeyframeProvider,
  Project,
  StoryboardScene,
} from '../types';
import { getAuthHeaders } from './userProfileService';

export interface FreeImageProviderInfo {
  id: FreeImageKeyframeProvider;
  name: string;
  freeBadge: string;
  description: string;
  requiresApiKey: boolean;
  requiresWorkerUrl: boolean;
  supportsReferenceImage: boolean;
}

export const FREE_IMAGE_PROVIDERS: FreeImageProviderInfo[] = [
  {
    id: 'pollinations-flux',
    name: 'Pollinations Flux (0đ Public)',
    freeBadge: '$0 NO KEY',
    description: 'Sinh ảnh Keyframe chuẩn Pixar trực tiếp từ Flux công cộng không cần API Key.',
    requiresApiKey: false,
    requiresWorkerUrl: false,
    supportsReferenceImage: false,
  },
  {
    id: 'huggingface-flux',
    name: 'HuggingFace FLUX.1-schnell',
    freeBadge: '$0 FREE TOKEN',
    description: 'Chạy FLUX.1-schnell miễn phí qua HuggingFace Inference Free Token.',
    requiresApiKey: true,
    requiresWorkerUrl: false,
    supportsReferenceImage: false,
  },
  {
    id: 'gemini-free-image',
    name: 'Gemini 2.0 Flash Image',
    freeBadge: '$0 AI STUDIO',
    description: 'Sinh ảnh đa nhân vật giữ khóa ngoại hình từ nhiều ảnh Character Sheet.',
    requiresApiKey: true,
    requiresWorkerUrl: false,
    supportsReferenceImage: true,
  },
  {
    id: 'comfyui-kaggle-gpu',
    name: 'ComfyUI Flux + IP-Adapter (Kaggle GPU)',
    freeBadge: '$0 30H/TUẦN',
    description: 'Chạy Flux + IP-Adapter FaceID trên Kaggle Dual-T4 miễn phí.',
    requiresApiKey: false,
    requiresWorkerUrl: true,
    supportsReferenceImage: true,
  },
];

export function buildSceneMultiCharacterAnchor(
  scene: StoryboardScene,
  project: Project
): {
  characterAnchors: string[];
  referenceImageUrls: string[];
} {
  const sheets: CharacterSheetEntry[] = Array.isArray(project.characterSheets)
    ? project.characterSheets
    : [];
  const selectedSheets =
    Array.isArray(scene.characterIds) && scene.characterIds.length > 0
      ? sheets.filter((s) => scene.characterIds!.includes(s.id))
      : sheets;

  const characterAnchors = selectedSheets
    .map((s) => `${s.name}: ${s.visualAnchor}`.trim())
    .filter(Boolean)
    .slice(0, 4);

  const refSet = new Set<string>();
  for (const u of scene.referenceImageUrls || []) {
    if (typeof u === 'string' && /^(?:data:image\/|https:\/\/)/.test(u.trim())) {
      refSet.add(u.trim());
    }
  }
  for (const s of selectedSheets) {
    if (s.referenceImageUrl && /^(?:data:image\/|https:\/\/)/.test(s.referenceImageUrl.trim())) {
      refSet.add(s.referenceImageUrl.trim());
    }
  }
  return {
    characterAnchors,
    referenceImageUrls: Array.from(refSet).slice(0, 4),
  };
}

export interface GenerateKeyframeResult {
  imageUrl: string;
  provider: FreeImageKeyframeProvider;
  seed: number;
  enrichedPrompt: string;
}

export async function generateFreeKeyframeImage(params: {
  provider: FreeImageKeyframeProvider;
  prompt: string;
  aspectRatio?: AspectRatio | '4:3-pillarbox';
  seed?: number;
  characterAnchors?: string[];
  referenceImageUrls?: string[];
  cameraAngle?: string;
  lightingStyle?: string;
  isCharacterSheet?: boolean;
  apiKey?: string;
  workerUrl?: string;
  signal?: AbortSignal;
}): Promise<GenerateKeyframeResult> {
  const response = await fetch('/api/image-keyframe/generate', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      provider: params.provider,
      prompt: params.prompt,
      aspectRatio: params.aspectRatio || '16:9',
      seed: params.seed,
      characterAnchors: params.characterAnchors || [],
      referenceImageUrls: (params.referenceImageUrls || []).slice(0, 4),
      cameraAngle: params.cameraAngle || '',
      lightingStyle: params.lightingStyle || '',
      isCharacterSheet: Boolean(params.isCharacterSheet),
      apiKey: params.apiKey || '',
      workerUrl: params.workerUrl || '',
    }),
    signal: params.signal,
  });

  const data = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    imageUrl?: string;
    provider?: FreeImageKeyframeProvider;
    seed?: number;
    enrichedPrompt?: string;
  };
  if (!response.ok || data?.success === false || !data?.imageUrl) {
    throw new Error(data?.error || `Không thể vẽ Keyframe (HTTP ${response.status}).`);
  }
  return {
    imageUrl: data.imageUrl,
    provider: data.provider || params.provider,
    seed: Number(data.seed) || 100001,
    enrichedPrompt: data.enrichedPrompt || params.prompt,
  };
}

export async function generateCharacterTurnaroundSheet(params: {
  name: string;
  visualAnchor: string;
  provider?: FreeImageKeyframeProvider;
  apiKey?: string;
  workerUrl?: string;
  signal?: AbortSignal;
}): Promise<CharacterSheetEntry> {
  const provider = params.provider || 'pollinations-flux';
  const prompt = `Character turnaround design sheet for "${params.name}": ${params.visualAnchor}`;
  const res = await generateFreeKeyframeImage({
    provider,
    prompt,
    aspectRatio: '16:9',
    isCharacterSheet: true,
    apiKey: params.apiKey,
    workerUrl: params.workerUrl,
    signal: params.signal,
  });
  return {
    id: `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim(),
    visualAnchor: params.visualAnchor.trim(),
    referenceImageUrl: res.imageUrl,
    provider: res.provider,
    createdAt: new Date().toISOString(),
  };
}
