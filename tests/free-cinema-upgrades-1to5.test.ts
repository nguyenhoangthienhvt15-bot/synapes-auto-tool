import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleStudioApiRequest, issueServerAuthToken } from '../server/studioBackendEngine.mjs';
import { generateFreeKeyframeImageServer } from '../server/imageKeyframeService.mjs';
import { submitVideoAiJobServer, sanitizePublicRenderJobRecord } from '../server/videoAiOrchestrator.mjs';
import { buildConsistentCharacterI2VPrompt } from '../src/services/videoAiService';
import { buildPantomimeSlapstickStoryboard } from '../src/services/aiScriptGeneratorService';
import { inferFoleyCuesFromScene, synthesizeFoleyPcm } from '../src/utils/foleySfxEngine';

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

describe('Upgrades 1-5: 100% Free ($0) Pixar Multi-Character Animation Stack', () => {
  it('1. Upgrade 1: /api/image-keyframe/providers & generate return real PNG and fail honestly (Zero Fake Activity)', async () => {
    const port = await startTestServer();
    const token = issueServerAuthToken('FREE_KF_01');

    const provRes = await fetch(`http://127.0.0.1:${port}/api/image-keyframe/providers`);
    expect(provRes.status).toBe(200);
    const provJson = await provRes.json();
    expect(provJson.providers.some((p: { id: string }) => p.id === 'pollinations-flux')).toBe(true);

    const emptyRes = await fetch(`http://127.0.0.1:${port}/api/image-keyframe/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ provider: 'pollinations-flux', prompt: '   ' }),
    });
    expect(emptyRes.status).toBe(400);

    // Stub fetch returning real PNG magic bytes
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);
    const mockFetch = async () =>
      new Response(fakePng, { status: 200, headers: { 'Content-Type': 'image/png' } });
    const generated = await generateFreeKeyframeImageServer({
      provider: 'pollinations-flux',
      prompt: 'Cute green frog holding bamboo fishing rod',
      characterAnchors: ['Frog: plump olive green skin'],
      safeOutboundFetch: mockFetch,
    });
    expect(generated.ok).toBe(true);
    expect(generated.imageUrl).toMatch(/^data:image\/png;base64,/);

    // Zero fake fallback when upstream returns 503
    const failed = await generateFreeKeyframeImageServer({
      provider: 'pollinations-flux',
      prompt: 'Frog jumping',
      safeOutboundFetch: async () => new Response('down', { status: 503 }),
    });
    expect(failed.ok).toBe(false);
    expect(failed.httpStatus).toBe(503);
  });

  it('2. Upgrade 2: Multi-Reference I2V, Start-End Frame Chaining, 2-4s cuts & Multi-Take seed', async () => {
    const spec = buildConsistentCharacterI2VPrompt({
      scenePrompt: 'Green frog pulls spotted snake slingshot',
      characterAnchors: ['Frog: green', 'Snake: orange brown spotted'],
      referenceImageUrls: [
        'https://cdn.example.com/frog.png',
        'https://cdn.example.com/snake.png',
      ],
      endFrameImageUrl: 'https://cdn.example.com/end.png',
      fixedSeed: 88123,
      pantomimeMode: true,
    });
    expect(spec.consistencyLocked).toBe(true);
    expect(spec.referenceImageUrls).toHaveLength(2);
    expect(spec.endFrameImageUrl).toBe('https://cdn.example.com/end.png');
    expect(spec.enrichedPrompt).toContain('non-verbal expressive cartoon pantomime');

    const uploadedEndpoints: string[] = [];
    let capturedBody: Record<string, unknown> | null = null;
    const outcome = await submitVideoAiJobServer({
      provider: 'comfyui-kaggle-gpu',
      prompt: spec.enrichedPrompt,
      imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      referenceImageUrls: [
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ],
      endFrameImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      durationSec: 2,
      generateAudio: true,
      seed: 88123,
      takeIndex: 2,
      workerUrl: 'https://kaggle-worker.trycloudflare.com',
      safeOutboundFetch: async (url: string, init?: { body?: string }) => {
        if (url.endsWith('/upload/image')) {
          uploadedEndpoints.push(url);
          return new Response(JSON.stringify({ name: `uploaded_${uploadedEndpoints.length}.png` }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        capturedBody = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ prompt_id: 'comfy_flf2v_99' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    expect(outcome.ok).toBe(true);
    expect(uploadedEndpoints).toHaveLength(4);
    const workflowGraph = (capturedBody as { prompt?: Record<string, { class_type?: string; inputs?: Record<string, unknown> }> })?.prompt;
    expect(workflowGraph?.['12']?.class_type).toBe('WanVideoFirstLastFrameEncode');
    expect(workflowGraph?.['12']?.inputs?.num_frames).toBe(33);
    expect(workflowGraph?.['15']?.class_type).toBe('MMAudioSampler');
    expect(workflowGraph?.['15']?.inputs?.duration).toBe(2);
    expect(sanitizePublicRenderJobRecord(outcome.jobRecord).takeIndex).toBe(2);
  });

  it('3. Upgrade 3: Non-verbal Pantomime storyboard & deterministic Foley DSP synthesizer ($0)', () => {
    const scenes = buildPantomimeSlapstickStoryboard({
      storyConcept: 'Green frog clumsy fishing prank in lotus swamp',
      characterAnchors: ['Frog: green', 'Stork: white'],
      shotDurationsSec: [3, 2, 3, 2, 4, 2],
    });
    expect(scenes).toHaveLength(6);
    expect(scenes.every((s) => s.voiceover === '' && s.subtitleStyle === 'off')).toBe(true);
    expect(scenes.every((s) => (s.foleyCues || []).length >= 1)).toBe(true);

    const inferred = inferFoleyCuesFromScene('Frog stretches snake slingshot and splashes into pond');
    expect(inferred.some((c) => c.type === 'water_splash' || c.type === 'boing_stretch')).toBe(true);

    const pcm = synthesizeFoleyPcm('boing_stretch', 22050);
    expect(pcm.length).toBeGreaterThan(2048);
    let maxAmp = 0;
    for (let i = 0; i < pcm.length; i++) {
      expect(Number.isFinite(pcm[i])).toBe(true);
      maxAmp = Math.max(maxAmp, Math.abs(pcm[i]));
    }
    expect(maxAmp).toBeGreaterThan(0.1);
  });

  it('4. Upgrade 4 & 5: Mini-NLE trim/speed/4:3/Foley wiring & Free ComfyUI FLF2V+MMAudio workflow JSON', () => {
    const stitcherSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/MultiClipStitcherStudio.tsx'),
      'utf8'
    );
    expect(stitcherSrc).toContain('computeClipEffectiveDuration');
    expect(stitcherSrc).toContain('mixFoleyCuesToAudioBuffer');
    expect(stitcherSrc).toContain('4:3-pillarbox');

    const workflowRaw = fs.readFileSync(
      path.join(ROOT, 'workflows/comfyui_pixar_3d_flf2v_mmaudio_free.json'),
      'utf8'
    );
    const workflowJson = JSON.parse(workflowRaw);
    expect(workflowJson._meta.costUsd).toBe(0);
    expect(workflowJson['12'].class_type).toBe('WanVideoFirstLastFrameEncode');
    expect(workflowJson['15'].class_type).toBe('MMAudioSampler');
  });
});
