import type {
  AIProviderId,
  AIProviderConfig,
  Byok3DEngineProvider,
  VideoAiEngineProvider,
} from '../types';
import { getAuthHeaders } from './userProfileService';

export interface DiscoveredModel {
  id: string;
  name: string;
  tag: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  isLiveFromKey: boolean;
  isRecommended?: boolean;
  category?: 'flagship' | 'fast' | 'reasoning' | 'standard';
  brand?: string;
}

export interface ProviderMeta {
  id: AIProviderId;
  name: string;
  vendor: string;
  description: string;
  defaultEndpoint: string;
  defaultModel: string;
  models: { id: string; name: string; tag: string; brand?: string }[];
  keyPrefix: string;
  keyPlaceholder: string;
  consoleUrl: string;
  consoleName: string;
  badgeColor: string;
}

export interface PluginPreset {
  id: string;
  name: string;
  vendor: string;
  brand: string;
  endpointUrl: string;
  defaultModel: string;
  inputMapping: string;
  outputMapping: string;
  description: string;
}

export function detectPluginBrand(endpointUrl?: string, name?: string, apiKey?: string): string {
  const cleanKey = String(apiKey || '').trim();
  if (/^sk_[a-f0-9]{36,72}$/i.test(cleanKey)) return 'elevenlabs';
  if (/^sk-(proj-|svcacct-)/i.test(cleanKey)) return 'openai';
  if (/^AIza[A-Za-z0-9_-]{20,}$/.test(cleanKey)) return 'gemini';
  const text = `${endpointUrl || ''} ${name || ''}`.toLowerCase();
  if (text.includes('zhipu') || text.includes('cogvideo') || text.includes('bigmodel.cn')) return 'zhipu-cogvideox';
  if (text.includes('wavespeed')) return 'wavespeed';
  if (text.includes('siliconflow')) return 'siliconflow';
  if (text.includes('fal.run') || text.includes('fal-ai')) return 'fal-ai';
  if (text.includes('veo') || text.includes('generativelanguage.googleapis.com')) return 'google-veo';
  if (text.includes('comfyui') || text.includes('trycloudflare')) return 'comfyui-kaggle-gpu';
  if (text.includes('kling')) return 'kling';
  if (text.includes('runway')) return 'runway';
  if (text.includes('luma')) return 'luma';
  if (text.includes('pika')) return 'pika';
  if (text.includes('sora')) return 'sora';
  if (text.includes('midjourney')) return 'midjourney';
  if (text.includes('hailuo') || text.includes('minimax')) return 'hailuo';
  if (text.includes('eleven')) return 'elevenlabs';
  return 'custom';
}

export const PLUGIN_PRESETS: PluginPreset[] = [
  {
    id: 'zhipu-cogvideox',
    name: 'Zhipu CogVideoX-Flash (Miễn Phí $0)',
    vendor: 'BigModel Open Platform',
    brand: 'zhipu-cogvideox',
    endpointUrl: 'https://open.bigmodel.cn/api/paas/v4/videos/generations',
    defaultModel: 'cogvideox-flash',
    inputMapping: '{\n  "model": "cogvideox-flash",\n  "prompt": "{{prompt}}",\n  "image_url": "{{image_url}}",\n  "with_audio": false\n}',
    outputMapping: 'video_result[0].url',
    description: 'Sinh Video AI miễn phí $0 không cần thẻ tín dụng qua API Key BigModel'
  },
  {
    id: 'wavespeed',
    name: 'WaveSpeedAI (Free $1.00 Credit)',
    vendor: 'WaveSpeedAI (Wan 2.2 / Kling)',
    brand: 'wavespeed',
    endpointUrl: 'https://api.wavespeed.ai/api/v3/wavespeed-ai/wan-2.2/i2v-480p',
    defaultModel: 'wavespeed-ai/wan-2.2/i2v-480p',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "image": "{{image_url}}",\n  "duration": 5\n}',
    outputMapping: 'data.outputs[0]',
    description: 'Tặng $1.00 miễn phí dùng thử chạy Wan 2.2 I2V / T2V / Kling'
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow (Free $1 / ¥16)',
    vendor: 'SiliconFlow Cloud (Wan 2.2)',
    brand: 'siliconflow',
    endpointUrl: 'https://api.siliconflow.com/v1/video/submit',
    defaultModel: 'Wan-AI/Wan2.2-I2V-A14B',
    inputMapping: '{\n  "model": "Wan-AI/Wan2.2-I2V-A14B",\n  "prompt": "{{prompt}}",\n  "image": "{{image_url}}"\n}',
    outputMapping: 'results.videos[0].url',
    description: 'Tặng credit miễn phí chạy Wan 2.2 / Wan 2.1 GPU'
  },
  {
    id: 'fal-ai',
    name: 'fal.ai (Kling / Veo 3 / Wan)',
    vendor: 'fal.ai Queue API',
    brand: 'fal-ai',
    endpointUrl: 'https://queue.fal.run/fal-ai/kling-video/v1.6/standard/image-to-video',
    defaultModel: 'fal-ai/kling-video/v1.6/standard/image-to-video',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "image_url": "{{image_url}}",\n  "duration": "5"\n}',
    outputMapping: 'video.url',
    description: '1 Key gọi toàn bộ Kling, Hailuo, Veo 3 và Wan 2.2 qua hàng đợi fal.ai'
  },
  {
    id: 'google-veo',
    name: 'Google Veo (Gemini Paid API)',
    vendor: 'Google AI Studio Paid Tier',
    brand: 'google-veo',
    endpointUrl: 'https://generativelanguage.googleapis.com/v1beta/models/veo-2.0-generate-001:predictLongRunning',
    defaultModel: 'veo-2.0-generate-001',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "aspect_ratio": "{{aspect_ratio}}",\n  "duration": 5\n}',
    outputMapping: 'video_url',
    description: 'Sinh video Veo 2 / Veo 3 qua Gemini API Key đã bật Billing'
  },
  {
    id: 'comfyui-kaggle-gpu',
    name: 'ComfyUI GPU Worker (HTTPS)',
    vendor: 'Kaggle 30h GPU/tuần • Self-Host',
    brand: 'comfyui-kaggle-gpu',
    endpointUrl: 'https://your-comfyui-worker.trycloudflare.com',
    defaultModel: 'wan2.2-i2v-comfyui',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "image_url": "{{image_url}}"\n}',
    outputMapping: 'video_url',
    description: 'Worker ComfyUI miễn phí chạy Wan 2.2 / LTX-Video qua tunnel HTTPS'
  },
  {
    id: 'kling',
    name: 'Kling AI (Kuaishou)',
    vendor: 'Kuaishou Technology',
    brand: 'kling',
    endpointUrl: 'https://api.klingai.com/v1/videos/text2video',
    defaultModel: 'kling-v1.5',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "aspect_ratio": "{{aspect_ratio}}",\n  "duration": 5\n}',
    outputMapping: 'response.data.video_url',
    description: 'Nền tảng sinh video chân thực chuẩn điện ảnh từ Kuaishou'
  },
  {
    id: 'runway',
    name: 'Runway Gen-3 (RunwayML)',
    vendor: 'Runway AI, Inc.',
    brand: 'runway',
    endpointUrl: 'https://api.runwayml.com/v1/image_to_video',
    defaultModel: 'runway-gen3',
    inputMapping: '{\n  "promptText": "{{prompt}}",\n  "model": "gen3a_turbo",\n  "duration": 5\n}',
    outputMapping: 'output[0]',
    description: 'Động cơ tạo video AI thế hệ 3 hàng đầu của RunwayML'
  },
  {
    id: 'luma',
    name: 'Luma Dream Machine',
    vendor: 'Luma AI, Inc.',
    brand: 'luma',
    endpointUrl: 'https://api.lumalabs.ai/dream-machine/v1/generations',
    defaultModel: 'luma-dream',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "aspect_ratio": "16:9"\n}',
    outputMapping: 'assets.video',
    description: 'Mô hình video 3D mượt mà 60fps chân thực'
  },
  {
    id: 'pika',
    name: 'Pika 2.0 (Pika Labs)',
    vendor: 'Pika Art Inc.',
    brand: 'pika',
    endpointUrl: 'https://api.pika.art/v1/generate',
    defaultModel: 'pika-2.0',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "parameters": { "options": { "fps": 24 } }\n}',
    outputMapping: 'video.url',
    description: 'Chuyên gia hiệu ứng VFX sinh động và video animation'
  },
  {
    id: 'sora',
    name: 'OpenAI Sora Video API',
    vendor: 'OpenAI',
    brand: 'sora',
    endpointUrl: 'https://api.openai.com/v1/video/generations',
    defaultModel: 'sora-video',
    inputMapping: '{\n  "model": "sora-1.0",\n  "prompt": "{{prompt}}",\n  "size": "1920x1080"\n}',
    outputMapping: 'data[0].url',
    description: 'Đạo diễn AI không gian 3D đột phá từ OpenAI'
  },
  {
    id: 'hailuo',
    name: 'Hailuo AI (MiniMax)',
    vendor: 'MiniMax Technology',
    brand: 'hailuo',
    endpointUrl: 'https://api.minimax.chat/v1/video_generation',
    defaultModel: 'hailuo-t2v',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "model": "video-01"\n}',
    outputMapping: 'file_id',
    description: 'Khả năng đặc tả nhân vật và biểu cảm con người siêu tự nhiên'
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs Studio API',
    vendor: 'ElevenLabs Inc.',
    brand: 'elevenlabs',
    endpointUrl: 'https://api.elevenlabs.io/v1/text-to-speech',
    defaultModel: 'eleven-multilingual-v2',
    inputMapping: '{\n  "text": "{{prompt}}",\n  "model_id": "eleven_multilingual_v2"\n}',
    outputMapping: 'audio_url',
    description: 'Công nghệ giọng đọc lồng tiếng và hiệu ứng âm thanh SFX đỉnh cao'
  },
  {
    id: 'custom',
    name: 'Custom Webhook API Ngoài',
    vendor: 'Máy chủ riêng của bạn',
    brand: 'custom',
    endpointUrl: 'https://your-custom-api.com/v1/generate',
    defaultModel: 'custom-webhook',
    inputMapping: '{\n  "prompt": "{{prompt}}",\n  "key": "{{api_key}}"\n}',
    outputMapping: 'video_url',
    description: 'Kết nối bất kỳ máy chủ hoặc webhook tự dựng nào'
  }
];

