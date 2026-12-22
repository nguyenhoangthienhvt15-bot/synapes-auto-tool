import React, { useState, useEffect, useRef } from 'react';
import { AIProviderConfig, AIProviderId, Byok3DEngineProvider, VideoAiEngineProvider, UserAccount } from '../types';
import {
  Cpu, Key, CheckCircle2, Sparkles, RefreshCw,
  ExternalLink, Eye, EyeOff, ShieldCheck, Check, ArrowLeft, Radio, AlertCircle, LogIn, Box, Film
} from 'lucide-react';
import {
  discoverModelsFromKey,
  getCachedDiscoveredModels,
  dedupeModelsById,
  DiscoveredModel,
  PROVIDERS,
  detectPluginBrand,
  PLUGIN_PRESETS,
  BYOK_3D_ENGINE_PRESETS,
  VIDEO_AI_ENGINE_PRESETS,
} from '../services/aiModelDiscoveryService';
import { ProviderBrandLogo, AiModelDropdown } from './AiProviderDropdown';
import { getAuthHeaders } from '../services/userProfileService';

interface AiEngineSettingsViewProps {
  currentUser?: UserAccount | null;
  config: AIProviderConfig;
  onUpdateConfig: (cfg: AIProviderConfig) => void;
  onOpenLogin?: () => void;
  onBack?: () => void;
  initialProvider?: string;
}

