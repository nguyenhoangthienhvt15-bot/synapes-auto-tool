# Synapes Auto Video Studio — Production Architecture v7.0

Kiến trúc phân tách **Zero-Local-RAM Compute** dành cho máy phát triển 8GB RAM, kết hợp **3-Tier Anti-Fake Guardrails**, **Multi-Agent Writers' Room**, **Chrome/Edge Extension MV3**, và **Cloud Railway/Render + Kaggle ComfyUI GPU Worker**.

## Active Production Runtime vs. Optional Cloud-Swarm Profile
- **Active Production Runtime (mặc định khi chạy `docker compose up`):**
  - `frontend-web`: React 19 + Vite + Three.js + Wawa-Lipsync + Mediabunny WebCodecs (`src/features/`, `src/shared/`).
  - `backend-worker`: Node.js ESM HTTP server (`server.js`, `server/studioBackendEngine.mjs`, `server/middleware/`, `server/routes/`) lưu trữ bằng Atomic JSON Store + PostgreSQL KV Mirror (`server/dbVaultStore.mjs`), kết nối trực tiếp tới `COMFYUI_WORKER_URL` qua `server/videoAiOrchestrator.mjs`.
- **Optional Cloud-Swarm Profile (`docker compose --profile cloud-swarm up`):**
  - `redis`, `litellm`, `swarm-orchestrator` (`services/swarm-agent/main.py`): Các dịch vụ mở rộng tùy chọn; hiện tại Node Backend **chưa gọi trực tiếp** sang `SWARM_AGENT_URL`, `LITELLM_GATEWAY_URL` hay `REDIS_URL`.

```mermaid
flowchart TB
  subgraph Client["Trình duyệt người dùng & Chrome Extension MV3 (8GB RAM Safe)"]
    UI["CreateProjectModal.tsx\nSemantic Router + 4-Agent Room"]
    Three["Three.js + GLTFLoader\n+ wass08/wawa-lipsync Visemes"]
    Muxer["Vanilagy/mediabunny\nWebCodecs H.264/AAC + File System API"]
    Ext["extension-mv3\nBYOK AES-GCM Vault + YouTube DNA + Offscreen 4K"]
    UI --> Three --> Muxer
    Ext --> UI
  end

  subgraph CoreCloud["Active Cloud Runtime (Node.js + PostgreSQL KV)"]
    API["Node Backend\nstudioBackendEngine.mjs + middleware + routes"]
    Vault["Atomic JSON + PostgreSQL KV Mirror"]
    API <--> Vault
  end

  subgraph OptionalSwarm["Optional Profile: cloud-swarm (Chưa nối dây vào Node)"]
    Swarm["FastAPI Swarm Orchestrator"]
    LLM["LiteLLM Gateway"]
    Redis["Redis Queue"]
    Swarm <--> LLM
    Swarm <--> Redis
  end

  subgraph Kaggle["Kaggle Dual-T4 30GB VRAM / Cloudflared Tunnel"]
    Comfy["ComfyUI Headless Engine\ncomfyui_pixar_3d_pipeline.json"]
    Wan["Flux.1 + IPAdapter FaceID + Wan2.1 I2V + LatentSync"]
    Comfy --> Wan
  end

  Client <--> CoreCloud
  CoreCloud -- "/api/render-jobs/submit -> COMFYUI_WORKER_URL" --> Kaggle
```

## Các thành phần nâng cấp trọng tâm
1. **3-Tier Anti-Fake Activity Guardrails**: `.cursorrules`, `.clinerules`, `AGENTS.md`, `.semgrep/no-fake-activity.yml`, `tests/anti-fake-activity.test.ts` (Vitest), `tests/e2e/anti-fake-activity.spec.ts` (Playwright), `.github/workflows/quality-gate.yml`.
2. **Semantic Intent Router & Multi-Agent Writers' Room**: Tự động phân luồng Tin tức/Tài chính, Hoạt hình 3D Kids (tự động khóa tìm ảnh Wikimedia & bật nhãn COPPA Made for Kids), và Khoa học/Toán học Manim+Three.js.
3. **Real-time 3D Lip-Sync & Zero-OOM WebCodecs Export**: Nạp nhân vật `.glb` qua `GLTFLoader`, phân tích âm thanh thời gian thực qua `wawa-lipsync`, đóng gói MP4 H.264/AAC trực tiếp ra ổ đĩa qua `mediabunny` + `StreamTarget`.
4. **Companion Extension Manifest V3**: Mã hóa khóa BYOK bằng `AES-GCM` 256-bit cục bộ, bóc tách DNA YouTube/TikTok, tách nền nhân vật 1 chạm, Offscreen 4K Export & Native Messaging FFmpeg.