export interface Byok3DEnginePreset {
  id: Byok3DEngineProvider;
  name: string;
  vendor: string;
  isFreeTierAvailable: boolean;
  requiresWorkerUrl: boolean;
  requiresApiKey: boolean;
  defaultEndpoint: string;
  defaultModel: string;
  models: Array<{ id: string; name: string; tag: string }>;
  keyPlaceholder: string;
  consoleUrl: string;
  description: string;
}

export const BYOK_3D_ENGINE_PRESETS: Byok3DEnginePreset[] = [
  {
    id: 'huggingface-zerogpu',
    name: 'Hugging Face ZeroGPU (Hunyuan3D-2mv / TRELLIS.2)',
    vendor: 'Hugging Face Spaces (Miễn phí với HF Token)',
    isFreeTierAvailable: true,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://huggingface.co',
    defaultModel: 'tencent/Hunyuan3D-2mv',
    models: [
      { id: 'tencent/Hunyuan3D-2mv', name: 'Hunyuan3D-2mv (2–3 góc ảnh chuẩn)', tag: 'Miễn phí • Mesh + PBR sạch' },
      { id: 'JeffreyXiang/TRELLIS', name: 'TRELLIS.2 Multi-Image (1 hoặc 4–5 ảnh)', tag: 'Miễn phí • SLat PBR 360°' },
    ],
    keyPlaceholder: 'hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://huggingface.co/settings/tokens',
    description: 'Khai thác trực tiếp Token Hugging Face cá nhân (BYOK) để xác thực và điều phối dựng lưới .GLB trên ZeroGPU.',
  },
  {
    id: 'comfyui-kaggle-worker',
    name: 'Kaggle 2×T4 / ComfyUI 3D Worker',
    vendor: 'Kaggle 30h GPU/tuần • Colab • Self-Host',
    isFreeTierAvailable: true,
    requiresWorkerUrl: true,
    requiresApiKey: false,
    defaultEndpoint: 'https://your-3d-worker.trycloudflare.com',
    defaultModel: 'hunyuan3d-2mv-unirig',
    models: [
      { id: 'hunyuan3d-2mv-unirig', name: 'Hunyuan3D-2mv + UniRig Auto-Rig', tag: '2×T4 Free • Xuất .GLB có xương' },
      { id: 'trellis2-multiview-unirig', name: 'TRELLIS.2 + RMBG-2.0 + UniRig', tag: '4–5 ảnh full 360° + PBR' },
    ],
    keyPlaceholder: 'Worker Bearer Secret (tùy chọn nếu có)',
    consoleUrl: 'https://www.kaggle.com/code',
    description: 'Chạy file kaggle_workers/multiview_3d_worker.py qua Cloudflare Tunnel HTTPS để dựng + gắn xương tự động miễn phí.',
  },
  {
    id: 'tripo3d-api',
    name: 'Tripo3D Multi-View API v2',
    vendor: 'Tripo AI (BYOK Commercial Key)',
    isFreeTierAvailable: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.tripo3d.ai/v2/openapi/task',
    defaultModel: 'v2.5-20250123',
    models: [
      { id: 'v2.5-20250123', name: 'Tripo v2.5 Multi-View', tag: 'Tạo lưới .GLB tốc độ cao' },
      { id: 'v2.0-20240919', name: 'Tripo v2.0 Stable', tag: 'Ổn định đa góc' },
    ],
    keyPlaceholder: 'tsk_xxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://platform.tripo3d.ai/',
    description: 'Gửi tối đa 4–5 góc ảnh trực tiếp bằng API Key Tripo3D của người dùng.',
  },
  {
    id: 'meshy-api',
    name: 'Meshy Multi-Image to 3D',
    vendor: 'Meshy AI (BYOK Commercial Key)',
    isFreeTierAvailable: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.meshy.ai/openapi/v1/multi-image-to-3d',
    defaultModel: 'meshy-5',
    models: [
      { id: 'meshy-5', name: 'Meshy-5 Multi-Image', tag: 'PBR chi tiết + topology sạch' },
      { id: 'meshy-4', name: 'Meshy-4 Standard', tag: 'Tương thích rộng' },
    ],
    keyPlaceholder: 'msy_xxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://www.meshy.ai/api',
    description: 'Gửi chuỗi ảnh đa góc trực tiếp bằng API Key Meshy cá nhân của người dùng.',
  },
  {
    id: 'fal-ai',
    name: 'Fal.ai TRELLIS / Hunyuan3D',
    vendor: 'Fal.ai Queue API (BYOK)',
    isFreeTierAvailable: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://queue.fal.run/fal-ai/trellis/multi',
    defaultModel: 'fal-ai/trellis/multi',
    models: [
      { id: 'fal-ai/trellis/multi', name: 'Fal TRELLIS Multi-View', tag: '1–5 ảnh → .GLB nhanh' },
      { id: 'fal-ai/hunyuan3d/v2/multi-view', name: 'Fal Hunyuan3D v2 Multi-View', tag: 'Nhân vật 3D độ nét cao' },
    ],
    keyPlaceholder: 'key_id:key_secret',
    consoleUrl: 'https://fal.ai/dashboard/keys',
    description: 'Điều phối trực tiếp Fal.ai Queue API bằng chính Key của người dùng.',
  },
];

