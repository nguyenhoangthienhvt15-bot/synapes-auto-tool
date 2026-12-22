import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractComfyCapabilitiesFromObjectInfo,
  inspectComfyUiCapabilitiesServer,
  buildComfyUiPixarFlf2vGraph,
} from '../server/comfyuiGraphBuilder.mjs';
import { submitVideoAiJobServer } from '../server/videoAiOrchestrator.mjs';

const ROOT = process.cwd();

describe('Free GPU Auto-Adapt & 1-Click UX Simplification ($0)', () => {
  it('1. Auto-discovers installed Wan/Flux model filenames & adapts graph nodes gracefully when optional nodes are absent', async () => {
    const partialObjectInfo = {
      CheckpointLoaderSimple: {
        input: {
          required: {
            ckpt_name: [['v1-5-pruned.safetensors', 'flux1-schnell-Q8_0.gguf']],
          },
        },
      },
      WanVideoModelLoader: {
        input: {
          required: {
            model: [['wan2.1_i2v_480p_14B_fp8_e4m3fn.safetensors']],
          },
        },
      },
      WanVideoImageToVideoEncode: {},
      VHS_VideoCombine: {},
      // Missing: WanVideoFirstLastFrameEncode, IPAdapterFaceID, MMAudioSampler
    };

    const caps = extractComfyCapabilitiesFromObjectInfo(partialObjectInfo);
    expect(caps?.discoveredCheckpoint).toBe('flux1-schnell-Q8_0.gguf');
    expect(caps?.discoveredWanModel).toBe('wan2.1_i2v_480p_14B_fp8_e4m3fn.safetensors');
    expect(caps?.hasFlf2vEncode).toBe(false);
    expect(caps?.hasIpAdapter).toBe(false);
    expect(caps?.hasMmaudio).toBe(false);

    const adaptedGraph = buildComfyUiPixarFlf2vGraph({
      prompt: 'Frog jumping over lotus leaf',
      startImageName: 'start.png',
      endImageName: 'end.png',
      referenceImageNames: ['frog_sheet.png'],
      durationSec: 3,
      enableMmaudio: true,
      capabilities: caps,
    });

    // Injects exact discovered filenames
    expect(adaptedGraph['1'].inputs.ckpt_name).toBe('flux1-schnell-Q8_0.gguf');
    expect(adaptedGraph['11'].inputs.model).toBe('wan2.1_i2v_480p_14B_fp8_e4m3fn.safetensors');
    // Gracefully degrades FLF2V -> I2V when FLF2V node is not installed
    expect(adaptedGraph['12'].class_type).toBe('WanVideoImageToVideoEncode');
    // Gracefully bypasses IPAdapter & disables MMAudioSampler without broken node links
    expect(adaptedGraph['7']).toBeUndefined();
    expect(adaptedGraph['8'].inputs.model).toEqual(['1', 0]);
    expect(adaptedGraph['15']).toBeUndefined();
    expect(adaptedGraph['16'].inputs.audio).toBeUndefined();
  });

  it('2. submitVideoAiJobServer calls inspectComfyUiCapabilitiesServer & injects discovered Wan model into ComfyUI /prompt', async () => {
    let submittedPrompt: Record<string, { class_type?: string; inputs?: Record<string, unknown> }> | null = null;
    const mockWorkerUrl = 'https://autoadapt-kaggle.trycloudflare.com';

    const caps = await inspectComfyUiCapabilitiesServer({
      workerUrl: mockWorkerUrl,
      bypassCache: true,
      safeOutboundFetch: async () =>
        new Response(
          JSON.stringify({
            CheckpointLoaderSimple: { input: { required: { ckpt_name: [['flux1-schnell-fp8.safetensors']] } } },
            WanVideoModelLoader: {
              input: { required: { model: [['custom_wan21_kaggle_fp8.safetensors']] } },
            },
            WanVideoFirstLastFrameEncode: {},
            WanVideoImageToVideoEncode: {},
            IPAdapterFaceID: {},
            MMAudioSampler: {},
            VHS_VideoCombine: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    });
    expect(caps?.discoveredWanModel).toBe('custom_wan21_kaggle_fp8.safetensors');

    const outcome = await submitVideoAiJobServer({
      provider: 'comfyui-kaggle-gpu',
      prompt: 'Pixar frog catching dragonfly',
      durationSec: 4,
      generateAudio: true,
      workerUrl: mockWorkerUrl,
      safeOutboundFetch: async (url: string, init?: { body?: string }) => {
        if (url.endsWith('/object_info')) {
          return new Response(
            JSON.stringify({
              WanVideoModelLoader: {
                input: { required: { model: [['custom_wan21_kaggle_fp8.safetensors']] } },
              },
              WanVideoFirstLastFrameEncode: {},
              MMAudioSampler: {},
              IPAdapterFaceID: {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        submittedPrompt = JSON.parse(String(init?.body || '{}')).prompt;
        return new Response(JSON.stringify({ prompt_id: 'comfy_auto_01' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.jobRecord.comfyAdaptedModel).toBe('custom_wan21_kaggle_fp8.safetensors');
    expect(submittedPrompt?.['11']?.inputs?.model).toBe('custom_wan21_kaggle_fp8.safetensors');
  });

  it('3. Simplified 1-Click Free Flow wires into Studio Panel, Workspace, Player & CreateProjectModal', () => {
    const panelSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/VideoAiSceneStudioPanel.tsx'),
      'utf8'
    );
    expect(panelSrc).toContain('handleOneClickAutoProduce');
    expect(panelSrc).toContain('handleInlineConnectComfyGpu');
    expect(panelSrc).toContain('Sản Xuất Tự Động 1 Chạm ($0)');
    expect(panelSrc).toContain('showAdvancedFreeStack');
    expect(panelSrc).toContain('Xuất MP4 Ngay');

    const workspaceSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/ProjectReviewWorkspace.tsx'),
      'utf8'
    );
    expect(workspaceSrc).toContain('onUpdateAiConfig={onUpdateAiConfig}');
    expect(workspaceSrc).toContain('onTriggerMp4Export=');

    const playerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/AiCinemaPlayer.tsx'),
      'utf8'
    );
    expect(playerSrc).toContain('exportMp4Download:');

    const modalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/CreateProjectModal.tsx'),
      'utf8'
    );
    expect(modalSrc).toContain('Chọn Nhanh 3D Miễn Phí ($0 • 4:3 + Foley)');
  });
});

