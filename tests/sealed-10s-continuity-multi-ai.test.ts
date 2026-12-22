import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SEALED_SEGMENT_DURATION_SEC,
  normalizeStoryboardToSealedDuration,
  extractProjectContinuityBible,
  buildNextLinked10sEpisodeProject,
  evaluateContinuityCompatibility,
  collectOrderedSeriesChain,
  computeMatchCutEntryVector,
  deriveSeriesSeed,
} from '../src/services/videoContinuityChainService';
import {
  compileMultiAi3dSceneSpec,
  buildMultiAi3dExecutionPlan,
} from '../src/services/multiAi3dPromptOptimizer';
import { buildPantomimeSlapstickStoryboard } from '../src/services/aiScriptGeneratorService';
import { submitVideoAiJobServer } from '../server/videoAiOrchestrator.mjs';
import { AIProviderConfig, Project } from '../src/types';

const ROOT = process.cwd();

function makeSampleEpisode1(): Project {
  const scenes = buildPantomimeSlapstickStoryboard({
    storyConcept: 'Ếch con đi câu cá trong khu đầm lầy nắng sớm',
    characterAnchors: [
      'Ếch Xanh: plump olive green frog with amber eyes and turquoise mark',
      'Cò Trắng: tall white stork with orange beak and half-lidded eyes',
    ],
    sealedDurationSec: 10,
  });
  const base: Project = {
    id: 'proj_frog_ep1',
    code: 'QA_01',
    title: 'Ếch Con Đầm Lầy • Tập 1',
    status: 'pending_approval',
    aspectRatio: '16:9',
    framingMode: '4:3-pillarbox',
    videoGenre: '3d-animation',
    pantomimeMode: true,
    lockWikimediaSearch: true,
    editSkillPreset: 'slapstick-pantomime-3d',
    model3dStyle: 'pixar-cgi',
    sealedDurationSec: 10,
    multiAi3dDetailTier: 'ultra-micro-3d',
    duration: 10,
    targetChannels: ['youtube'],
    videoUrl: '',
    thumbnailUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
    characterSheets: [
      {
        id: 'char_1',
        name: 'Ếch Xanh',
        visualAnchor: 'plump olive green frog, cream belly, huge amber eyes',
        referenceImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      },
      {
        id: 'char_2',
        name: 'Cò Trắng',
        visualAnchor: 'tall white stork with orange beak, deadpan half-lidded eyes',
        referenceImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      },
    ],
    musicTrack: {
      name: 'Nhạc Nền Đầm Lầy Pizzicato ($0)',
      license: 'Free DSP',
      volume: 38,
      duckingEnabled: true,
    },
    storyboard: scenes,
    metadata: {
      title: 'Ếch Con Đầm Lầy • Tập 1',
      description: 'Video 3D kịch câm niêm phong 10 giây',
      tags: ['#3d', '#pantomime'],
    },
    aiSource: { type: 'internal-3d-studio', name: 'Synapes 3D' },
    createdAt: '2026-12-08T02:00:00.000Z',
  };
  base.continuityBible = extractProjectContinuityBible(
    base,
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
  );
  return base;
}