export interface VideoAiEnginePreset {
  id: VideoAiEngineProvider;
  tier: 1 | 3;
  name: string;
  vendor: string;
  freeBadge: string;
  freeDetail: string;
  requiresCard: boolean;
  requiresWorkerUrl: boolean;
  requiresApiKey: boolean;
  defaultEndpoint: string;
  defaultModel: string;
  models: Array<{ id: string; name: string; tag: string }>;
  keyPlaceholder: string;
  consoleUrl: string;
  description: string;
}

export const VIDEO_AI_ENGINE_PRESETS: VideoAiEnginePreset[] = [
  {
    id: 'zhipu-cogvideox',
    tier: 1,
    name: 'Zhipu AI CogVideoX-Flash',
    vendor: 'BigModel Open Platform (open.bigmodel.cn)',
    freeBadge: 'MIỄN PHÍ $0',
    freeDetail: '$0/lượt gọi (T2V & I2V tới 10s, hỗ trợ SĐT quốc tế)',
    requiresCard: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://open.bigmodel.cn/api/paas/v4/videos/generations',
    defaultModel: 'cogvideox-flash',
    models: [
      { id: 'cogvideox-flash', name: 'CogVideoX-Flash (Miễn phí $0)', tag: 'I2V & T2V • Tự retry 429' },
      { id: 'cogvideox-2', name: 'CogVideoX-2 (Paid Upgrade)', tag: 'Nét cao 60fps nếu nâng cấp' },
    ],
    keyPlaceholder: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.xxxxxxxxxxxxxxxx',
    consoleUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    description: 'Model Video AI miễn phí thực sự qua API Key (không cần thẻ). Studio tự chạy tuần tự & retry khi gặp 429.',
  },
  {
    id: 'wavespeed',
    tier: 1,
    name: 'WaveSpeedAI (Wan 2.2 / Kling)',
    vendor: 'WaveSpeedAI Aggregator',
    freeBadge: 'FREE $1.00',
    freeDetail: '$1.00 Credit miễn phí khi đăng ký (~5–15 clip Wan 2.2)',
    requiresCard: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.wavespeed.ai/api/v3',
    defaultModel: 'wavespeed-ai/wan-2.2/i2v-480p',
    models: [
      { id: 'wavespeed-ai/wan-2.2/i2v-480p', name: 'Wan 2.2 I2V 480p (Siêu rẻ)', tag: 'Hoạt hình 3D I2V ~$0.05/clip' },
      { id: 'wavespeed-ai/wan-2.2/i2v-720p', name: 'Wan 2.2 I2V 720p HD', tag: 'Chuyển động mượt từ ảnh gốc' },
      { id: 'wavespeed-ai/wan-2.2/t2v-480p', name: 'Wan 2.2 T2V 480p', tag: 'Text-to-Video không cần ảnh' },
    ],
    keyPlaceholder: 'ws_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://wavespeed.ai/accesskey',
    description: 'Tặng $1.00 dùng thử không cần thẻ để chạy Wan 2.2 / Kling / Hailuo qua 1 API thống nhất.',
  },
  {
    id: 'siliconflow',
    tier: 1,
    name: 'SiliconFlow (Wan 2.2 / 2.1)',
    vendor: 'SiliconFlow Cloud',
    freeBadge: 'FREE $1 / ¥16',
    freeDetail: '$1.00 (Global) hoặc ¥16 (CN) free signup credit (~4–10 clip)',
    requiresCard: false,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.siliconflow.com',
    defaultModel: 'Wan-AI/Wan2.2-I2V-A14B',
    models: [
      { id: 'Wan-AI/Wan2.2-I2V-A14B', name: 'Wan 2.2 I2V A14B', tag: 'Image-to-Video 3D ổn định' },
      { id: 'Wan-AI/Wan2.2-T2V-A14B', name: 'Wan 2.2 T2V A14B', tag: 'Text-to-Video chi tiết' },
      { id: 'Wan-AI/Wan2.1-I2V-14B-720P', name: 'Wan 2.1 I2V 720p', tag: 'HD Tương thích rộng' },
    ],
    keyPlaceholder: 'sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://cloud.siliconflow.com/account/ak',
    description: 'Cung cấp GPU Wan 2.2 với credit dùng thử khi tạo tài khoản mới.',
  },
  {
    id: 'comfyui-kaggle-gpu',
    tier: 1,
    name: 'ComfyUI GPU Worker',
    vendor: 'Kaggle 30h/tuần • Colab • Self-Host',
    freeBadge: 'FREE KAGGLE GPU',
    freeDetail: 'Chạy Wan 2.2 I2V trên Kaggle 2×T4 miễn phí qua Tunnel HTTPS',
    requiresCard: false,
    requiresWorkerUrl: true,
    requiresApiKey: false,
    defaultEndpoint: 'https://your-comfyui-worker.trycloudflare.com',
    defaultModel: 'wan2.2-i2v-comfyui',
    models: [
      { id: 'wan2.2-i2v-comfyui', name: 'ComfyUI Wan 2.2 I2V Workflow', tag: 'Self-host HTTPS không giới hạn clip' },
      { id: 'ltx-video-comfyui', name: 'ComfyUI LTX-Video Fast', tag: 'Render nhanh 8–15s/cảnh' },
    ],
    keyPlaceholder: 'Worker Bearer Token (tùy chọn)',
    consoleUrl: 'https://www.kaggle.com/code',
    description: 'Kết nối Worker ComfyUI chạy scripts/kaggle_comfyui_worker.py qua URL HTTPS công khai.',
  },
  {
    id: 'fal-ai',
    tier: 3,
    name: 'fal.ai (Kling 2.1 / Veo 3 / Wan)',
    vendor: 'fal.ai Queue API',
    freeBadge: 'BYOK TRẢ PHÍ',
    freeDetail: '1 Key gọi Kling 2.1, Veo 3, Hailuo-02, Wan 2.2 theo giây',
    requiresCard: true,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://queue.fal.run',
    defaultModel: 'fal-ai/kling-video/v1.6/standard/image-to-video',
    models: [
      { id: 'fal-ai/kling-video/v1.6/standard/image-to-video', name: 'Kling v1.6 I2V Standard', tag: '3D mượt • Chuyển động tự nhiên' },
      { id: 'fal-ai/minimax/hailuo-02/standard/image-to-video', name: 'Hailuo-02 I2V', tag: 'Biểu cảm nhân vật sống động' },
      { id: 'fal-ai/veo3/image-to-video', name: 'Google Veo 3 I2V (fal.ai)', tag: 'Chất lượng Pixar cao cấp' },
      { id: 'fal-ai/wan-i2v', name: 'Wan 2.1/2.2 I2V (fal.ai)', tag: 'Tiết kiệm nhất trên fal' },
    ],
    keyPlaceholder: 'key_id:key_secret',
    consoleUrl: 'https://fal.ai/dashboard/keys',
    description: 'Nạp $5–$10 trên fal.ai hoặc dùng gói Builder Grant ($25–$250) để render video Pixar 3D hàng loạt.',
  },
  {
    id: 'google-veo',
    tier: 3,
    name: 'Google Gemini API (Veo)',
    vendor: 'Google AI Studio Paid Tier',
    freeBadge: 'BYOK PAID TIER',
    freeDetail: 'Gọi trực tiếp Veo 2 / Veo 3 bằng Gemini API Key đã bật Billing',
    requiresCard: true,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'veo-2.0-generate-001',
    models: [
      { id: 'veo-2.0-generate-001', name: 'Google Veo 2.0', tag: 'Bảo mật proxy không lộ Key' },
      { id: 'veo-3.0-generate-preview', name: 'Google Veo 3.0 Preview', tag: 'Hoạt hình 3D cao cấp' },
    ],
    keyPlaceholder: 'AIzaSy...',
    consoleUrl: 'https://aistudio.google.com/apikey',
    description: 'Yêu cầu Project đã bật Paid Billing. Video được stream qua /api/render-jobs/media bảo mật Key.',
  },
  {
    id: 'runway',
    tier: 3,
    name: 'RunwayML (Gen-4 / Gen-3)',
    vendor: 'Runway Dev API',
    freeBadge: 'BYOK RUNWAY',
    freeDetail: 'Runway Dev API Credits (hỗ trợ gói Startup Runway Builders)',
    requiresCard: true,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.dev.runwayml.com/v1',
    defaultModel: 'gen4_turbo',
    models: [
      { id: 'gen4_turbo', name: 'Runway Gen-4 Turbo', tag: 'I2V & T2V tốc độ cao' },
      { id: 'gen3a_turbo', name: 'Runway Gen-3 Alpha Turbo', tag: 'I2V ổn định' },
    ],
    keyPlaceholder: 'key_xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    consoleUrl: 'https://dev.runwayml.com/',
    description: 'Kết nối trực tiếp API chính thức của Runway AI bằng Developer Key.',
  },
  {
    id: 'kling-official',
    tier: 3,
    name: 'Kling AI Chính Chủ',
    vendor: 'Kuaishou Technology API',
    freeBadge: 'BYOK JWT HS256',
    freeDetail: 'Tự động ký JWT HS256 từ cặp AccessKey:SecretKey',
    requiresCard: true,
    requiresWorkerUrl: false,
    requiresApiKey: true,
    defaultEndpoint: 'https://api.klingai.com/v1/videos',
    defaultModel: 'kling-v1-6',
    models: [
      { id: 'kling-v1-6', name: 'Kling v1.6', tag: 'Chuẩn điện ảnh I2V/T2V' },
      { id: 'kling-v2-master', name: 'Kling v2 Master', tag: 'Cử động nhân vật phức tạp' },
    ],
    keyPlaceholder: 'AccessKey:SecretKey',
    consoleUrl: 'https://app.klingai.com/global/dev/api-key',
    description: 'Nhập AccessKey:SecretKey (cách nhau dấu hai chấm), Backend tự ký token JWT chuẩn HS256.',
  },
];