export const AiEngineSettingsView: React.FC<AiEngineSettingsViewProps> = ({
  currentUser,
  config,
  onUpdateConfig,
  onOpenLogin,
  onBack,
  initialProvider,
}) => {
  const [providerSelection, setProviderSelection] = useState<{
    sourceInitial?: string;
    value: AIProviderId;
  } | null>(null);
  const activeProvider: AIProviderId =
    providerSelection && providerSelection.sourceInitial === initialProvider
      ? providerSelection.value
      : initialProvider && PROVIDERS.some((p) => p.id === initialProvider)
        ? (initialProvider as AIProviderId)
        : config.activeProvider || config.mode || 'gemini';
  const setActiveProvider = (next: AIProviderId) => {
    setProviderSelection({ sourceInitial: initialProvider, value: next });
  };

  type SettingsFormDraft = {
    keys: Record<string, string>;
    models: Record<string, string>;
    endpoints: Record<string, string>;
    threeDProvider: Byok3DEngineProvider;
    threeDApiKey: string;
    threeDWorkerUrl: string;
    threeDModelId: string;
    videoAiProvider: VideoAiEngineProvider;
    videoAiApiKey: string;
    videoAiWorkerUrl: string;
    videoAiModelId: string;
    elevenlabsApiKey: string;
    elevenlabsVoiceId: string;
    pluginInputMapping: string;
    pluginOutputMapping: string;
  };
  const buildDraftFromConfig = (cfg: AIProviderConfig): SettingsFormDraft => ({
    keys: {
      gemini: cfg.gemini?.apiKey || '',
      openai: cfg.openai?.apiKey || '',
      claude: cfg.claude?.apiKey || '',
      deepseek: cfg.deepseek?.apiKey || '',
      grok: cfg.grok?.apiKey || '',
      plugin: cfg.plugin?.apiToken || '',
    },
    models: {
      gemini: cfg.gemini?.model || 'gemini-2.5-flash',
      openai: cfg.openai?.model || 'gpt-4o',
      claude: cfg.claude?.model || 'claude-3-7-sonnet-20250219',
      deepseek: cfg.deepseek?.model || 'deepseek-chat',
      grok: cfg.grok?.model || 'grok-2',
      plugin: cfg.plugin?.name || cfg.plugin?.model || 'kling-v1.5',
    },
    endpoints: {
      gemini: 'https://generativelanguage.googleapis.com/v1beta',
      openai: cfg.openai?.endpointUrl || 'https://api.openai.com/v1',
      claude: cfg.claude?.endpointUrl || 'https://api.anthropic.com/v1',
      deepseek: cfg.deepseek?.endpointUrl || 'https://api.deepseek.com/v1',
      grok: cfg.grok?.endpointUrl || 'https://api.x.ai/v1',
      plugin: cfg.plugin?.endpointUrl || 'https://api.klingai.com/v1/videos/text2video',
    },
    threeDProvider: cfg.threeDEngine?.provider || 'huggingface-zerogpu',
    threeDApiKey: cfg.threeDEngine?.apiKey || '',
    threeDWorkerUrl: cfg.threeDEngine?.workerUrl || '',
    threeDModelId: cfg.threeDEngine?.modelId || 'tencent/Hunyuan3D-2mv',
    videoAiProvider: cfg.videoAiEngine?.provider || 'zhipu-cogvideox',
    videoAiApiKey: cfg.videoAiEngine?.apiKey || '',
    videoAiWorkerUrl: cfg.videoAiEngine?.workerUrl || '',
    videoAiModelId: cfg.videoAiEngine?.modelId || 'cogvideox-flash',
    elevenlabsApiKey: cfg.elevenlabs?.apiKey || '',
    elevenlabsVoiceId: cfg.elevenlabs?.voiceId || '21m00Tcm4TlvDq8ikWAM',
    pluginInputMapping:
      cfg.plugin?.inputMapping ||
      '{\n  "prompt": "{{prompt}}",\n  "aspect_ratio": "{{aspect_ratio}}",\n  "duration": 5\n}',
    pluginOutputMapping: cfg.plugin?.outputMapping || 'video_url',
  });
  const [formDraftState, setFormDraftState] = useState<{
    baseConfig: AIProviderConfig;
    draft: SettingsFormDraft;
  } | null>(null);
  const currentDraft =
    formDraftState && formDraftState.baseConfig === config
      ? formDraftState.draft
      : buildDraftFromConfig(config);
  const updateDraft = (patchFn: (prev: SettingsFormDraft) => SettingsFormDraft) => {
    setFormDraftState((prev) => {
      const base = prev && prev.baseConfig === config ? prev.draft : buildDraftFromConfig(config);
      return { baseConfig: config, draft: patchFn(base) };
    });
  };
  const keys = currentDraft.keys;
  const setKeys = (updater: React.SetStateAction<Record<string, string>>) =>
    updateDraft((d) => ({ ...d, keys: typeof updater === 'function' ? updater(d.keys) : updater }));

  const models = currentDraft.models;
  const setModels = (updater: React.SetStateAction<Record<string, string>>) =>
    updateDraft((d) => ({ ...d, models: typeof updater === 'function' ? updater(d.models) : updater }));

  const endpoints = currentDraft.endpoints;
  const setEndpoints = (updater: React.SetStateAction<Record<string, string>>) =>
    updateDraft((d) => ({ ...d, endpoints: typeof updater === 'function' ? updater(d.endpoints) : updater }));

  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [testResult, setTestResult] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isCheckingComfyHealth, setIsCheckingComfyHealth] = useState(false);
  const [comfyHealthReport, setComfyHealthReport] = useState<{
    ok: boolean;
    error?: string;
    gpus?: Array<{ name: string; vramTotalGb: number; vramFreeGb: number }>;
    nodeCapabilities?: Array<{ node: string; installed: boolean }>;
  } | null>(null);

  const handleCheckComfyUiHealth = async () => {
    const urlClean = videoAiWorkerUrl.trim();
    if (!urlClean || isCheckingComfyHealth) return;
    setIsCheckingComfyHealth(true);
    setComfyHealthReport(null);
    try {
      const resp = await fetch('/api/video-ai/comfyui-health', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ workerUrl: urlClean }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || json?.ok === false) {
        setComfyHealthReport({
          ok: false,
          error: json?.error || `ComfyUI Worker trả lỗi HTTP ${resp.status}`,
        });
      } else {
        setComfyHealthReport(json);
      }
    } catch (err) {
      setComfyHealthReport({ ok: false, error: String((err as Error)?.message || err) });
    } finally {
      setIsCheckingComfyHealth(false);
    }
  };

  const threeDProvider = currentDraft.threeDProvider;
  const setThreeDProvider = (v: Byok3DEngineProvider) => updateDraft((d) => ({ ...d, threeDProvider: v }));
  const threeDApiKey = currentDraft.threeDApiKey;
  const setThreeDApiKey = (v: string) => updateDraft((d) => ({ ...d, threeDApiKey: v }));
  const threeDWorkerUrl = currentDraft.threeDWorkerUrl;
  const setThreeDWorkerUrl = (v: string) => updateDraft((d) => ({ ...d, threeDWorkerUrl: v }));
  const threeDModelId = currentDraft.threeDModelId;
  const setThreeDModelId = (v: string) => updateDraft((d) => ({ ...d, threeDModelId: v }));

  const videoAiProvider = currentDraft.videoAiProvider;
  const setVideoAiProvider = (v: VideoAiEngineProvider) => updateDraft((d) => ({ ...d, videoAiProvider: v }));
  const videoAiApiKey = currentDraft.videoAiApiKey;
  const setVideoAiApiKey = (v: string) => updateDraft((d) => ({ ...d, videoAiApiKey: v }));
  const videoAiWorkerUrl = currentDraft.videoAiWorkerUrl;
  const setVideoAiWorkerUrl = (v: string) => updateDraft((d) => ({ ...d, videoAiWorkerUrl: v }));
  const videoAiModelId = currentDraft.videoAiModelId;
  const setVideoAiModelId = (v: string) => updateDraft((d) => ({ ...d, videoAiModelId: v }));

  const elevenlabsApiKey = currentDraft.elevenlabsApiKey;
  const setElevenlabsApiKey = (v: string) => updateDraft((d) => ({ ...d, elevenlabsApiKey: v }));
  const elevenlabsVoiceId = currentDraft.elevenlabsVoiceId;
  const setElevenlabsVoiceId = (v: string) => updateDraft((d) => ({ ...d, elevenlabsVoiceId: v }));

  const pluginInputMapping = currentDraft.pluginInputMapping;
  const setPluginInputMapping = (v: string) => updateDraft((d) => ({ ...d, pluginInputMapping: v }));
  const pluginOutputMapping = currentDraft.pluginOutputMapping;
  const setPluginOutputMapping = (v: string) => updateDraft((d) => ({ ...d, pluginOutputMapping: v }));

  const toggleShowKey = (provId: string) => {
    setShowKey((prev) => ({
      ...prev,
      [provId]: !prev[provId],
    }));
  };

  // Discovered models per provider (tự động đọc trực tiếp từ API Key)
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, DiscoveredModel[]>>(() => {
    const initial: Record<string, DiscoveredModel[]> = {};
    for (const p of PROVIDERS) {
      const cfgEntry = p.id !== 'plugin'
        ? (config[p.id as 'gemini' | 'openai' | 'claude' | 'deepseek' | 'grok'] as { apiKey?: string } | undefined)
        : undefined;
      const provKey = p.id === 'plugin' ? config.plugin?.apiToken : cfgEntry?.apiKey;
      const cached = provKey && provKey.trim().length > 5 ? getCachedDiscoveredModels(p.id, provKey) : null;
      if (cached && cached.length > 0) {
        initial[p.id] = dedupeModelsById(cached);
      } else {
        initial[p.id] = dedupeModelsById(
          p.models.map((m) => ({
            id: m.id,
            name: m.name,
            tag: m.tag,
            isLiveFromKey: false,
            isRecommended: m.id === p.defaultModel,
          }))
        );
      }
    }
    return initial;
  });

  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [discoveryStatus, setDiscoveryStatus] = useState<Record<string, {
    type: 'loading' | 'success' | 'error' | null;
    message: string;
    modelCount?: number;
  }>>({});

  const handleDiscoverModels = async (
    provId: AIProviderId,
    customKey?: string,
    isAuto: boolean = false
  ): Promise<{ success: boolean; message: string }> => {
    const keyToUse = (customKey !== undefined ? customKey : keys[provId])?.trim();
    const pluginEndpoint = (endpoints.plugin || '').trim();
    const canProbeKeylessPlugin =
      provId === 'plugin' &&
      /^https:\/\//i.test(pluginEndpoint) &&
      !pluginEndpoint.includes('your-custom-api.com') &&
      !pluginEndpoint.includes('your-comfyui-worker.trycloudflare.com');
    if (!keyToUse && !canProbeKeylessPlugin) {
      const msg = `Vui lòng nhập API Key của ${PROVIDERS.find((p) => p.id === provId)?.name || provId} trước khi đọc Models.`;
      if (!isAuto) {
        setDiscoveryStatus((prev) => ({
          ...prev,
          [provId]: {
            type: 'error',
            message: msg,
          },
        }));
      }
      return { success: false, message: msg };
    }

    setIsDiscovering(true);
    setDiscoveryStatus((prev) => ({
      ...prev,
      [provId]: {
        type: 'loading',
        message: `Đang kết nối API và đọc danh sách Models từ Key của ${PROVIDERS.find((p) => p.id === provId)?.name || provId}...`,
      },
    }));

    try {
      const res = await discoverModelsFromKey(provId, keyToUse, endpoints[provId]);
      const resolvedPluginEndpoint =
        provId === 'plugin' && res.detectedEndpoint ? res.detectedEndpoint : endpoints.plugin;
      if (provId === 'plugin' && res.detectedEndpoint) {
        setEndpoints((prev) => ({ ...prev, plugin: res.detectedEndpoint! }));
      }
      if (res.success && res.models.length > 0) {
        const cleanModels = dedupeModelsById(res.models);
        setDiscoveredModels((prev) => ({
          ...prev,
          [provId]: cleanModels,
        }));
        setDiscoveryStatus((prev) => ({
          ...prev,
          [provId]: {
            type: 'success',
            message: res.message,
            modelCount: res.models.length,
          },
        }));

        const currentModelId = models[provId];
        const hasCurrent = res.models.some((m) => m.id === currentModelId);
        const selectedModelId = hasCurrent
          ? currentModelId
          : res.models[0]?.id || currentModelId;

        if (!hasCurrent && selectedModelId) {
          setModels((prev) => ({ ...prev, [provId]: selectedModelId }));
        }

        if (currentUser && currentUser.isLoggedIn) {
          const nextKeys = { ...keys, [provId]: keyToUse };
          const nextModels = { ...models, [provId]: selectedModelId };
          onUpdateConfig({
            ...config,
            mode: provId,
            activeProvider: provId,
            gemini: { apiKey: nextKeys.gemini.trim(), model: nextModels.gemini },
            openai: { apiKey: nextKeys.openai.trim(), model: nextModels.openai, endpointUrl: endpoints.openai.trim() },
            claude: { apiKey: nextKeys.claude.trim(), model: nextModels.claude, endpointUrl: endpoints.claude.trim() },
            deepseek: { apiKey: nextKeys.deepseek.trim(), model: nextModels.deepseek, endpointUrl: endpoints.deepseek.trim() },
            grok: { apiKey: nextKeys.grok.trim(), model: nextModels.grok, endpointUrl: endpoints.grok.trim() },
            plugin: {
              ...config.plugin,
              name: nextModels.plugin,
              model: nextModels.plugin,
              endpointUrl: resolvedPluginEndpoint.trim(),
              apiToken: nextKeys.plugin.trim(),
              inputMapping: pluginInputMapping,
              outputMapping: pluginOutputMapping,
            },
            threeDEngine: {
              provider: threeDProvider,
              apiKey: threeDApiKey.trim(),
              workerUrl: threeDWorkerUrl.trim(),
              modelId: threeDModelId,
              verifiedAt: config.threeDEngine?.verifiedAt,
            },
            videoAiEngine: {
              provider: videoAiProvider,
              apiKey: videoAiApiKey.trim(),
              workerUrl: videoAiWorkerUrl.trim(),
              modelId: videoAiModelId,
              durationSec: config.videoAiEngine?.durationSec || 5,
              verifiedAt: config.videoAiEngine?.verifiedAt,
            },
          });
        }
        return { success: true, message: res.message };
      } else {
        setDiscoveryStatus((prev) => ({
          ...prev,
          [provId]: {
            type: 'error',
            message: res.message,
          },
        }));
        return { success: false, message: res.message };
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không xác định';
      const errMsg = `Lỗi kết nối khi quét models: ${msg || 'Không xác định'}`;
      setDiscoveryStatus((prev) => ({
        ...prev,
        [provId]: {
          type: 'error',
          message: errMsg,
        },
      }));
      return { success: false, message: errMsg };
    } finally {
      setIsDiscovering(false);
    }
  };

  const activeProviderKey = keys[activeProvider] || '';
  const handleDiscoverModelsRef = useRef(handleDiscoverModels);
  useEffect(() => {
    handleDiscoverModelsRef.current = handleDiscoverModels;
  });

  // Tự động quét models khi nạp hoặc thay đổi API key
  useEffect(() => {
    const currentKey = activeProviderKey.trim();
    if (!currentKey) return;

    if (currentKey.length >= 15) {
      const timer = setTimeout(() => {
        handleDiscoverModelsRef.current(activeProvider, currentKey, true);
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [activeProviderKey, activeProvider]);

  // Nạp lại cache nếu chuyển tab provider (khử trùng lặp và reset về mặc định nếu ô Key trống)
  useEffect(() => {
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      const currentKey = activeProviderKey.trim();
      const meta = PROVIDERS.find((p) => p.id === activeProvider);
      if (currentKey && currentKey.length > 5) {
        const cached = getCachedDiscoveredModels(activeProvider, currentKey);
        if (cached && cached.length > 0) {
          setDiscoveredModels((prev) => ({
            ...prev,
            [activeProvider]: dedupeModelsById(cached),
          }));
        }
      } else if (meta) {
        setDiscoveredModels((prev) => ({
          ...prev,
          [activeProvider]: dedupeModelsById(
            meta.models.map((m) => ({
              id: m.id,
              name: m.name,
              tag: m.tag,
              isLiveFromKey: false,
              isRecommended: m.id === meta.defaultModel,
            }))
          ),
        }));
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [activeProvider, activeProviderKey]);

  const currentMeta = PROVIDERS.find((p) => p.id === activeProvider) || PROVIDERS[0];
  const isDefaultSelected = (config.activeProvider || config.mode) === activeProvider;
  const hasConfiguredActiveKey = Boolean(keys[activeProvider] && keys[activeProvider].trim().length > 5);

  const activeModels: DiscoveredModel[] = dedupeModelsById(
    discoveredModels[activeProvider] && discoveredModels[activeProvider].length > 0
      ? discoveredModels[activeProvider]
      : currentMeta.models.map((m) => ({
          id: m.id,
          name: m.name,
          tag: m.tag,
          isLiveFromKey: false,
          isRecommended: m.id === currentMeta.defaultModel,
        }))
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !currentUser.isLoggedIn) {
      setTestResult('⚠️ Bạn cần đăng nhập tài khoản Studio của mình để lưu và kích hoạt API Keys.');
      if (onOpenLogin) onOpenLogin();
      return;
    }

    const updated: AIProviderConfig = {
      ...config,
      mode: activeProvider,
      activeProvider: activeProvider,
      gemini: {
        apiKey: keys.gemini.trim(),
        model: models.gemini,
      },
      openai: {
        apiKey: keys.openai.trim(),
        model: models.openai,
        endpointUrl: endpoints.openai.trim(),
      },
      claude: {
        apiKey: keys.claude.trim(),
        model: models.claude,
        endpointUrl: endpoints.claude.trim(),
      },
      deepseek: {
        apiKey: keys.deepseek.trim(),
        model: models.deepseek,
        endpointUrl: endpoints.deepseek.trim(),
      },
      grok: {
        apiKey: keys.grok.trim(),
        model: models.grok,
        endpointUrl: endpoints.grok.trim(),
      },
      plugin: {
        ...config.plugin,
        apiToken: keys.plugin.trim(),
        endpointUrl: endpoints.plugin.trim(),
        name: models.plugin,
        model: models.plugin,
        inputMapping: pluginInputMapping,
        outputMapping: pluginOutputMapping,
      },
      threeDEngine: {
        provider: threeDProvider,
        apiKey: threeDApiKey.trim(),
        workerUrl: threeDWorkerUrl.trim(),
        modelId: threeDModelId,
        verifiedAt: new Date().toISOString(),
      },
      videoAiEngine: {
        provider: videoAiProvider,
        apiKey: videoAiApiKey.trim(),
        workerUrl: videoAiWorkerUrl.trim(),
        modelId: videoAiModelId,
        durationSec: config.videoAiEngine?.durationSec || 5,
        verifiedAt: config.videoAiEngine?.verifiedAt,
      },
      elevenlabs: {
        apiKey: elevenlabsApiKey.trim(),
        voiceId: elevenlabsVoiceId.trim() || '21m00Tcm4TlvDq8ikWAM',
      },
    };

    onUpdateConfig(updated);
    setTestResult(`Đã lưu cấu hình [${currentMeta.name}] và đặt làm động cơ AI mặc định thành công!`);
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleSetAsDefault = () => {
    const updated: AIProviderConfig = {
      ...config,
      mode: activeProvider,
      activeProvider: activeProvider,
      threeDEngine: {
        provider: threeDProvider,
        apiKey: threeDApiKey.trim(),
        workerUrl: threeDWorkerUrl.trim(),
        modelId: threeDModelId,
        verifiedAt: config.threeDEngine?.verifiedAt,
      },
      videoAiEngine: {
        provider: videoAiProvider,
        apiKey: videoAiApiKey.trim(),
        workerUrl: videoAiWorkerUrl.trim(),
        modelId: videoAiModelId,
        durationSec: config.videoAiEngine?.durationSec || 5,
        verifiedAt: config.videoAiEngine?.verifiedAt,
      },
    };
    onUpdateConfig(updated);
    setTestResult(`Đã kích hoạt [${currentMeta.name}] làm động cơ AI sản xuất video mặc định.`);
    setTimeout(() => setTestResult(null), 3500);
  };

  const handleSave3DEngineOnly = () => {
    if (!currentUser || !currentUser.isLoggedIn) {
      setTestResult('⚠️ Bạn cần đăng nhập tài khoản Studio để lưu cấu hình Động cơ 3D (BYOK).');
      if (onOpenLogin) onOpenLogin();
      return;
    }
    const updated: AIProviderConfig = {
      ...config,
      threeDEngine: {
        provider: threeDProvider,
        apiKey: threeDApiKey.trim(),
        workerUrl: threeDWorkerUrl.trim(),
        modelId: threeDModelId,
        verifiedAt: new Date().toISOString(),
      },
    };
    onUpdateConfig(updated);
    const active3DPreset = BYOK_3D_ENGINE_PRESETS.find((p) => p.id === threeDProvider);
    setTestResult(`✓ Đã lưu cấu hình Động cơ 3D BYOK [${active3DPreset?.name || threeDProvider}].`);
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleSaveVideoAiEngineOnly = () => {
    if (!currentUser || !currentUser.isLoggedIn) {
      setTestResult('⚠️ Bạn cần đăng nhập tài khoản Studio để lưu cấu hình Động cơ Sinh Video AI.');
      if (onOpenLogin) onOpenLogin();
      return;
    }
    const updated: AIProviderConfig = {
      ...config,
      videoAiEngine: {
        provider: videoAiProvider,
        apiKey: videoAiApiKey.trim(),
        workerUrl: videoAiWorkerUrl.trim(),
        modelId: videoAiModelId,
        durationSec: config.videoAiEngine?.durationSec || 5,
        verifiedAt: new Date().toISOString(),
      },
    };
    onUpdateConfig(updated);
    const activeVideoPreset = VIDEO_AI_ENGINE_PRESETS.find((p) => p.id === videoAiProvider);
    setTestResult(`✓ Đã lưu cấu hình Động cơ Sinh Video AI [${activeVideoPreset?.name || videoAiProvider}].`);
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleSaveElevenLabsOnly = () => {
    if (!currentUser || !currentUser.isLoggedIn) {
      setTestResult('⚠️ Bạn cần đăng nhập tài khoản Studio để lưu cấu hình ElevenLabs Voice API.');
      if (onOpenLogin) onOpenLogin();
      return;
    }
    const updated: AIProviderConfig = {
      ...config,
      elevenlabs: {
        apiKey: elevenlabsApiKey.trim(),
        voiceId: elevenlabsVoiceId.trim() || '21m00Tcm4TlvDq8ikWAM',
      },
    };
    onUpdateConfig(updated);
    setTestResult('✓ Đã lưu khóa ElevenLabs Studio Voice độc lập (chạy song song với LLM & Kling/Plugin Video).');
    setTimeout(() => setTestResult(null), 4000);
  };

  const handleTestConnection = async () => {
    const key = keys[activeProvider]?.trim() || '';
    const pluginEndpoint = (endpoints.plugin || '').trim();
    const canTestKeylessPlugin =
      activeProvider === 'plugin' &&
      /^https:\/\//i.test(pluginEndpoint) &&
      !pluginEndpoint.includes('your-custom-api.com') &&
      !pluginEndpoint.includes('your-comfyui-worker.trycloudflare.com');
    if (!key && !canTestKeylessPlugin) {
      setTestResult(`⚠️ Vui lòng nhập API Key cho ${currentMeta.name} trước khi kiểm tra.`);
      return;
    }

    setIsTesting(true);
    setTestResult(`Đang gửi tín hiệu kiểm tra thực tế tới ${currentMeta.name}...`);

    const discoverRes = await handleDiscoverModels(activeProvider, key, false);
    setIsTesting(false);

    if (discoverRes.success) {
      const chosenModel = models[activeProvider] || 'mô hình đã chọn';
      setTestResult(`✓ Kết nối xác thực thành công! Động cơ ${currentMeta.name} phản hồi hợp lệ (${chosenModel}).`);
    } else {
      setTestResult(`✕ Kiểm tra kết nối thất bại: ${discoverRes.message}`);
    }
    setTimeout(() => setTestResult(null), 6000);
  };

  return (
    <div className="space-y-6 animate-fade-in select-none text-zinc-900 max-w-6xl mx-auto pt-1 pb-10">
      {/* Cảnh báo khi chưa đăng nhập */}
      {(!currentUser || !currentUser.isLoggedIn) && (
        <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 shadow-2xs animate-in fade-in">
          <div className="flex items-start sm:items-center gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <div className="text-xs font-bold">Chưa Đăng Nhập Tài Khoản Studio</div>
              <div className="text-[11px] text-amber-800 mt-0.5">
                Các API Keys AI Module cá nhân chỉ hiển thị và lưu trữ an toàn khi bạn đăng nhập tài khoản của mình.
              </div>
            </div>
          </div>
          {onOpenLogin && (
            <button
              onClick={onOpenLogin}
              className="btn-primary flex items-center gap-1.5 px-3.5 py-1.5 text-xs flex-shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-400" />
              <span>Đăng Nhập Ngay</span>
            </button>
          )}
        </div>
      )}

      {/* Header bar */}
      <div className="studio-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-black/5 pb-4">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="btn-secondary cursor-pointer flex items-center gap-1.5 whitespace-nowrap flex-shrink-0"
                title="Quay lại bàn duyệt"
              >
                <ArrowLeft className="w-3.5 h-3.5 flex-shrink-0" />
                <span>Quay lại</span>
              </button>
            )}

            <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
              <Cpu className="w-5 h-5 text-emerald-400" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg sm:text-xl font-semibold text-[#141413] tracking-tight">
                  API Keys AI Module
                </h1>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200">
                  MULTI-LLM ENGINE
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                Quản lý và kích hoạt linh hoạt các nhà cung cấp AI hàng đầu: <strong>GPT, Claude, DeepSeek, Grok, Gemini</strong> và <strong>Plugin Ngoài</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <div className="px-3 py-1.5 rounded-lg bg-zinc-50 border border-black/10 text-xs flex items-center gap-2 font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-zinc-500 font-sans">Đang chạy:</span>
              <span className="font-semibold text-zinc-900">
                {PROVIDERS.find((p) => p.id === (config.activeProvider || config.mode))?.name || 'Google Gemini'}
              </span>
            </div>
          </div>
        </div>

        {/* Provider Switcher Cards Bar */}
        <div>
          <div className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider mb-2">
            LỰA CHỌN NHÀ CUNG CẤP AI (BẤM ĐỂ CẤU HÌNH API KEY)
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {PROVIDERS.map((prov) => {
              const isCurrent = activeProvider === prov.id;
              const isDefault = (config.activeProvider || config.mode) === prov.id;
              const pluginBrand = prov.id === 'plugin' ? detectPluginBrand(endpoints.plugin || config.plugin?.endpointUrl, models.plugin || config.plugin?.name, keys.plugin || config.plugin?.apiToken) : undefined;
              const displayName = prov.id === 'plugin' && pluginBrand && pluginBrand !== 'custom'
                ? `${pluginBrand.toUpperCase()} Webhook`
                : prov.name;

              return (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => setActiveProvider(prov.id)}
                  className={`p-3 rounded-xl border text-left transition relative cursor-pointer flex flex-col justify-between ${isCurrent
                    ? 'bg-white border-zinc-950 ring-2 ring-zinc-950/10 shadow-sm'
                    : 'bg-zinc-50 hover:bg-white border-black/[0.08] text-zinc-600'
                    }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 truncate">
                      <ProviderBrandLogo provider={prov.id} pluginBrand={pluginBrand} size="xs" withBadge={true} />
                      <span className="text-xs font-bold text-zinc-900 truncate">
                        {displayName}
                      </span>
                    </div>
                    {isDefault && (
                      <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" title="Động cơ mặc định" />
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-500 font-mono line-clamp-2 leading-snug">
                    {prov.vendor}
                  </div>
                  <div className="mt-2 pt-1 border-t border-black/5 flex items-center justify-between text-[9px] font-mono">
                    <span className={keys[prov.id] ? 'text-emerald-700 font-medium' : 'text-zinc-400'}>
                      {keys[prov.id] ? '● Đã có Key' : '○ Chưa có Key'}
                    </span>
                    {isCurrent && (
                      <span className="text-zinc-950 font-semibold font-sans">Đang chọn</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Notification Toast */}
      {testResult && (
        <div className="p-3.5 rounded-xl bg-zinc-900 text-white text-xs flex items-center gap-2.5 font-mono shadow-md animate-slide-up">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span className="flex-1 font-sans">{testResult}</span>
        </div>
      )}

      {/* Main Configuration Card for Selected Provider */}
      <div className="studio-card p-5 sm:p-6 space-y-5">
        {/* Sub Header of Active Provider */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/5 pb-4">
          <div className="flex items-start gap-3">
            <ProviderBrandLogo provider={currentMeta.id} size="lg" withBadge={true} />
            <div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${currentMeta.badgeColor}`}>
                  {currentMeta.vendor}
                </span>
                <h2 className="text-base font-bold text-zinc-950">
                  {currentMeta.name}
                </h2>
              </div>
              <p className="text-xs text-zinc-600 mt-1 max-w-2xl leading-relaxed">
                {currentMeta.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {isDefaultSelected ? (
              hasConfiguredActiveKey ? (
                <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Động Cơ Đang Kích Hoạt</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  <span>Mặc Định • Chưa Gắn API Key</span>
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={handleSetAsDefault}
                className="btn-secondary text-xs flex items-center gap-1.5"
                title="Chọn nhà cung cấp này để sản xuất video kịch bản mặc định"
              >
                <Radio className="w-3.5 h-3.5 text-zinc-500" />
                <span>Đặt Làm Động Cơ Mặc Định</span>
              </button>
            )}

            <a
              href={currentMeta.consoleUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs flex items-center gap-1.5 whitespace-nowrap flex-shrink-0"
              title={`Truy cập ${currentMeta.consoleName} để tạo API Key chính thức`}
            >
              <span>Lấy API Key</span>
              <ExternalLink className="w-3 h-3 text-zinc-400 flex-shrink-0" />
            </a>
          </div>
        </div>

        {/* Config Form */}
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          {/* API Key Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-zinc-700 font-medium flex items-center gap-2">
                <span>Khóa Xác Thực ({currentMeta.name} API Key) *</span>
                {activeModels.some((m) => m.isLiveFromKey) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <Sparkles className="w-3 h-3 text-emerald-600" />
                    Đã đọc {activeModels.length} models từ Key
                  </span>
                )}
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleDiscoverModels(activeProvider, keys[activeProvider], false)}
                  disabled={
                    isDiscovering ||
                    (!keys[activeProvider]?.trim() &&
                      !(
                        activeProvider === 'plugin' &&
                        /^https:\/\//i.test(endpoints.plugin || '') &&
                        !(endpoints.plugin || '').includes('your-custom-api.com')
                      ))
                  }
                  className="text-[11px] text-indigo-600 hover:text-indigo-800 disabled:text-zinc-400 flex items-center gap-1 cursor-pointer font-semibold transition"
                  title="Gửi yêu cầu API để đọc và cập nhật danh sách các mô hình AI mới nhất được cung cấp trong Key này"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
                  <span>{isDiscovering ? 'Đang đọc...' : 'Đọc Models Từ Key'}</span>
                </button>

                <span className="text-zinc-300">|</span>

                <button
                  type="button"
                  onClick={() => toggleShowKey(activeProvider)}
                  className="text-[11px] text-zinc-500 hover:text-zinc-900 flex items-center gap-1 cursor-pointer font-medium"
                >
                  {showKey[activeProvider] ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Ẩn Khóa</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem Khóa</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="relative">
              <Key className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-400" />
              <input
                type={showKey[activeProvider] ? 'text' : 'password'}
                required={
                  !(
                    activeProvider === 'plugin' &&
                    /^https:\/\//i.test(endpoints.plugin || '') &&
                    !(endpoints.plugin || '').includes('your-custom-api.com')
                  )
                }
                value={keys[activeProvider] || ''}
                onChange={(e) =>
                  setKeys((prev) => ({ ...prev, [activeProvider]: e.target.value }))
                }
                placeholder={currentMeta.keyPlaceholder}
                className="w-full bg-zinc-50 border border-black/10 rounded-lg pl-8 pr-3 py-2 text-xs text-zinc-900 font-mono focus:outline-none focus:bg-white focus:border-zinc-900 transition"
              />
            </div>
            <div className="text-[11px] text-zinc-400 mt-1 flex items-center justify-between">
              <span>Hệ thống tự động quét danh sách Model AI mới nhất từ Key ngay khi dán/nhập.</span>
              <span className="font-mono">Định dạng chuẩn: {currentMeta.keyPrefix}...</span>
            </div>
          </div>

          {/* Status Banner khi Đọc Models từ API Key */}
          {discoveryStatus[activeProvider] && (
            <div
              className={`p-3 rounded-xl text-xs flex items-center justify-between gap-2.5 transition animate-in fade-in ${discoveryStatus[activeProvider]?.type === 'loading'
                ? 'bg-blue-50 border border-blue-200 text-blue-900'
                : discoveryStatus[activeProvider]?.type === 'success'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border border-rose-200 text-rose-950'
                }`}
            >
              <div className="flex items-center gap-2">
                {discoveryStatus[activeProvider]?.type === 'loading' && (
                  <RefreshCw className="w-4 h-4 text-blue-600 animate-spin flex-shrink-0" />
                )}
                {discoveryStatus[activeProvider]?.type === 'success' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                )}
                {discoveryStatus[activeProvider]?.type === 'error' && (
                  <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                )}
                <span className="font-sans leading-relaxed">
                  {discoveryStatus[activeProvider]?.message}
                </span>
              </div>

              {discoveryStatus[activeProvider]?.type === 'success' && (
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex-shrink-0">
                  LIVE DISCOVERY
                </span>
              )}
            </div>
          )}

          {/* Model & Endpoint selection */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-zinc-700 font-medium">
                  Mô Hình AI (Model Release)
                </label>
                <span className="text-[10px] font-mono text-zinc-500">
                  {activeModels.length} mô hình khả dụng
                </span>
              </div>
              <AiModelDropdown
                provider={activeProvider}
                models={activeModels}
                selectedModel={models[activeProvider] || activeModels[0]?.id || currentMeta.defaultModel}
                onSelect={(modelId) =>
                  setModels((prev) => ({ ...prev, [activeProvider]: modelId }))
                }
              />
            </div>

            <div>
              <label className="text-zinc-700 font-medium block mb-1">
                API Endpoint Base URL
              </label>
              <input
                type="text"
                value={endpoints[activeProvider] || currentMeta.defaultEndpoint}
                onChange={(e) =>
                  setEndpoints((prev) => ({ ...prev, [activeProvider]: e.target.value }))
                }
                placeholder={currentMeta.defaultEndpoint}
                className="w-full bg-zinc-50 border border-black/10 rounded-lg px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:bg-white focus:border-zinc-900 font-mono"
              />
            </div>
          </div>

          {/* Interactive Model Showcase / Selection Grid */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div className="text-[11px] font-mono font-bold text-zinc-600 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Mô Hình AI Được Cung Cấp Trong Key (Bấm thẻ để chọn nhanh)</span>
              </div>
              <div className="flex items-center gap-2">
                {activeModels.some((m) => m.isLiveFromKey) ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Đã đọc trực tiếp từ API Key
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-zinc-400">
                    ○ Đề xuất tiêu chuẩn 2026
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleDiscoverModels(activeProvider, keys[activeProvider], false)}
                  disabled={isDiscovering || !keys[activeProvider]?.trim()}
                  className="text-[10px] font-mono text-indigo-600 hover:text-indigo-800 disabled:text-zinc-400 flex items-center gap-1 cursor-pointer font-medium"
                >
                  <RefreshCw className={`w-3 h-3 ${isDiscovering ? 'animate-spin' : ''}`} />
                  <span>Quét lại</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {activeModels.map((m) => {
                const isSelected = (models[activeProvider] || activeModels[0]?.id) === m.id;
                return (
                  <div
                    key={m.id}
                    onClick={() => setModels((prev) => ({ ...prev, [activeProvider]: m.id }))}
                    className={`p-3 rounded-xl border text-left transition relative cursor-pointer flex flex-col justify-between ${isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950 shadow-md ring-2 ring-zinc-950/20'
                      : 'bg-zinc-50/80 hover:bg-white border-black/[0.08] text-zinc-800 hover:shadow-2xs'
                      }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-1 mb-1">
                        <div className="font-bold text-xs truncate" title={m.name}>
                          {m.name}
                        </div>
                        {isSelected ? (
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 flex-shrink-0 mt-0.5 shadow-xs" title="Đang chọn" />
                        ) : m.isLiveFromKey ? (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-blue-50 text-blue-700 border border-blue-200">
                            Key Live
                          </span>
                        ) : null}
                      </div>

                      <div className={`text-[10px] font-mono truncate ${isSelected ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {m.id}
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-black/5 flex items-center justify-between text-[10px]">
                      <span className={`truncate text-[10px] ${isSelected ? 'text-emerald-300' : 'text-zinc-600'}`}>
                        {m.tag}
                      </span>
                      {m.inputTokenLimit && (
                        <span className={`font-mono text-[9px] px-1.5 py-0.5 rounded flex-shrink-0 ml-1.5 ${isSelected ? 'bg-zinc-800 text-zinc-300 border border-zinc-700' : 'bg-white border border-zinc-200 text-zinc-600'
                          }`}>
                          {m.inputTokenLimit >= 1000000
                            ? `${(m.inputTokenLimit / 1000000).toFixed(m.inputTokenLimit % 1000000 === 0 ? 0 : 1)}M`
                            : `${Math.round(m.inputTokenLimit / 1000)}K`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Specialized setting for Plugin Webhook */}
          {activeProvider === 'plugin' && (
            <div className="space-y-3.5">
              {/* Banner nhà phát triển nhận diện */}
              <div className="p-3 rounded-xl bg-zinc-50 border border-black/[0.08] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProviderBrandLogo provider="plugin" pluginBrand={detectPluginBrand(endpoints.plugin, models.plugin, keys.plugin)} size="md" withBadge={true} />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-zinc-950 flex items-center gap-2">
                      <span>Nhà Phát Triển: {
                        (() => {
                          const b = detectPluginBrand(endpoints.plugin, models.plugin, keys.plugin);
                          const found = PLUGIN_PRESETS.find(p => p.brand === b);
                          return found ? found.name : 'Custom Webhook API';
                        })()
                      }</span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-200/80 text-zinc-800 border border-black/[0.08] text-[10px] font-mono font-medium">
                        {detectPluginBrand(endpoints.plugin, models.plugin, keys.plugin).toUpperCase()}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-600 truncate mt-0.5 font-mono">
                      {detectPluginBrand(endpoints.plugin, models.plugin, keys.plugin) === 'elevenlabs' && !/elevenlabs/i.test(endpoints.plugin)
                        ? 'https://api.elevenlabs.io/v1/text-to-speech (Nhận diện từ API Key)'
                        : endpoints.plugin || 'Chưa thiết lập URL'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Preset Selector */}
              <div>
                <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  <span>GỢI Ý KẾT NỐI NHANH CÁC NHÀ PHÁT TRIỂN AI HÀNG ĐẦU</span>
                  <span className="text-[10px] text-zinc-600 font-sans font-medium">Tự động cấu hình Endpoint & Mapping</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PLUGIN_PRESETS.map((preset) => {
                    const isPresetActive = detectPluginBrand(endpoints.plugin, models.plugin, keys.plugin) === preset.brand;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setEndpoints(prev => ({ ...prev, plugin: preset.endpointUrl }));
                          setModels(prev => ({ ...prev, plugin: preset.defaultModel }));
                          setPluginInputMapping(preset.inputMapping);
                          setPluginOutputMapping(preset.outputMapping);
                        }}
                        className={`p-2 rounded-lg border text-left transition cursor-pointer flex items-center gap-2 ${
                          isPresetActive
                            ? 'bg-white border-zinc-900 ring-2 ring-zinc-900/10 shadow-2xs'
                            : 'bg-white hover:bg-zinc-50 border-black/[0.08]'
                        }`}
                      >
                        <ProviderBrandLogo provider={preset.brand} size="xs" withBadge={true} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold text-zinc-950 truncate">{preset.name.split(' (')[0]}</div>
                          <div className="text-[9px] text-zinc-500 truncate font-mono">{preset.defaultModel}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-zinc-50 border border-black/5 space-y-3">
                <div className="font-semibold text-zinc-900 text-xs">Cấu Hình Payload JSON Webhook</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-zinc-500 text-[11px] block mb-0.5">Input Mapping (Gửi đi)</label>
                    <textarea
                      rows={3}
                      value={pluginInputMapping}
                      onChange={(e) => setPluginInputMapping(e.target.value)}
                      className="w-full bg-white border border-black/10 rounded-lg p-2 text-[11px] font-mono text-zinc-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-zinc-500 text-[11px] block mb-0.5">Output Mapping (Đường dẫn video trả về)</label>
                    <textarea
                      rows={3}
                      value={pluginOutputMapping}
                      onChange={(e) => setPluginOutputMapping(e.target.value)}
                      className="w-full bg-white border border-black/10 rounded-lg p-2 text-[11px] font-mono text-zinc-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Động cơ Dựng Mô hình 3D Thực thụ (BYOK Multi-View 1–5 Ảnh -> .GLB) */}
          <div className="p-4 rounded-xl bg-[#FAF8F4] border border-black/[0.09] space-y-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#141413] text-white flex items-center justify-center flex-shrink-0">
                  <Box className="w-4 h-4 text-amber-400" />
                </div>
                <div>
                  <div className="text-xs font-bold text-zinc-950 flex flex-wrap items-center gap-1.5">
                    <span>Động cơ Dựng Mô hình 3D Thực thụ (BYOK Multi-View 1–5 Ảnh → .GLB)</span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-600 text-white tracking-wider">
                      LABS
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Mọi tiến trình tái tạo lưới 3D &amp; Auto-Rig xương đều mở cho mọi loại gói và khai thác bằng Token / Worker URL riêng của bạn
                  </div>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border font-semibold ${
                  threeDApiKey.trim().length > 5 || threeDWorkerUrl.trim().startsWith('https://')
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {threeDApiKey.trim().length > 5 || threeDWorkerUrl.trim().startsWith('https://')
                  ? '3D BYOK Ready ✓'
                  : 'Chưa gắn Key / Worker 3D'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {BYOK_3D_ENGINE_PRESETS.map((preset) => {
                const isSel = threeDProvider === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setThreeDProvider(preset.id);
                      setThreeDModelId(preset.defaultModel);
                    }}
                    className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                      isSel
                        ? 'bg-white border-zinc-900 ring-2 ring-zinc-900/15 shadow-xs'
                        : 'bg-white/70 hover:bg-white border-black/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold text-zinc-950 truncate">
                        {preset.name.split(' (')[0]}
                      </span>
                      {preset.isFreeTierAvailable && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-mono font-bold">
                          FREE
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate mt-0.5">{preset.defaultModel}</div>
                  </button>
                );
              })}
            </div>

            {(() => {
              const active3D =
                BYOK_3D_ENGINE_PRESETS.find((p) => p.id === threeDProvider) || BYOK_3D_ENGINE_PRESETS[0];
              return (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1">
                  <div className="md:col-span-4 space-y-1">
                    <label className="text-[11px] font-medium text-zinc-700 block">
                      Model 3D Thực thi
                    </label>
                    <select
                      value={threeDModelId}
                      onChange={(e) => setThreeDModelId(e.target.value)}
                      className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-indigo-600"
                    >
                      {active3D.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.tag})
                        </option>
                      ))}
                    </select>
                  </div>

                  {active3D.requiresWorkerUrl ? (
                    <div className="md:col-span-5 space-y-1">
                      <label className="text-[11px] font-medium text-zinc-700 block">
                        Kaggle 2×T4 / ComfyUI 3D Worker HTTPS URL *
                      </label>
                      <input
                        type="url"
                        value={threeDWorkerUrl}
                        onChange={(e) => setThreeDWorkerUrl(e.target.value)}
                        placeholder={active3D.defaultEndpoint}
                        className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-indigo-600"
                      />
                    </div>
                  ) : (
                    <div className="md:col-span-5 space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-zinc-700">
                          {active3D.id === 'huggingface-zerogpu' ? 'Hugging Face Access Token (hf_...)' : 'API Key Nhà cung cấp 3D'} *
                        </label>
                        <a
                          href={active3D.consoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] text-indigo-600 hover:underline inline-flex items-center gap-0.5 font-mono"
                        >
                          <span>Lấy Token</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                      <input
                        type="password"
                        value={threeDApiKey}
                        onChange={(e) => setThreeDApiKey(e.target.value)}
                        placeholder={active3D.keyPlaceholder}
                        className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-indigo-600"
                      />
                    </div>
                  )}

                  <div className="md:col-span-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleSave3DEngineOnly}
                      className="w-full px-3 py-1.5 rounded-lg bg-[#141413] hover:bg-black text-white text-xs font-semibold transition cursor-pointer shadow-2xs"
                    >
                      Lưu Động cơ 3D (BYOK)
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Động cơ Sinh Video AI Chuyển Động Thực (3 Tầng: Miễn Phí -> Hybrid Web -> BYOK) */}
          <div className="p-4 rounded-xl bg-zinc-50/95 border border-black/[0.09] space-y-3.5 shadow-2xs" data-testid="video-ai-settings-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#141413] text-white flex items-center justify-center flex-shrink-0">
                  <Film className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <div className="text-xs font-bold text-zinc-950 flex flex-wrap items-center gap-1.5">
                    <span>Động cơ Sinh Video AI Chuyển Động Thực (3 Tầng: Miễn Phí → Hybrid Web → BYOK)</span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-emerald-700 text-white tracking-wider">
                      3-TIER I2V/T2V
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Biến ảnh phân cảnh thành video nhân vật chuyển động thật (Zhipu $0 / WaveSpeed $1 / SiliconFlow $1 / ComfyUI Kaggle / fal.ai / Veo / Runway / Kling)
                  </div>
                </div>
              </div>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border font-semibold ${
                  videoAiApiKey.trim().length >= 8 || videoAiWorkerUrl.trim().startsWith('https://')
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {videoAiApiKey.trim().length >= 8 || videoAiWorkerUrl.trim().startsWith('https://')
                  ? 'Video AI Sẵn Sàng ✓'
                  : 'Chưa gắn Key / Đang sẵn Hybrid Web 0đ'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-mono font-bold text-emerald-800 uppercase tracking-wider">
                Tầng 1 — API Miễn Phí / Credit Dùng Thử (Không Cần Thẻ Tín Dụng)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {VIDEO_AI_ENGINE_PRESETS.filter((p) => p.tier === 1).map((preset) => {
                  const isSel = videoAiProvider === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setVideoAiProvider(preset.id);
                        setVideoAiModelId(preset.defaultModel);
                      }}
                      className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                        isSel
                          ? 'bg-white border-zinc-900 ring-2 ring-zinc-900/15 shadow-xs'
                          : 'bg-white/75 hover:bg-white border-black/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-zinc-950 truncate">
                          {preset.name.split(' (')[0]}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-mono font-bold flex-shrink-0">
                          {preset.freeBadge}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate mt-0.5 font-mono">{preset.defaultModel}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider">
                Tầng 3 — BYOK Thương Mại (fal.ai / Google Veo Paid / Runway / Kling Chính Chủ)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {VIDEO_AI_ENGINE_PRESETS.filter((p) => p.tier === 3).map((preset) => {
                  const isSel = videoAiProvider === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setVideoAiProvider(preset.id);
                        setVideoAiModelId(preset.defaultModel);
                      }}
                      className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                        isSel
                          ? 'bg-white border-zinc-900 ring-2 ring-zinc-900/15 shadow-xs'
                          : 'bg-white/75 hover:bg-white border-black/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-zinc-950 truncate">
                          {preset.name.split(' (')[0]}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-zinc-200/80 text-zinc-700 text-[9px] font-mono font-bold flex-shrink-0">
                          {preset.freeBadge}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate mt-0.5 font-mono">{preset.defaultModel}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const activeVidPreset =
                VIDEO_AI_ENGINE_PRESETS.find((p) => p.id === videoAiProvider) || VIDEO_AI_ENGINE_PRESETS[0];
              return (
                <div className="space-y-2.5 pt-1">
                  <div className="text-[11px] text-zinc-600 bg-white px-3 py-2 rounded-lg border border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{activeVidPreset.name}:</strong> {activeVidPreset.freeDetail} — {activeVidPreset.description}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-4 space-y-1">
                      <label className="text-[11px] font-medium text-zinc-700 block">
                        Model Sinh Video AI
                      </label>
                      <select
                        value={videoAiModelId}
                        onChange={(e) => setVideoAiModelId(e.target.value)}
                        className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                      >
                        {activeVidPreset.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.tag})
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeVidPreset.requiresWorkerUrl ? (
                      <div className="md:col-span-5 space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-medium text-zinc-700">
                            ComfyUI Worker HTTPS URL *
                          </label>
                          <a
                            href={activeVidPreset.consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-indigo-600 hover:underline inline-flex items-center gap-0.5 font-mono"
                          >
                            <span>Kaggle GPU</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                        <input
                          type="url"
                          value={videoAiWorkerUrl}
                          onChange={(e) => setVideoAiWorkerUrl(e.target.value)}
                          placeholder={activeVidPreset.defaultEndpoint}
                          className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                        />
                      </div>
                    ) : (
                      <div className="md:col-span-5 space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-medium text-zinc-700">
                            {activeVidPreset.id === 'kling-official'
                              ? 'Kling AccessKey:SecretKey *'
                              : `API Key (${activeVidPreset.name.split(' (')[0]}) *`}
                          </label>
                          <a
                            href={activeVidPreset.consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-indigo-600 hover:underline inline-flex items-center gap-0.5 font-mono"
                          >
                            <span>Lấy Key</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                        <input
                          type="password"
                          value={videoAiApiKey}
                          onChange={(e) => setVideoAiApiKey(e.target.value)}
                          placeholder={activeVidPreset.keyPlaceholder}
                          className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                        />
                      </div>
                    )}

                    <div className="md:col-span-3 flex items-center justify-end gap-2">
                      {videoAiProvider === 'comfyui-kaggle-gpu' && (
                        <button
                          type="button"
                          disabled={isCheckingComfyHealth || !videoAiWorkerUrl.trim()}
                          onClick={() => void handleCheckComfyUiHealth()}
                          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-100 disabled:opacity-40 border border-black/15 text-zinc-800 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {isCheckingComfyHealth ? 'Đang quét...' : 'Kiểm tra Node'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSaveVideoAiEngineOnly}
                        className="w-full px-3 py-1.5 rounded-lg bg-[#141413] hover:bg-black text-white text-xs font-semibold transition cursor-pointer shadow-2xs"
                      >
                        Lưu Động cơ Video AI
                      </button>
                    </div>
                  </div>

                  {videoAiProvider === 'comfyui-kaggle-gpu' && (
                    <div className="p-2.5 rounded-lg bg-zinc-50 border border-black/[0.08] space-y-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900">
                          Bộ Khởi Động Nhanh 100% Miễn Phí ($0 Kaggle Dual-T4 30h/tuần):
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href="/api/video-ai/free-kit/kaggle-notebook"
                            download="SYNAPES_Free_Pixar3D_FLF2V_MMAudio_2xT4.ipynb"
                            className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-800 font-medium"
                          >
                            Tải Notebook (.ipynb)
                          </a>
                          <a
                            href="/api/video-ai/free-kit/workflow"
                            download="comfyui_pixar_3d_flf2v_mmaudio_free.json"
                            className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-800 font-medium"
                          >
                            Tải Workflow FLF2V (.json)
                          </a>
                          <a
                            href="/api/video-ai/free-kit/worker-script"
                            download="kaggle_comfyui_worker.py"
                            className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-black/10 text-zinc-800 font-medium"
                          >
                            Script Python
                          </a>
                        </div>
                      </div>
                      {comfyHealthReport && (
                        <div className="text-[10.5px] font-mono bg-white p-2 rounded border border-black/[0.06] space-y-1">
                          {comfyHealthReport.ok ? (
                            <>
                              <div className="text-emerald-700 font-semibold">
                                ComfyUI Online ✓ {comfyHealthReport.gpus?.map((g) => `${g.name} (${g.vramTotalGb}GB)`).join(' • ')}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {(comfyHealthReport.nodeCapabilities || []).map((nc) => (
                                  <span
                                    key={nc.node}
                                    className={`px-1.5 py-0.2 rounded border ${
                                      nc.installed
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {nc.node}: {nc.installed ? '✓' : 'Thiếu'}
                                  </span>
                                ))}
                              </div>
                            </>
                          ) : (
                            <div className="text-rose-700">{comfyHealthReport.error}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/80 text-[11px] text-emerald-950 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-emerald-700 flex-shrink-0 mt-0.5" />
              <div>
                <strong>Tầng 2 — Hybrid Gói AI Web (0đ phí API):</strong> Nếu bạn dùng sẵn gói <em>Google AI Pro (Flow/Veo), ChatGPT Plus (Sora), hoặc credit miễn phí hàng ngày trên Kling / PixVerse / Hailuo Web</em>, bạn <strong>không cần nhập Key ở đây</strong> — hãy mở ngay tab <strong>"Gói AI Web Hybrid"</strong> bên trong trang biên tập dự án để copy Motion Prompt 1 chạm và kéo-thả clip MP4 vào từng cảnh.
              </div>
            </div>
          </div>

          {/* Mục 5D: Khóa Giọng Nói ElevenLabs Studio (Độc lập với Kling / Plugin Video) */}
          <div className="p-4 rounded-xl bg-white border border-black/[0.08] space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 pb-2.5">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-zinc-900" />
                <div>
                  <div className="text-xs font-bold text-zinc-950">
                    Động Cơ Giọng Nói ElevenLabs Studio (BYOK Độc Lập)
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Gắn khóa ElevenLabs riêng để lồng tiếng điện ảnh song song cùng Kling / Runway / Veo / Custom Plugin URL mà không bị ghi đè khóa.
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-black/10 font-semibold">
                {elevenlabsApiKey.trim().length > 10 ? 'ElevenLabs Ready ✓' : 'Tùy chọn BYOK'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-5 space-y-1">
                <label className="text-[11px] font-medium text-zinc-700">ElevenLabs API Key (xi-api-key)</label>
                <input
                  type="password"
                  value={elevenlabsApiKey}
                  onChange={(e) => setElevenlabsApiKey(e.target.value)}
                  placeholder="sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                  className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div className="md:col-span-4 space-y-1">
                <label className="text-[11px] font-medium text-zinc-700">Voice ID mặc định</label>
                <input
                  type="text"
                  value={elevenlabsVoiceId}
                  onChange={(e) => setElevenlabsVoiceId(e.target.value)}
                  placeholder="21m00Tcm4TlvDq8ikWAM"
                  className="w-full bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-900"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  onClick={handleSaveElevenLabsOnly}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#141413] hover:bg-black text-white text-xs font-semibold transition cursor-pointer shadow-2xs"
                >
                  Lưu Khóa ElevenLabs
                </button>
              </div>
            </div>
          </div>

          {/* Cẩm nang hướng dẫn chi tiết lấy API Key cho mọi nhà cung cấp AI */}
          <div className="p-4 rounded-xl bg-zinc-50/90 border border-black/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 pb-2">
              <div className="text-xs font-bold text-zinc-950">
                Hướng Dẫn Lấy API Key &amp; Cơ Chế Tự Động Chuyển Luồng (Auto-Failover) Khi Hết Token
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold">
                BYOK Token Failover Active ✓
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start text-[11px]">
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  {
                    name: 'Google Gemini API',
                    url: 'https://aistudio.google.com/apikey',
                    prefix: 'AIzaSy... / AQ....',
                    steps: 'Mở Google AI Studio -> Get API Key -> Dán Key (định dạng AIzaSy... hoặc AQ....) -> Quét tự động Gemini 2.5 Flash, 2.5 Pro & Native TTS.',
                  },
                  {
                    name: 'OpenAI GPT & Audio',
                    url: 'https://platform.openai.com/api-keys',
                    prefix: 'sk-proj-...',
                    steps: 'Vào OpenAI Platform -> API Keys -> Create new secret key -> Nạp tối thiểu $5 để mở khóa GPT-4o, TTS-1-HD & Whisper.',
                  },
                  {
                    name: 'Anthropic Claude',
                    url: 'https://console.anthropic.com/settings/keys',
                    prefix: 'sk-ant-...',
                    steps: 'Mở Anthropic Console -> API Keys -> Create Key -> Sao chép ngay chuỗi sk-ant-api03-... dùng cho biên kịch phân tích sâu.',
                  },
                  {
                    name: 'DeepSeek & xAI Grok',
                    url: 'https://platform.deepseek.com/api_keys',
                    prefix: 'sk-... / xai-...',
                    steps: 'Lấy Key từ platform.deepseek.com hoặc console.x.ai -> Dán vào tab tương ứng để hệ thống tự động dự phòng failover khi Key chính hết hạn mức.',
                  },
                ].map((guide) => (
                  <div key={guide.name} className="p-2.5 rounded-lg bg-white border border-black/[0.07] space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-zinc-900">{guide.name}</span>
                      <a
                        href={guide.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] text-indigo-600 hover:underline inline-flex items-center gap-0.5 font-mono"
                      >
                        <span>Portal</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500">Định dạng Key: {guide.prefix}</div>
                    <p className="text-[10.5px] text-zinc-600 leading-relaxed">{guide.steps}</p>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-5 space-y-1.5">
                <div className="text-[10px] font-mono font-bold text-zinc-500 uppercase">
                  Ảnh Chụp Giao Diện Thiết Lập API Keys &amp; Models
                </div>
                <div className="rounded-lg border border-black/10 overflow-hidden bg-white shadow-xs">
                  <img
                    src="/guide-screenshots/ai-keys-guide.png"
                    alt="Minh họa cấu hình API Keys đa nhà cung cấp SYNAPES"
                    className="w-full h-auto object-cover block"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Security & Action Buttons */}
          <div className="p-3 rounded-lg bg-zinc-50 border border-black/5 flex items-center justify-between gap-3 text-[11px] text-zinc-500">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>Chính sách bảo mật: Khóa API được bảo vệ nghiêm ngặt, không gửi ra ngoài hệ thống và không dùng cho mục đích đào tạo lại.</span>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2 border-t border-black/5">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting}
              className="btn-secondary flex items-center gap-1.5 text-xs"
              title="Gửi request test API Key"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin text-zinc-900' : 'text-zinc-500'}`} />
              <span>{isTesting ? 'Đang Kiểm Tra...' : 'Kiểm Tra Kết Nối (Ping)'}</span>
            </button>

            <button
              type="submit"
              className="btn-primary text-xs shadow-xs"
            >
              Lưu Cấu Hình & Kích Hoạt
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
