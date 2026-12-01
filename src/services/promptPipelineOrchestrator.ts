import { AIProviderConfig, AIProviderId, VideoAiEngineProvider } from '../types';
import { getProviderApiKey, PLUGIN_PRESETS, PROVIDERS } from './aiModelDiscoveryService';

export interface PromptPipelineDefaults {
  provider: AIProviderId;
  model: string;
  pluginId: string;
  pluginModel: string;
  pluginEndpoint: string;
  pluginToken: string;
}

export interface ResolvedPromptPipelinePlan {
  rawPrompt: string;
  cleanPrompt: string;
  hasDirectives: boolean;
  directivesFound: string[];
  llm: {
    provider: AIProviderId;
    model: string;
    apiKey: string;
    endpointUrl: string;
    hasKey: boolean;
  };
  video: {
    pluginId: string;
    provider: VideoAiEngineProvider | string;
    modelId: string;
    endpointUrl: string;
    apiKey: string;
    hasCredential: boolean;
  };
  voice: {
    preferredEngine: 'elevenlabs' | 'openai' | 'edge' | 'auto';
    elevenlabsKey: string;
    elevenlabsVoiceId: string;
    hasElevenLabsKey: boolean;
  };
  summaryBadges: string[];
}

const LLM_ALIAS_MAP: Record<string, AIProviderId> = {
  gpt: 'openai',
  chatgpt: 'openai',
  openai: 'openai',
  gemini: 'gemini',
  google: 'gemini',
  claude: 'claude',
  anthropic: 'claude',
  deepseek: 'deepseek',
  grok: 'grok',
  xai: 'grok',
};

const VIDEO_ALIAS_MAP: Record<string, string> = {
  kling: 'kling',
  'kling-official': 'kling',
  runway: 'runway',
  veo: 'google-veo',
  'google-veo': 'google-veo',
  fal: 'fal-ai',
  'fal-ai': 'fal-ai',
  zhipu: 'zhipu-cogvideox',
  cogvideox: 'zhipu-cogvideox',
  'zhipu-cogvideox': 'zhipu-cogvideox',
  wavespeed: 'wavespeed',
  siliconflow: 'siliconflow',
  comfyui: 'comfyui-kaggle-gpu',
  'comfyui-kaggle-gpu': 'comfyui-kaggle-gpu',
  luma: 'luma',
  pika: 'pika',
  sora: 'sora',
  hailuo: 'hailuo',
};

function getProviderEntry(
  aiConfig: AIProviderConfig,
  pid: AIProviderId
): { apiKey?: string; model?: string; endpointUrl?: string } {
  const entry = aiConfig[pid as keyof AIProviderConfig];
  return entry && typeof entry === 'object'
    ? (entry as { apiKey?: string; model?: string; endpointUrl?: string })
    : {};
}

/**
 * Phân tích Prompt lệnh kết hợp đa động cơ (ví dụ:
 * "@gpt:gpt-4o @kling @elevenlabs Tạo video giới thiệu xe điện tương lai"
 * hoặc "@claude @plugin:https://hook.example.com/render @voice:elevenlabs ...")
 */