export interface HybridWebAiTool {
  id: 'google-flow' | 'kling-web' | 'pixverse-web' | 'hailuo-web' | 'chatgpt-sora';
  name: string;
  freeQuotaNote: string;
  url: string;
  promptStyleHint: string;
}

export const HYBRID_WEB_AI_TOOLS: HybridWebAiTool[] = [
  {
    id: 'kling-web',
    name: 'Kling AI Web',
    freeQuotaNote: 'Credit miễn phí mỗi ngày trên web (I2V mượt)',
    url: 'https://app.klingai.com/',
    promptStyleHint: 'Motion-first 3D Pixar action, expressive blinking eyes, smooth camera motion',
  },
  {
    id: 'pixverse-web',
    name: 'PixVerse Web',
    freeQuotaNote: '60 credit đầu + 30 credit mỗi ngày miễn phí',
    url: 'https://app.pixverse.ai/',
    promptStyleHint: 'Vibrant 3D CGI animation, playful bounce, soft bounce lighting',
  },
  {
    id: 'hailuo-web',
    name: 'Hailuo AI Web',
    freeQuotaNote: 'Credit miễn phí khởi tạo + dùng gói web',
    url: 'https://hailuoai.video/',
    promptStyleHint: 'Natural character articulation, cheerful kid-friendly motion',
  },
  {
    id: 'google-flow',
    name: 'Google Flow / Veo',
    freeQuotaNote: 'Dùng credit có sẵn trong gói Google AI Pro / Ultra',
    url: 'https://labs.google/flow',
    promptStyleHint: 'Cinematic Pixar 3D character animation, natural motion continuity, 24fps filmic',
  },
  {
    id: 'chatgpt-sora',
    name: 'ChatGPT Sora Web',
    freeQuotaNote: 'Dùng quota video có sẵn trong gói ChatGPT Plus / Pro',
    url: 'https://sora.com/',
    promptStyleHint: 'Playful 3D animated scene, dynamic storytelling framing, smooth camera glide',
  },
];