describe('Sealed 10s Production, Cross-Video Continuity Chain & Multi-AI 3D Optimizer', () => {
  it('1. Strictly seals arbitrary storyboards and Pantomime 3D beats to exact 10.0 seconds', () => {
    const raw6Scenes = buildPantomimeSlapstickStoryboard({
      storyConcept: 'Chú ếch xanh trượt bùn',
    });
    expect(raw6Scenes.length).toBe(6);

    const sealed = normalizeStoryboardToSealedDuration(raw6Scenes, SEALED_SEGMENT_DURATION_SEC);
    expect(sealed.length).toBeLessThanOrEqual(4);
    expect(sealed[0].startSec).toBe(0);
    expect(sealed[sealed.length - 1].endSec).toBe(10);
    for (let i = 1; i < sealed.length; i += 1) {
      expect(sealed[i].startSec).toBe(sealed[i - 1].endSec);
    }

    const native10s = buildPantomimeSlapstickStoryboard({
      storyConcept: 'Chú ếch xanh đi câu',
      sealedDurationSec: 10,
    });
    expect(native10s.length).toBe(4);
    expect(native10s[native10s.length - 1].endSec).toBe(10);
  });

  it('2. Chains Episode 1 (10s) -> Episode 2 (10s) -> Episode 3 (10s) with high continuity score and penalizes mismatches', () => {
    const ep1 = makeSampleEpisode1();
    const ep2 = buildNextLinked10sEpisodeProject({
      parentProject: ep1,
      nextBeatConcept: 'Ếch xanh bị cò trắng gắp lên không trung rồi rơi vào bãi sen',
    });
    const ep3 = buildNextLinked10sEpisodeProject({
      parentProject: ep2,
      nextBeatConcept: 'Trăn đốm xuất hiện cuộn quanh bè sen khiến ếch xanh hốt hoảng',
    });

    expect(ep2.duration).toBe(10);
    expect(ep2.sealedDurationSec).toBe(10);
    expect(ep2.storyboard[ep2.storyboard.length - 1].endSec).toBe(10);
    expect(ep2.continuityBible?.seriesId).toBe(ep1.continuityBible?.seriesId);
    expect(ep2.continuityBible?.episodeIndex).toBe(2);
    expect(ep3.continuityBible?.episodeIndex).toBe(3);
    expect(ep2.storyboard[0].imageUrl).toBe(ep1.continuityBible?.terminalFrameUrl);
    expect(ep2.storyboard[0].cameraMotion).toBe(
      computeMatchCutEntryVector(ep1.continuityBible?.cameraExitVector)
    );
    expect(ep2.storyboard[0].continuitySeed).toBe(
      deriveSeriesSeed(ep1.continuityBible!.seriesId, 2, 1)
    );

    const report12 = evaluateContinuityCompatibility(ep1, ep2);
    const report23 = evaluateContinuityCompatibility(ep2, ep3);
    expect(report12.totalScore).toBeGreaterThanOrEqual(90);
    expect(report12.grade).toBe('seamless');
    expect(report23.totalScore).toBeGreaterThanOrEqual(90);

    const ordered = collectOrderedSeriesChain([ep3, ep1, ep2], ep2);
    expect(ordered.map((p) => p.continuityBible?.episodeIndex)).toEqual([1, 2, 3]);

    // Unrelated mismatched project scores significantly lower
    const unrelated: Project = {
      ...ep1,
      id: 'proj_unrelated_news',
      title: 'Bản Tin Tài Chính 9:16',
      aspectRatio: '9:16',
      framingMode: '9:16',
      pantomimeMode: false,
      duration: 45,
      sealedDurationSec: undefined,
      characterSheets: [],
      continuityBible: undefined,
      storyboard: [
        {
          ...ep1.storyboard[0],
          startSec: 0,
          endSec: 45,
          imageUrl: '',
          lightingStyle: 'cyberpunk',
          cameraMotion: 'orbit',
        },
      ],
    };
    const badReport = evaluateContinuityCompatibility(ep1, unrelated);
    expect(badReport.totalScore).toBeLessThan(50);
    expect(badReport.recommendations.length).toBeGreaterThan(0);
  });

  it('3. Compiles 6-layer Multi-AI 3D micro-detail specs with provider-specific adapters & negative prompt shield', () => {
    const ep1 = makeSampleEpisode1();
    const specComfy = compileMultiAi3dSceneSpec({
      scene: ep1.storyboard[0],
      project: ep1,
      provider: 'comfyui-kaggle-gpu',
      detailTier: 'ultra-micro-3d',
    });
    expect(specComfy.providerAdapter).toBe('wan2.2-flf2v-motion-first');
    expect(specComfy.pbrMaterialSpec).toContain('subsurface scattering');
    expect(specComfy.negativePrompt).toContain('extra fingers');
    expect(specComfy.negativePrompt).toContain('text overlay');
    expect(specComfy.detailScore).toBeGreaterThanOrEqual(75);
    expect(specComfy.compiledPrompt).toContain('Series');

    const specKling = compileMultiAi3dSceneSpec({
      scene: ep1.storyboard[1],
      project: ep1,
      provider: 'kling-official',
      detailTier: 'cinema-pbr-3d',
      prevScene: ep1.storyboard[0],
    });
    expect(specKling.providerAdapter).toBe('kling-official-theatrical-3d');
    expect(specKling.compiledPrompt).toContain('[3D Geometry]');
    expect(specKling.opticalLensSpec).toContain('match-cut momentum');

    const specZhipu = compileMultiAi3dSceneSpec({
      scene: ep1.storyboard[0],
      project: ep1,
      provider: 'zhipu-cogvideox',
      detailTier: 'standard-3d',
    });
    expect(specZhipu.providerAdapter).toBe('cogvideox-structured-cinema');

    const mockAiCfg: AIProviderConfig = {
      mode: 'gemini',
      activeProvider: 'gemini',
      gemini: { apiKey: '', model: 'gemini-2.0-flash', ttsVoice: '' },
      openai: { apiKey: '', model: 'gpt-4o', endpointUrl: '' },
      claude: { apiKey: '', model: 'claude-3-7-sonnet', endpointUrl: '' },
      deepseek: { apiKey: '', model: 'deepseek-chat', endpointUrl: '' },
      grok: { apiKey: '', model: 'grok-2', endpointUrl: '' },
      plugin: { id: '', name: '', endpointUrl: '', apiToken: '', inputMapping: '', outputMapping: '' },
      videoAiEngine: {
        provider: 'comfyui-kaggle-gpu',
        workerUrl: 'https://demo-kaggle.trycloudflare.com',
        durationSec: 5,
      },
    };
    const plan = buildMultiAi3dExecutionPlan(ep1, mockAiCfg);
    expect(plan.sealedDurationSec).toBe(10);
    expect(plan.stages.length).toBe(3);
    expect(plan.stages[1].status).toBe('ready-free');
    expect(plan.stages[2].status).toBe('ready-free');
  });

  it('4. Backend submitVideoAiJobServer forwards negativePrompt & continuity metadata into ComfyUI graph & jobRecord', async () => {
    let submittedGraph: Record<string, { inputs?: Record<string, unknown> }> | null = null;
    const outcome = await submitVideoAiJobServer({
      provider: 'comfyui-kaggle-gpu',
      prompt: 'Pixar frog jumping across sunlit lily pads',
      negativePrompt: 'extra fingers, morphing anatomy, blurry watermark',
      durationSec: 3,
      seed: 7122026,
      continuityLinkId: 'SER_FROG_ep2_sc1',
      seriesId: 'SER_FROG',
      episodeIndex: 2,
      sealedDurationSec: 10,
      multiAi3dDetailTier: 'ultra-micro-3d',
      workerUrl: 'https://continuity-worker.trycloudflare.com',
      safeOutboundFetch: async (url: string, init?: { body?: string }) => {
        if (url.endsWith('/object_info')) {
          return new Response(
            JSON.stringify({
              WanVideoModelLoader: {
                input: { required: { model: [['wan2.2_flf2v_fp8.safetensors']] } },
              },
              WanVideoFirstLastFrameEncode: {},
              VHS_VideoCombine: {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        submittedGraph = JSON.parse(String(init?.body || '{}')).prompt;
        return new Response(JSON.stringify({ prompt_id: 'comfy_cont_02' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.jobRecord.continuityLinkId).toBe('SER_FROG_ep2_sc1');
    expect(outcome.jobRecord.seriesId).toBe('SER_FROG');
    expect(outcome.jobRecord.episodeIndex).toBe(2);
    expect(outcome.jobRecord.sealedDurationSec).toBe(10);
    expect(outcome.jobRecord.multiAi3dDetailTier).toBe('ultra-micro-3d');
    expect(outcome.jobRecord.negativePromptUsed).toBe(true);
    expect(String(submittedGraph?.['3']?.inputs?.text || '')).toContain('extra fingers');
    expect(String(submittedGraph?.['3']?.inputs?.text || '')).toContain('morphing anatomy');
  });

  it('5. UI components wire 10s sealed mode, Next Linked Episode trigger & Series Chain Stitcher cleanly', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT, 'src/components/CreateProjectModal.tsx'), 'utf8');
    expect(modalSrc).toContain('Niêm phong thời lượng đúng 10.0 giây');
    expect(modalSrc).toContain('Liên kết tiếp nối từ dự án trước');
    expect(modalSrc).toContain('buildNextLinked10sEpisodeProject');

    const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/VideoAiSceneStudioPanel.tsx'), 'utf8');
    expect(panelSrc).toContain('Tạo Tập Tiếp Theo (10s Liên Kết');
    expect(panelSrc).toContain('buildMultiAi3dExecutionPlan');
    expect(panelSrc).toContain('evaluateContinuityCompatibility');

    const stitcherSrc = fs.readFileSync(path.join(ROOT, 'src/components/MultiClipStitcherStudio.tsx'), 'utf8');
    expect(stitcherSrc).toContain('collectOrderedSeriesChain');
    expect(stitcherSrc).toContain('handleLoadSeriesChainToTimeline');
  });
});