export function parsePromptPipelineCommands(
  rawPrompt: string,
  aiConfig: AIProviderConfig,
  defaults: PromptPipelineDefaults
): ResolvedPromptPipelinePlan {
  const input = String(rawPrompt || '');
  const directivesFound: string[] = [];

  let llmProvider: AIProviderId = defaults.provider;
  let llmModel: string = defaults.model;
  let llmOverridden = false;

  let videoPluginId: string = defaults.pluginId;
  let videoModelId: string = defaults.pluginModel;
  let videoEndpoint: string = defaults.pluginEndpoint;
  let videoToken: string = defaults.pluginToken;
  let videoOverridden = false;

  let voicePreferred: 'elevenlabs' | 'openai' | 'edge' | 'auto' = 'auto';

  // Hỗ trợ dạng @token hoặc @key:value (bao gồm URL https://...)
  const tokenRegex = /(^|\s)@([a-z0-9_-]+(?::(?:https:\/\/[^\s]+|[a-z0-9._/-]+))?)/gi;

  const cleaned = input
    .replace(tokenRegex, (fullMatch, leadingWs: string, directiveBody: string) => {
      const colonIdx = directiveBody.indexOf(':');
      const rawKey = (colonIdx >= 0 ? directiveBody.slice(0, colonIdx) : directiveBody).toLowerCase();
      const rawVal = colonIdx >= 0 ? directiveBody.slice(colonIdx + 1).trim() : '';

      // 1. LLM directives (@gpt, @openai:gpt-4o, @llm:claude-3-7-sonnet-20250219, @gemini:gemini-2.5-pro...)
      if (rawKey === 'llm' && rawVal) {
        directivesFound.push(`@${directiveBody}`);
        const lowerVal = rawVal.toLowerCase();
        if (lowerVal.startsWith('gpt-') || /^(o1|o3|o4)/.test(lowerVal)) {
          llmProvider = 'openai';
          llmModel = rawVal;
        } else if (lowerVal.includes('claude')) {
          llmProvider = 'claude';
          llmModel = rawVal;
        } else if (lowerVal.includes('gemini')) {
          llmProvider = 'gemini';
          llmModel = rawVal;
        } else if (lowerVal.includes('deepseek')) {
          llmProvider = 'deepseek';
          llmModel = rawVal;
        } else if (lowerVal.includes('grok')) {
          llmProvider = 'grok';
          llmModel = rawVal;
        } else if (LLM_ALIAS_MAP[lowerVal]) {
          llmProvider = LLM_ALIAS_MAP[lowerVal];
          llmModel =
            getProviderEntry(aiConfig, llmProvider).model ||
            PROVIDERS.find((p) => p.id === llmProvider)?.defaultModel ||
            defaults.model;
        } else {
          llmModel = rawVal;
        }
        llmOverridden = true;
        return leadingWs;
      }

      if (LLM_ALIAS_MAP[rawKey]) {
        directivesFound.push(`@${directiveBody}`);
        llmProvider = LLM_ALIAS_MAP[rawKey];
        llmModel =
          rawVal ||
          getProviderEntry(aiConfig, llmProvider).model ||
          PROVIDERS.find((p) => p.id === llmProvider)?.defaultModel ||
          defaults.model;
        llmOverridden = true;
        return leadingWs;
      }

      // 2. Custom Plugin URL directive (@plugin:https://...)
      if ((rawKey === 'plugin' || rawKey === 'webhook') && /^https:\/\//i.test(rawVal)) {
        directivesFound.push(`@${directiveBody}`);
        videoPluginId = 'custom';
        videoEndpoint = rawVal;
        videoToken = String(aiConfig.plugin?.apiToken || defaults.pluginToken || '').trim();
        videoOverridden = true;
        return leadingWs;
      }

      // 3. Video AI tool directives (@kling, @kling:kling-v2-master, @runway, @veo, @video:kling...)
      if (rawKey === 'video' && rawVal) {
        directivesFound.push(`@${directiveBody}`);
        const mappedId = VIDEO_ALIAS_MAP[rawVal.toLowerCase()];
        if (mappedId) {
          videoPluginId = mappedId;
          const preset = PLUGIN_PRESETS.find((p) => p.id === mappedId);
          if (preset?.endpointUrl) videoEndpoint = preset.endpointUrl;
          if (preset?.defaultModel) videoModelId = preset.defaultModel;
        } else if (/^https:\/\//i.test(rawVal)) {
          videoPluginId = 'custom';
          videoEndpoint = rawVal;
        } else {
          videoModelId = rawVal;
        }
        videoOverridden = true;
        return leadingWs;
      }

      if (VIDEO_ALIAS_MAP[rawKey]) {
        directivesFound.push(`@${directiveBody}`);
        const mappedId = VIDEO_ALIAS_MAP[rawKey];
        videoPluginId = mappedId;
        const preset = PLUGIN_PRESETS.find((p) => p.id === mappedId);
        if (preset?.endpointUrl && mappedId !== 'comfyui-kaggle-gpu') {
          videoEndpoint = preset.endpointUrl;
        }
        videoModelId = rawVal || preset?.defaultModel || videoModelId;
        videoOverridden = true;
        return leadingWs;
      }

      // 4. Voice tool directives (@elevenlabs, @evenlab, @voice:elevenlabs, @voice:openai, @voice:edge)
      if (rawKey === 'elevenlabs' || rawKey === 'evenlab' || rawKey === 'evenlabs') {
        directivesFound.push(`@${directiveBody}`);
        voicePreferred = 'elevenlabs';
        return leadingWs;
      }
      if (rawKey === 'voice' && rawVal) {
        const lv = rawVal.toLowerCase();
        if (lv.includes('eleven') || lv.includes('evenlab')) {
          directivesFound.push(`@${directiveBody}`);
          voicePreferred = 'elevenlabs';
          return leadingWs;
        }
        if (lv.includes('openai') || lv.includes('gpt')) {
          directivesFound.push(`@${directiveBody}`);
          voicePreferred = 'openai';
          return leadingWs;
        }
        if (lv.includes('edge')) {
          directivesFound.push(`@${directiveBody}`);
          voicePreferred = 'edge';
          return leadingWs;
        }
      }

      // Giữ nguyên nếu là @handle bình thường (không phải lệnh hệ thống)
      return fullMatch;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Resolve LLM credentials
  const llmApiKey = getProviderApiKey(llmProvider, aiConfig).trim();
  const llmEndpointUrl = getProviderEntry(aiConfig, llmProvider).endpointUrl || '';

  // Resolve Video credentials (ưu tiên khớp videoAiEngine nếu đúng provider, sau đó tới plugin token)
  const savedVid = aiConfig.videoAiEngine;
  const normalizedTargetVidProv = videoPluginId === 'kling' ? 'kling-official' : videoPluginId;
  if (videoOverridden && savedVid) {
    if (savedVid.provider === normalizedTargetVidProv) {
      if (savedVid.provider === 'comfyui-kaggle-gpu' && savedVid.workerUrl) {
        videoEndpoint = savedVid.workerUrl.trim();
      } else if (savedVid.apiKey) {
        videoToken = savedVid.apiKey.trim();
      }
      if (!videoModelId && savedVid.modelId) {
        videoModelId = savedVid.modelId;
      }
    }
  }

  const videoHasCredential =
    videoPluginId === 'custom'
      ? /^https:\/\//i.test(videoEndpoint) && !videoEndpoint.includes('your-custom-api.com')
      : videoPluginId === 'comfyui-kaggle-gpu'
        ? /^https:\/\//i.test(videoEndpoint) && !videoEndpoint.includes('your-comfyui-worker.trycloudflare.com')
        : videoToken.trim().length > 5 ||
          Boolean(savedVid && savedVid.provider === normalizedTargetVidProv && String(savedVid.apiKey || '').trim().length >= 8);

  // Resolve ElevenLabs credentials (hỗ trợ cả ô riêng aiConfig.elevenlabs lẫn fallback từ plugin token sk_...)
  const pluginTok = String(aiConfig.plugin?.apiToken || '').trim();
  const elevenlabsKey =
    String(aiConfig.elevenlabs?.apiKey || '').trim() ||
    (/^sk_[a-f0-9]{36,72}$/i.test(pluginTok) ? pluginTok : '');
  const elevenlabsVoiceId = String(aiConfig.elevenlabs?.voiceId || '21m00Tcm4TlvDq8ikWAM').trim();

  const summaryBadges: string[] = [];
  if (llmOverridden || directivesFound.length > 0) {
    summaryBadges.push(`LLM: ${llmProvider.toUpperCase()} (${llmModel})${llmApiKey ? ' ✓' : ' (thiếu Key)'}`);
  }
  if (videoOverridden || directivesFound.length > 0) {
    const vidLabel = videoPluginId === 'custom' ? `PLUGIN URL (${videoEndpoint.slice(0, 32)})` : videoPluginId.toUpperCase();
    summaryBadges.push(`VIDEO: ${vidLabel}${videoHasCredential ? ' ✓' : ' (thiếu Key/URL)'}`);
  }
  if (voicePreferred !== 'auto' || (directivesFound.length > 0 && elevenlabsKey)) {
    const vMode = voicePreferred === 'auto' ? 'elevenlabs' : voicePreferred;
    summaryBadges.push(
      `VOICE: ${vMode.toUpperCase()}${vMode === 'elevenlabs' ? (elevenlabsKey ? ' ✓' : ' (thiếu Key)') : ''}`
    );
  }

  return {
    rawPrompt: input,
    cleanPrompt: cleaned || input.trim(),
    hasDirectives: directivesFound.length > 0,
    directivesFound,
    llm: {
      provider: llmProvider,
      model: llmModel,
      apiKey: llmApiKey,
      endpointUrl: llmEndpointUrl,
      hasKey: llmApiKey.length > 5,
    },
    video: {
      pluginId: videoPluginId,
      provider: normalizedTargetVidProv,
      modelId: videoModelId,
      endpointUrl: videoEndpoint,
      apiKey: videoToken,
      hasCredential: videoHasCredential,
    },
    voice: {
      preferredEngine: voicePreferred,
      elevenlabsKey,
      elevenlabsVoiceId,
      hasElevenLabsKey: elevenlabsKey.length > 10,
    },
    summaryBadges,
  };
}