export const PROVIDERS: ProviderMeta[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    vendor: 'Google DeepMind',
    description: 'Động cơ đa phương thức mạnh mẽ: phân rã kịch bản siêu tốc, tích hợp trực tiếp giọng đọc TTS tự nhiên tiếng Việt.',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', tag: 'Khuyên dùng • Siêu tốc đa phương thức' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', tag: 'Suy luận & Kịch bản chuyên sâu' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', tag: 'Nhanh & Ổn định' },
      { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro (Legacy)', tag: 'Tương thích dự phòng ngữ cảnh dài' },
    ],
    keyPrefix: 'AIzaSy / AQ.',
    keyPlaceholder: 'AIzaSy... hoặc AQ.Ab8R...',
    consoleUrl: 'https://aistudio.google.com/app/apikey',
    consoleName: 'Google AI Studio Console',
    badgeColor: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    id: 'openai',
    name: 'OpenAI GPT',
    vendor: 'OpenAI',
    description: 'Dòng mô hình GPT-4o và o3-mini hàng đầu thế giới về khả năng sáng tạo ngôn từ, viết kịch bản viral và bắt trend.',
    defaultEndpoint: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o (Omni)', tag: 'Mạnh mẽ • Đa phương thức' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', tag: 'Nhanh nhẹn • Chi phí cực thấp' },
      { id: 'o3-mini', name: 'o3-mini', tag: 'Suy luận tốc độ cao thế hệ mới 2026' },
      { id: 'o1', name: 'o1 (Reasoning)', tag: 'Tư duy logic kịch bản chiều sâu' },
      { id: 'gpt-4.5-preview', name: 'GPT-4.5 Preview', tag: 'Đột phá tư duy sáng tạo' },
    ],
    keyPrefix: 'sk-proj',
    keyPlaceholder: 'sk-proj-... hoặc sk-...',
    consoleUrl: 'https://platform.openai.com/api-keys',
    consoleName: 'OpenAI Platform Dashboard',
    badgeColor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    vendor: 'Anthropic',
    description: 'Chuyên gia kể chuyện (Storytelling), văn phong tự nhiên giàu cảm xúc, phân tích tâm lý người xem xuất sắc nhất hiện nay.',
    defaultEndpoint: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-20250219',
    models: [
      { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet', tag: 'Mới nhất 2026 • Hybrid Reasoning' },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', tag: 'Độ mượt mà câu chữ cao nhất' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', tag: 'Siêu tốc cho kịch bản ngắn' },
    ],
    keyPrefix: 'sk-ant',
    keyPlaceholder: 'sk-ant-api03-...',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    consoleName: 'Anthropic Console',
    badgeColor: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek AI',
    vendor: 'DeepSeek',
    description: 'Động cơ mã nguồn mở tối ưu đột phá toàn cầu: DeepSeek-V3 và DeepSeek-R1 cung cấp năng lực suy luận cực mạnh với chi phí siêu rẻ.',
    defaultEndpoint: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek-V3 (Chat)', tag: 'Tốc độ cao • Văn phong tự nhiên' },
      { id: 'deepseek-reasoner', name: 'DeepSeek-R1 (Reasoning)', tag: 'Mô hình suy luận từng bước (Chain-of-Thought)' },
    ],
    keyPrefix: 'sk-',
    keyPlaceholder: 'sk-...',
    consoleUrl: 'https://platform.deepseek.com/api_keys',
    consoleName: 'DeepSeek Open Platform',
    badgeColor: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    id: 'grok',
    name: 'xAI Grok',
    vendor: 'xAI (Elon Musk)',
    description: 'Mô hình Grok 2 & Grok 3 với khả năng tiếp cận tin tức thời sự cực nhanh, phong cách viết kịch bản sắc bén, hài hước và chân thực.',
    defaultEndpoint: 'https://api.x.ai/v1',
    defaultModel: 'grok-2',
    models: [
      { id: 'grok-2', name: 'Grok 2', tag: 'Cập nhật tin tức trực tiếp từ X' },
      { id: 'grok-2-mini', name: 'Grok 2 Mini', tag: 'Nhẹ & Tốc độ' },
      { id: 'grok-beta', name: 'Grok 3 (Beta)', tag: 'Thế hệ tiếp theo' },
    ],
    keyPrefix: 'xai-',
    keyPlaceholder: 'xai-...',
    consoleUrl: 'https://console.x.ai/',
    consoleName: 'xAI Cloud Console',
    badgeColor: 'bg-zinc-100 text-zinc-800 border-zinc-200',
  },
  {
    id: 'plugin',
    name: 'Plugin Webhook Ngoài',
    vendor: 'Kling / Runway / Luma / Sora / Custom',
    description: 'Kết nối API trực tiếp đến các dịch vụ sinh video AI bên ngoài như Kling AI, Runway Gen-3, Luma Dream Machine, Pika, Sora qua Webhook URL.',
    defaultEndpoint: 'https://api.klingai.com/v1/videos/text2video',
    defaultModel: 'kling-v1.5',
    models: [
      { id: 'kling-v1.5', name: 'Kling Video v1.5 API', tag: 'Chất lượng điện ảnh • Chuẩn Kuaishou', brand: 'kling' },
      { id: 'kling-v2.0', name: 'Kling Video v2.0 HD', tag: 'Mô phỏng vật lý chân thực', brand: 'kling' },
      { id: 'runway-gen3', name: 'Runway Gen-3 Alpha', tag: 'Chuyển động camera siêu thực', brand: 'runway' },
      { id: 'luma-dream', name: 'Luma Dream Machine v1.6', tag: 'Độ mượt 60fps điện ảnh', brand: 'luma' },
      { id: 'pika-2.0', name: 'Pika 2.0 Video Engine', tag: 'Hiệu ứng VFX ấn tượng', brand: 'pika' },
      { id: 'sora-video', name: 'OpenAI Sora Video API', tag: 'Đạo diễn AI không gian 3D', brand: 'sora' },
      { id: 'hailuo-t2v', name: 'Hailuo AI (MiniMax) T2V', tag: 'Đặc tả con người tự nhiên', brand: 'hailuo' },
      { id: 'elevenlabs-voice', name: 'ElevenLabs Studio Voice', tag: 'Lồng tiếng siêu cảm xúc', brand: 'elevenlabs' },
      { id: 'custom-webhook', name: 'Custom HTTP Webhook API', tag: 'Tùy biến payload JSON', brand: 'custom' },
    ],
    keyPrefix: '',
    keyPlaceholder: 'Token API hoặc Secret Key...',
    consoleUrl: 'https://klingai.com/',
    consoleName: 'Kling AI Developer Portal',
    badgeColor: 'bg-purple-50 text-purple-700 border-purple-200',
  },
];

/**
 * Kiểm tra xem nhà cung cấp đã được người dùng gắn API Key / Token hay chưa
 */
export function isProviderKeyConfigured(
  provider: AIProviderId,
  config?: AIProviderConfig | null
): boolean {
  if (!config) return false;
  switch (provider) {
    case 'gemini':
      return Boolean(config.gemini?.apiKey && config.gemini.apiKey.trim().length > 5);
    case 'openai':
      return Boolean(config.openai?.apiKey && config.openai.apiKey.trim().length > 5);
    case 'claude':
      return Boolean(config.claude?.apiKey && config.claude.apiKey.trim().length > 5);
    case 'deepseek':
      return Boolean(config.deepseek?.apiKey && config.deepseek.apiKey.trim().length > 5);
    case 'grok':
      return Boolean(config.grok?.apiKey && config.grok.apiKey.trim().length > 5);
    case 'plugin':
      return Boolean(config.plugin?.apiToken && config.plugin.apiToken.trim().length > 5);
    default:
      return false;
  }
}

/**
 * Lấy chuỗi API Key của nhà cung cấp từ cấu hình
 */
export function getProviderApiKey(
  provider: AIProviderId,
  config?: AIProviderConfig | null
): string {
  if (!config) return '';
  switch (provider) {
    case 'gemini':
      return config.gemini?.apiKey || '';
    case 'openai':
      return config.openai?.apiKey || '';
    case 'claude':
      return config.claude?.apiKey || '';
    case 'deepseek':
      return config.deepseek?.apiKey || '';
    case 'grok':
      return config.grok?.apiKey || '';
    case 'plugin':
      return config.plugin?.apiToken || '';
    default:
      return '';
  }
}

/**
 * Khử trùng lặp danh sách Model theo id (không phân biệt hoa thường, giữ mục đầu tiên)
 */
export function dedupeModelsById(list: DiscoveredModel[]): DiscoveredModel[] {
  const seen = new Set<string>();
  const out: DiscoveredModel[] = [];
  for (const item of list || []) {
    const cleanId = String(item?.id || '').trim();
    if (!cleanId) continue;
    const key = cleanId.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...item, id: cleanId });
  }
  return out;
}

/**
 * Lấy danh sách các Model khả dụng của nhà cung cấp (ưu tiên từ Cache Key đã đọc)
 */
export function getProviderModels(
  provider: AIProviderId,
  config?: AIProviderConfig | null
): DiscoveredModel[] {
  const meta = PROVIDERS.find((p) => p.id === provider);
  const key = getProviderApiKey(provider, config);
  const pluginCacheToken =
    provider === 'plugin'
      ? (key && key.trim().length > 5 ? key : String(config?.plugin?.endpointUrl || '').trim())
      : key;
  const cached =
    pluginCacheToken && pluginCacheToken.trim().length > 5
      ? getCachedDiscoveredModels(provider, pluginCacheToken)
      : null;
  if (cached && cached.length > 0) {
    return dedupeModelsById(cached);
  }
  if (!meta) return [];
  return dedupeModelsById(
    meta.models.map((m) => ({
      id: m.id,
      name: m.name,
      tag: m.tag,
      isLiveFromKey: false,
      isRecommended: m.id === meta.defaultModel,
    }))
  );
}

const CACHE_PREFIX = 'synapes_ai_models_v4_';

/**
 * Kiểm tra xem ID model có phải model chuyên biệt không sinh kịch bản JSON hay không
 */
export function isNonScriptModelId(modelId: string): boolean {
  const lower = (modelId || '').toLowerCase();
  return /embedding|aqa|imagen|-image|-tts|tts-|veo|audio|-live|realtime|robotics|computer-use|learnlm|whisper|dall-e|moderation|transcribe|babbage|davinci/.test(
    lower
  );
}

/**
 * Sinh key lưu cache cho từng provider
 */
