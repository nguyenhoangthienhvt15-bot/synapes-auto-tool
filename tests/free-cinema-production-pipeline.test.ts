import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleStudioApiRequest, issueServerAuthToken } from '../server/studioBackendEngine.mjs';
import {
  uploadImageToComfyUiWorker,
  buildComfyUiPixarFlf2vGraph,
  buildComfyUiFluxKeyframeGraph,
  checkComfyUiWorkerHealthServer,
  COMFYUI_REQUIRED_NODES,
} from '../server/comfyuiGraphBuilder.mjs';
import {
  computeFramingViewport,
  resolveTrimmedVideoTime,
  drawCinematicOpticalPass,
} from '../src/utils/cinemaOpticalEffects';
import { resolveActiveEditSkill } from '../src/utils/cinemaEditSkillsEngine';

const ROOT = process.cwd();
let testServer: http.Server | null = null;

async function startTestServer(): Promise<number> {
  testServer = http.createServer(async (req, res) => {
    const handled = await handleStudioApiRequest(req, res);
    if (!handled) {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise<void>((resolve) => testServer!.listen(0, '127.0.0.1', () => resolve()));
  const addr = testServer.address() as { port: number };
  return addr.port;
}

afterEach(async () => {
  if (testServer) {
    await new Promise<void>((resolve) => testServer!.close(() => resolve()));
    testServer = null;
  }
});

describe('Free Cinema Stack ($0) — Real ComfyUI Protocol, Optical Engine & Full UI Sync', () => {
  it('1. uploadImageToComfyUiWorker & buildComfyUiPixarFlf2vGraph produce valid ComfyUI graphs', async () => {
    const samplePngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    let capturedFormBody: unknown = null;
    const upRes = await uploadImageToComfyUiWorker({
      workerUrl: 'https://demo-kaggle.trycloudflare.com',
      imageInput: samplePngDataUrl,
      filenamePrefix: 'frog_ref',
      safeOutboundFetch: async (url: string, init?: { body?: unknown; method?: string }) => {
        expect(url).toBe('https://demo-kaggle.trycloudflare.com/upload/image');
        expect(init?.method).toBe('POST');
        capturedFormBody = init?.body;
        return new Response(JSON.stringify({ name: 'frog_ref_test.png', subfolder: '' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    expect(upRes.ok).toBe(true);
    expect(upRes.name).toBe('frog_ref_test.png');
    expect(capturedFormBody).toBeInstanceOf(FormData);

    // Build full FLF2V graph (Start + End + 2 Refs + MMAudio)
    const fullGraph = buildComfyUiPixarFlf2vGraph({
      prompt: 'Pixar frog slingshot comedy',
      startImageName: 'start.png',
      endImageName: 'end.png',
      referenceImageNames: ['char1.png', 'char2.png'],
      durationSec: 3,
      aspectRatio: '4:3-pillarbox',
      seed: 9988,
      enableMmaudio: true,
    });
    expect(Object.keys(fullGraph).every((k) => /^\d+$/.test(k))).toBe(true);
    expect(fullGraph['12'].class_type).toBe('WanVideoFirstLastFrameEncode');
    expect(fullGraph['12'].inputs.width).toBe(768);
    expect(fullGraph['12'].inputs.height).toBe(576);
    expect(fullGraph['12'].inputs.num_frames).toBe(49);
    expect(fullGraph['15'].class_type).toBe('MMAudioSampler');

    // Build I2V-only graph (no End-Frame, no Refs, no MMAudio) -> cleanly prunes unused nodes
    const minGraph = buildComfyUiPixarFlf2vGraph({
      prompt: 'Minimal T2V',
      durationSec: 2,
      enableMmaudio: false,
    });
    expect(minGraph['12'].class_type).toBe('WanVideoImageToVideoEncode');
    expect(minGraph['15']).toBeUndefined();
    expect(minGraph['7']).toBeUndefined();

    const kfGraph = buildComfyUiFluxKeyframeGraph({
      prompt: 'Cute frog on lotus leaf',
      width: 1024,
      height: 768,
      seed: 777,
      referenceImageNames: ['char1.png'],
    });
    expect(kfGraph['7'].inputs.model).toEqual(['6', 0]);
    expect(kfGraph['9'].class_type).toBe('SaveImage');
  });

  it('2. /api/video-ai/comfyui-health & /api/video-ai/free-kit/* enforce auth, SSRF guard & serve Kaggle kit', async () => {
    const port = await startTestServer();
    const unauth = await fetch(`http://127.0.0.1:${port}/api/video-ai/comfyui-health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workerUrl: 'https://demo.trycloudflare.com' }),
    });
    expect(unauth.status).toBe(401);

    const token = issueServerAuthToken('KIT_USER_01');
    const ssrfRes = await fetch(`http://127.0.0.1:${port}/api/video-ai/comfyui-health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ workerUrl: 'https://127.0.0.1:8188' }),
    });
    expect(ssrfRes.status).toBe(403);

    const health = await checkComfyUiWorkerHealthServer({
      workerUrl: 'https://kaggle-t4.trycloudflare.com',
      safeOutboundFetch: async (url: string) => {
        if (url.endsWith('/system_stats')) {
          return new Response(
            JSON.stringify({
              system: { comfyui_version: '0.3.14' },
              devices: [{ name: 'Tesla T4', vram_total: 16 * 1024 ** 3, vram_free: 14 * 1024 ** 3 }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const objInfo: Record<string, unknown> = {};
        for (const node of COMFYUI_REQUIRED_NODES) objInfo[node] = {};
        return new Response(JSON.stringify(objInfo), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    expect(health.ok).toBe(true);
    expect(health.readyForFlf2v).toBe(true);
    expect(health.readyForMmaudio).toBe(true);
    expect(health.gpus?.[0].name).toBe('Tesla T4');

    const nbRes = await fetch(`http://127.0.0.1:${port}/api/video-ai/free-kit/kaggle-notebook`);
    expect(nbRes.status).toBe(200);
    const nbJson = await nbRes.json();
    expect(nbJson.nbformat).toBe(4);
    expect(Array.isArray(nbJson.cells)).toBe(true);

    const wfRes = await fetch(`http://127.0.0.1:${port}/api/video-ai/free-kit/workflow`);
    expect(wfRes.status).toBe(200);
    const wfJson = await wfRes.json();
    expect(wfJson['1'].class_type).toBe('CheckpointLoaderSimple');
  });

  it('3. Optical engine, 4:3 pillarbox math, trim+speed seek & slapstick-pantomime-3d skill work accurately', () => {
    const vp43 = computeFramingViewport(1280, 720, '4:3-pillarbox');
    expect(vp43).toEqual({ x: 160, y: 0, w: 960, h: 720, isPillarbox43: true });

    const vp169 = computeFramingViewport(1280, 720, '16:9');
    expect(vp169).toEqual({ x: 0, y: 0, w: 1280, h: 720, isPillarbox43: false });

    const seekSec = resolveTrimmedVideoTime(1.0, 5.0, 0.5, 2.5, 1.5);
    expect(seekSec).toBeCloseTo(2.0, 2);

    const fakeGrad = { addColorStop: () => {} };
    const mockCtx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      rect: () => {},
      clip: () => {},
      fillRect: () => {},
      createLinearGradient: () => fakeGrad,
      createRadialGradient: () => fakeGrad,
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;
    expect(() =>
      drawCinematicOpticalPass(mockCtx, vp43, {
        clockSec: 1.2,
        lightingStyle: 'golden-hour',
        cameraMotion: 'pan-right',
        isStaticKeyframe: true,
      })
    ).not.toThrow();

    const activeSkill = resolveActiveEditSkill({ pantomimeMode: true });
    expect(activeSkill.id).toBe('slapstick-pantomime-3d');
    expect(activeSkill.defaultSubtitleStyle).toBe('off');
    expect(activeSkill.transitionDurationSec).toBe(0.22);
  });

  it('4. AiCinemaPlayer, CreateProjectModal, VideoAiSceneStudioPanel & AiEngineSettingsView wire the Free Stack ($0) end-to-end', () => {
    const playerSrc = fs.readFileSync(path.join(ROOT, 'src/components/AiCinemaPlayer.tsx'), 'utf8');
    expect(playerSrc).toContain('synthesizeFoleyPcm');
    expect(playerSrc).toContain('previewFoleyCue');
    expect(playerSrc).toContain('computeFramingViewport');
    expect(playerSrc).toContain('drawCinematicOpticalPass');
    expect(playerSrc).toContain('resolveTrimmedVideoTime');

    const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/CreateProjectModal.tsx'), 'utf8');
    expect(modalSrc).toContain('buildPantomimeSlapstickStoryboard');
    expect(modalSrc).toContain('enablePantomime3d');
    expect(modalSrc).toContain('4:3-pillarbox');

    const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/VideoAiSceneStudioPanel.tsx'), 'utf8');
    expect(panelSrc).toContain('handleBatchDrawKeyframes');
    expect(panelSrc).toContain('autoChainLastFrame');
    expect(panelSrc).toContain('/api/video-ai/free-kit/kaggle-notebook');

    const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/AiEngineSettingsView.tsx'), 'utf8');
    expect(settingsSrc).toContain('/api/video-ai/comfyui-health');
    expect(settingsSrc).toContain('handleCheckComfyUiHealth');
  });
});