function getCacheKey(provider: AIProviderId, apiKey?: string): string {
  if (!apiKey) return `${CACHE_PREFIX}${provider}`;
  const cleanKey = apiKey.trim();
  const hash = cleanKey.length > 8 ? cleanKey.slice(-8) : cleanKey;
  return `${CACHE_PREFIX}${provider}_${hash}`;
}

/**
 * Lấy danh sách models đã đọc được lưu trong cache trình duyệt
 */
export function getCachedDiscoveredModels(
  provider: AIProviderId,
  apiKey?: string
): DiscoveredModel[] | null {
  try {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) return null;
    const key = getCacheKey(provider, cleanKey);
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const clean = dedupeModelsById(parsed.filter((m) => m?.id && !isNonScriptModelId(m.id)));
        if (clean.length > 0) return clean;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Lưu danh sách models đọc được vào cache trình duyệt (cô lập theo khóa API Key cụ thể)
 */
export function cacheDiscoveredModels(
  provider: AIProviderId,
  models: DiscoveredModel[],
  apiKey?: string
): void {
  try {
    const cleanModels = dedupeModelsById(models || []);
    const cleanKey = (apiKey || '').trim();
    if (cleanModels.length === 0 || !cleanKey) return;
    const key = getCacheKey(provider, cleanKey);
    localStorage.setItem(key, JSON.stringify(cleanModels));
  } catch {
    // ignore
  }
}

/**
 * Tạo tag thông tin dễ hiểu cho Google Gemini Model
 */
function buildGeminiTag(id: string, inputTokens?: number, desc?: string): string {
  const parts: string[] = [];
  const lower = id.toLowerCase();

  if (lower.includes('2.5') || lower.includes('flash-thinking')) {
    parts.push('Thế hệ mới nhất 2026');
  } else if (lower.includes('2.0-flash')) {
    parts.push('Tốc độ cao');
  } else if (lower.includes('2.0-pro') || lower.includes('pro-exp')) {
    parts.push('Suy luận kịch bản chuyên sâu');
  } else if (lower.includes('1.5-pro')) {
    parts.push('Ngữ cảnh siêu dài');
  } else if (lower.includes('1.5-flash')) {
    parts.push('Tiết kiệm chi phí');
  }

  if (inputTokens && inputTokens > 0) {
    if (inputTokens >= 1000000) {
      parts.push(`${(inputTokens / 1000000).toFixed(inputTokens % 1000000 === 0 ? 0 : 1)}M tokens`);
    } else {
      parts.push(`${Math.round(inputTokens / 1000)}K tokens`);
    }
  }

  if (parts.length === 0 && desc) {
    parts.push(desc.slice(0, 45));
  }

  return parts.join(' • ') || 'Mô hình chuẩn';
}

/**
 * Sắp xếp models để các model mới nhất, tối ưu nhất lên hàng đầu
 */
function sortModels(models: DiscoveredModel[]): DiscoveredModel[] {
  return [...models].sort((a, b) => {
    // Ưu tiên model được khuyến nghị
    if (a.isRecommended && !b.isRecommended) return -1;
    if (!a.isRecommended && b.isRecommended) return 1;

    // Ưu tiên thế hệ mới (2.5 -> 2.0 -> 4o -> 3.7 -> ...)
    const aText = a.id.toLowerCase();
    const bText = b.id.toLowerCase();

    const getScore = (id: string): number => {
      if (id.includes('3.8-flash')) return 120;
      if (id.includes('3.1-pro')) return 115;
      if (id.includes('3.7-flash')) return 110;
      if (id.includes('3.6-flash')) return 108;
      if (id.includes('3-flash')) return 105;
      if (id.includes('2.5')) return 100;
      if (id.includes('3-7') || id.includes('3.7')) return 95;
      if (id.includes('2.0-flash')) return 90;
      if (id.includes('2.0-pro')) return 88;
      if (id.includes('4o-mini') || id.includes('4o')) return 85;
      if (id.includes('o3-mini') || id.includes('o1')) return 82;
      if (id.includes('deepseek-chat')) return 80;
      if (id.includes('deepseek-reasoner')) return 78;
      if (id.includes('grok-2')) return 75;
      if (id.includes('3-5-sonnet') || id.includes('3.5-sonnet')) return 70;
      if (id.includes('1.5-flash')) return 50;
      if (id.includes('1.5-pro')) return 48;
      return 10;
    };

    return getScore(bText) - getScore(aText);
  });
}

async function tryServerAiDiscoveryProxy(
  provider: AIProviderId,
  apiKey: string,
  endpointUrl?: string
): Promise<{
  success: boolean;
  models: DiscoveredModel[];
  message: string;
  rawCount?: number;
} | null> {
  try {
    const resp = await fetch('/api/ai/discover-models', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({
        provider,
        apiKey,
        endpoint: endpointUrl || '',
      }),
    });
    const data = (await resp.json().catch(() => null)) as {
      success?: boolean;
      models?: DiscoveredModel[];
      message?: string;
      rawCount?: number;
    } | null;
    if (!data) return null;
    if (resp.ok && data.success && Array.isArray(data.models) && data.models.length > 0) {
      const sorted = sortModels(dedupeModelsById(data.models));
      cacheDiscoveredModels(provider, sorted, apiKey);
      return {
        success: true,
        models: sorted,
        message: data.message || `Đã đọc thành công ${sorted.length} mô hình qua máy chủ proxy.`,
        rawCount: data.rawCount,
      };
    }
    if (data.message) {
      return { success: false, models: [], message: String(data.message) };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Đọc trực tiếp danh sách Model AI từ Key của nhà cung cấp (Live API Discovery)
 */
export async function discoverModelsFromKey(
  provider: AIProviderId,
  apiKey: string,
  endpointUrl?: string
): Promise<{
  success: boolean;
  models: DiscoveredModel[];
  message: string;
  rawCount?: number;
  detectedVendor?: string;
  detectedEndpoint?: string;
}> {
  const cleanKey = (apiKey || '').trim();
  const cleanPluginEndpoint = (endpointUrl || '').trim();
  const hasRealPluginUrl =
    provider === 'plugin' &&
    /^https:\/\//i.test(cleanPluginEndpoint) &&
    !cleanPluginEndpoint.includes('your-custom-api.com') &&
    !cleanPluginEndpoint.includes('your-comfyui-worker.trycloudflare.com');
  if (!cleanKey && !hasRealPluginUrl) {
    return {
      success: false,
      models: [],
      message: 'Vui lòng nhập API Key (hoặc HTTPS Plugin URL hợp lệ) để đọc danh sách mô hình AI.',
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);

  try {
    // 1. GOOGLE GEMINI API (P1-3: Truyền key qua Header x-goog-api-key thay cho query string)
    if (provider === 'gemini') {
      const baseEndpoint = (endpointUrl || 'https://generativelanguage.googleapis.com/v1beta')
        .trim()
        .replace(/\/+$/, '');
      const url = `${baseEndpoint}/models`;

      let resp: Response | null = null;
      try {
        resp = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-goog-api-key': cleanKey,
          },
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        resp = null;
      }

      clearTimeout(timeoutId);

      if (!resp) {
        const proxyResult = await tryServerAiDiscoveryProxy('gemini', cleanKey, baseEndpoint);
        if (proxyResult) return proxyResult;
        return {
          success: false,
          models: [],
          message: 'Không thể kết nối tới Google Gemini API từ trình duyệt hoặc máy chủ.',
        };
      }

      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        const errMsg = errJson?.error?.message || `Lỗi phản hồi HTTP ${resp.status} (${resp.statusText})`;
        return {
          success: false,
          models: [],
          message: `Không thể đọc Models từ Gemini Key: ${errMsg}`,
        };
      }

      const json = (await resp.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          description?: string;
          inputTokenLimit?: number;
          outputTokenLimit?: number;
          supportedGenerationMethods?: string[];
        }>;
      };
      const rawList = Array.isArray(json?.models) ? json.models : [];

      // Lọc các model sinh văn bản / kịch bản JSON hợp lệ
      const filtered: DiscoveredModel[] = [];
      for (const m of rawList) {
        const fullId = String(m.name || '');
        const id = fullId.replace(/^models\//, '');
        const lowerId = id.toLowerCase();

        if (!id || isNonScriptModelId(lowerId) || lowerId.startsWith('gemma-3n')) {
          continue;
        }

        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];

        // Bắt buộc hỗ trợ generateContent nếu API có trả về danh sách methods
        const supportsGenerate =
          methods.length > 0 ? methods.includes('generateContent') : lowerId.startsWith('gemini');

        if (supportsGenerate && lowerId.includes('gemini')) {
          const isRec =
            lowerId === 'gemini-2.5-flash' ||
            lowerId === 'gemini-2.5-pro' ||
            lowerId === 'gemini-2.0-flash' ||
            lowerId === 'gemini-1.5-pro';

          filtered.push({
            id,
            name: m.displayName || id,
            tag: buildGeminiTag(id, m.inputTokenLimit, m.description),
            description: m.description,
            inputTokenLimit: m.inputTokenLimit,
            outputTokenLimit: m.outputTokenLimit,
            isLiveFromKey: true,
            isRecommended: isRec,
            category: lowerId.includes('flash')
              ? 'fast'
              : lowerId.includes('pro')
                ? 'flagship'
                : 'standard',
          });
        }
      }

      const sorted = sortModels(filtered);
      if (sorted.length > 0) {
        cacheDiscoveredModels('gemini', sorted, cleanKey);
        return {
          success: true,
          models: sorted,
          message: `Đã nạp thành công ${sorted.length} mô hình AI khả dụng từ Google Gemini API Key của bạn!`,
          rawCount: rawList.length,
        };
      }
      return {
        success: false,
        models: [],
        message: 'API Key hợp lệ nhưng không tìm thấy mô hình generateContent nào tương thích.',
      };
    }

    // 2. OPENAI API
    if (provider === 'openai') {
      const baseEndpoint = (endpointUrl || 'https://api.openai.com/v1')
        .trim()
        .replace(/\/+$/, '');
      const url = `${baseEndpoint}/models`;

      let resp: Response | null = null;
      try {
        resp = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        resp = null;
      }

      clearTimeout(timeoutId);

      if (!resp) {
        const proxyResult = await tryServerAiDiscoveryProxy('openai', cleanKey, baseEndpoint);
        if (proxyResult) return proxyResult;
        return {
          success: false,
          models: [],
          message: 'Không thể kết nối tới OpenAI API (lỗi mạng hoặc CORS).',
        };
      }

      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        const errMsg = errJson?.error?.message || `Lỗi HTTP ${resp.status}`;
        return {
          success: false,
          models: [],
          message: `Lỗi đọc Models từ OpenAI Key: ${errMsg}`,
        };
      }

      const json = (await resp.json()) as { data?: Array<{ id?: string }> };
      const rawList = Array.isArray(json?.data) ? json.data : [];

      const isOfficialOpenAi = /^https:\/\/api\.openai\.com(?:\/|$)/i.test(baseEndpoint);
      const filtered: DiscoveredModel[] = [];
      for (const m of rawList) {
        const id = String(m.id || '');
        const lower = id.toLowerCase();

        // Với api.openai.com chính chủ: lọc GPT/o1/o3/o4/chatgpt; với OpenAI-compatible gateway (OpenRouter/Groq/Together/LiteLLM): giữ mọi chat model hợp lệ
        const matchesProviderPrefix = isOfficialOpenAi
          ? lower.startsWith('gpt-') ||
            lower.startsWith('o1') ||
            lower.startsWith('o3') ||
            lower.startsWith('o4') ||
            lower.startsWith('chatgpt-')
          : Boolean(id);
        if (
          matchesProviderPrefix &&
          !isNonScriptModelId(lower) &&
          !lower.includes('search') &&
          !lower.includes('vision-preview')
        ) {
          let tag = 'Mô hình OpenAI';
          if (lower === 'gpt-4o') tag = 'Đa phương thức hiệu năng cao';
          else if (lower === 'gpt-4o-mini') tag = 'Siêu tốc • Tối ưu chi phí';
          else if (lower.startsWith('o3-mini')) tag = 'Suy luận tốc độ cao thế hệ mới';
          else if (lower.startsWith('o1')) tag = 'Tư duy logic kịch bản chiều sâu';
          else if (lower.includes('4.5')) tag = 'GPT-4.5 Thế hệ đột phá';

          filtered.push({
            id,
            name: id.toUpperCase().replace('GPT-', 'GPT-'),
            tag,
            isLiveFromKey: true,
            isRecommended: lower === 'gpt-4o' || lower === 'gpt-4o-mini',
            category: lower.includes('mini') ? 'fast' : lower.startsWith('o') ? 'reasoning' : 'flagship',
          });
        }
      }

      const sorted = sortModels(filtered);
      if (sorted.length > 0) {
        cacheDiscoveredModels('openai', sorted, cleanKey);
        return {
          success: true,
          models: sorted,
          message: `Đã nạp thành công ${sorted.length} mô hình GPT & Reasoning từ OpenAI Key của bạn!`,
          rawCount: rawList.length,
        };
      }
      return {
        success: false,
        models: [],
        message: 'API Key OpenAI hợp lệ nhưng không tìm thấy mô hình GPT/Reasoning (gpt-4o/o1/o3/o4) tương thích.',
      };
    }

    // 3. ANTHROPIC CLAUDE API
    if (provider === 'claude') {
      const baseEndpoint = (endpointUrl || 'https://api.anthropic.com/v1')
        .trim()
        .replace(/\/+$/, '');
      const url = `${baseEndpoint}/models`;

      let resp: Response | null = null;
      try {
        resp = await fetch(url, {
          method: 'GET',
          headers: {
            'x-api-key': cleanKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        resp = null;
      }

      clearTimeout(timeoutId);

      if (!resp) {
        const proxyResult = await tryServerAiDiscoveryProxy('claude', cleanKey, baseEndpoint);
        if (proxyResult) return proxyResult;
      }

      if (resp && resp.ok) {
        const json = (await resp.json()) as { data?: Array<{ id?: string; display_name?: string }> };
        const rawList = Array.isArray(json?.data) ? json.data : [];
        const filtered: DiscoveredModel[] = [];

        for (const m of rawList) {
          const id = String(m.id || '');
          const displayName = m.display_name || id;
          let tag = 'Mô hình Claude';
          if (id.includes('3-7-sonnet')) tag = 'Mới nhất • Hybrid Reasoning';
          else if (id.includes('3-5-sonnet')) tag = 'Văn phong kịch bản tự nhiên hàng đầu';
          else if (id.includes('3-5-haiku')) tag = 'Siêu tốc cho kịch bản ngắn';
          else if (id.includes('3-opus')) tag = 'Sáng tạo ngôn từ chiều sâu';

          filtered.push({
            id,
            name: displayName,
            tag,
            isLiveFromKey: true,
            isRecommended: id.includes('3-7-sonnet') || id.includes('3-5-sonnet'),
          });
        }

        const sorted = sortModels(filtered);
        if (sorted.length > 0) {
          cacheDiscoveredModels('claude', sorted, cleanKey);
          return {
            success: true,
            models: sorted,
            message: `Đã nạp thành công ${sorted.length} mô hình Claude từ Anthropic API Key của bạn!`,
            rawCount: rawList.length,
          };
        }
      }

      return {
        success: false,
        models: [],
        message: resp
          ? `Anthropic Claude API từ chối Key (HTTP ${resp.status}). Vui lòng kiểm tra lại API Key hoặc Proxy.`
          : 'Không thể kết nối tới Anthropic Claude API từ trình duyệt hoặc máy chủ.',
      };
    }

    // 4. DEEPSEEK API
    if (provider === 'deepseek') {
      const baseEndpoint = (endpointUrl || 'https://api.deepseek.com/v1')
        .trim()
        .replace(/\/+$/, '');
      const url = `${baseEndpoint}/models`;

      let resp: Response | null = null;
      try {
        resp = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        resp = null;
      }

      clearTimeout(timeoutId);

      if (!resp) {
        const proxyResult = await tryServerAiDiscoveryProxy('deepseek', cleanKey, baseEndpoint);
        if (proxyResult) return proxyResult;
      }

      if (resp && resp.ok) {
        const json = (await resp.json()) as { data?: Array<{ id?: string; display_name?: string }> };
        const rawList = Array.isArray(json?.data) ? json.data : [];
        const filtered: DiscoveredModel[] = [];

        for (const m of rawList) {
          const id = String(m.id || '');
          let tag = 'Mô hình DeepSeek';
          if (id === 'deepseek-chat') tag = 'DeepSeek-V3 • Siêu tốc • Văn phong tự nhiên';
          else if (id === 'deepseek-reasoner') tag = 'DeepSeek-R1 • Suy luận chuỗi tư duy (Chain-of-Thought)';

          filtered.push({
            id,
            name: id === 'deepseek-chat' ? 'DeepSeek-V3 (Chat)' : id === 'deepseek-reasoner' ? 'DeepSeek-R1 (Reasoner)' : id,
            tag,
            isLiveFromKey: true,
            isRecommended: id === 'deepseek-chat',
          });
        }

        if (filtered.length > 0) {
          cacheDiscoveredModels('deepseek', filtered, cleanKey);
          return {
            success: true,
            models: filtered,
            message: `Đã nạp thành công ${filtered.length} mô hình DeepSeek trực tiếp từ Key của bạn!`,
          };
        }
      }

      return {
        success: false,
        models: [],
        message: resp
          ? `DeepSeek API từ chối Key (HTTP ${resp.status}). Vui lòng kiểm tra lại số dư/quyền API Key.`
          : 'Không thể kết nối tới DeepSeek API (lỗi mạng hoặc Endpoint không phản hồi).',
      };
    }

    // 5. xAI (GROK) API
    if (provider === 'grok') {
      const baseEndpoint = (endpointUrl || 'https://api.x.ai/v1')
        .trim()
        .replace(/\/+$/, '');
      const url = `${baseEndpoint}/models`;

      let resp: Response | null = null;
      try {
        resp = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        resp = null;
      }

      clearTimeout(timeoutId);

      if (!resp) {
        const proxyResult = await tryServerAiDiscoveryProxy('grok', cleanKey, baseEndpoint);
        if (proxyResult) return proxyResult;
      }

      if (resp && resp.ok) {
        const json = (await resp.json()) as { data?: Array<{ id?: string; display_name?: string }> };
        const rawList = Array.isArray(json?.data) ? json.data : [];
        const filtered: DiscoveredModel[] = [];

        for (const m of rawList) {
          const id = String(m.id || '');
          let tag = 'Mô hình Grok';
          if (id === 'grok-2') tag = 'Grok 2 • Cập nhật dữ liệu thời sự X trực tiếp';
          else if (id.includes('mini')) tag = 'Grok 2 Mini • Nhẹ & tốc độ cao';
          else if (id.includes('beta') || id.includes('3')) tag = 'Grok 3 (Beta) • Thế hệ tiếp theo';

          filtered.push({
            id,
            name: id.toUpperCase(),
            tag,
            isLiveFromKey: true,
            isRecommended: id === 'grok-2',
          });
        }

        if (filtered.length > 0) {
          cacheDiscoveredModels('grok', filtered, cleanKey);
          return {
            success: true,
            models: filtered,
            message: `Đã nạp thành công ${filtered.length} mô hình Grok từ xAI Key của bạn!`,
          };
        }
      }

      return {
        success: false,
        models: [],
        message: resp
          ? `xAI Grok API từ chối Key (HTTP ${resp.status}). Vui lòng kiểm tra lại xAI API Key.`
          : 'Không thể kết nối tới xAI Grok API (lỗi mạng hoặc CORS).',
      };
    }

    // 6. PLUGIN NGOÀI (Kiểm tra Key & Endpoint thật qua Backend SSRF-safe Proxy)
    clearTimeout(timeoutId);
    const cleanEndpoint = endpointUrl?.trim() || '';
    try {
      const pluginRes = await fetch('/api/plugin/discover-models', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          apiKey: cleanKey,
          endpoint: cleanEndpoint,
        }),
      });
      const pluginData = (await pluginRes.json().catch(() => ({}))) as {
        success?: boolean;
        vendor?: string;
        endpoint?: string;
        message?: string;
        httpStatus?: number;
        models?: Array<{
          id?: string;
          name?: string;
          tag?: string;
          description?: string;
          isLiveFromKey?: boolean;
          isRecommended?: boolean;
          brand?: string;
        }>;
      };
      const detectedVendor = pluginData?.vendor ? String(pluginData.vendor) : undefined;
      const detectedEndpoint = pluginData?.endpoint ? String(pluginData.endpoint) : undefined;
      const vendorTag = detectedVendor ? detectedVendor.toLowerCase().replace(/\s+/g, '') : 'custom';

      const realModels: DiscoveredModel[] = Array.isArray(pluginData?.models)
        ? pluginData.models.map((m, idx: number) => ({
            id: String(m.id || `model-${idx}`),
            name: String(m.name || m.id || `Model ${idx + 1}`),
            tag: String(m.tag || detectedVendor || 'Plugin Model'),
            description: m.description,
            isLiveFromKey: Boolean(m.isLiveFromKey ?? true),
            isRecommended: Boolean(m.isRecommended ?? idx === 0),
            brand: String(m.brand || vendorTag || 'custom'),
          }))
        : [];

      if (pluginRes.ok && pluginData?.success && realModels.length > 0) {
        const pluginCacheKey = cleanKey || detectedEndpoint || cleanEndpoint;
        if (pluginCacheKey) {
          cacheDiscoveredModels('plugin', realModels, pluginCacheKey);
        }
        return {
          success: true,
          models: realModels,
          detectedVendor,
          detectedEndpoint,
          message:
            pluginData.message ||
            `Đã xác thực API Key nhà phát triển ${detectedVendor || 'Plugin'} và tải ${realModels.length} mô hình thực tế.`,
        };
      }

      return {
        success: false,
        models: [],
        detectedVendor,
        detectedEndpoint,
        message:
          pluginData?.message ||
          `Nhận diện nhà phát triển: ${detectedVendor || 'Chưa xác định'} — API từ chối liệt kê model (HTTP ${pluginData?.httpStatus || pluginRes.status}).`,
      };
    } catch (pluginErr: unknown) {
      const msg = pluginErr instanceof Error ? pluginErr.message : 'Lỗi mạng';
      return {
        success: false,
        models: [],
        message: `Không thể kiểm tra API Key Plugin Webhook qua máy chủ: ${msg}.`,
      };
    }
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = err instanceof Error ? err.message : 'Không xác định';
    return {
      success: false,
      models: [],
      message: isAbort
        ? 'Quá thời gian kết nối (Timeout). Vui lòng kiểm tra lại mạng hoặc Proxy.'
        : `Lỗi kết nối khi đọc Models: ${msg}`,
    };
  }
}

