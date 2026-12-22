import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { runMultiAgentWritersRoom } from '../src/services/multiAgentWritersRoom';
import { routeSemanticPipeline } from '../src/services/semanticPipelineRouter';
import { buildConsistentCharacterI2VPrompt } from '../src/services/videoAiService';
import { alignScenesToAudioDurations } from '../src/services/voiceStudioService';
import {
  applyMorphTargetExpression,
  evaluateSmoothCameraCurve,
  resolveExpressionFromNarration,
} from '../src/utils/threeDStageRenderer';
import { stitchVideoClipsToMp4 } from '../src/utils/webCodecsMp4Exporter';

const ROOT = process.cwd();

describe('Strategic 3D Video Generation Upgrades (Phase 1 -> Phase 3)', () => {
  it('1. Writers Room honors 10s short duration accurately (3 scenes summing to 10s, not 16s)', async () => {
    const prompt = 'Hoạt hình 3D sư tử con Lu và thỏ trắng Bun tung hứng táo trên đồi cỏ';
    const route = routeSemanticPipeline(prompt, 'skill-3d-character');
    const room = await runMultiAgentWritersRoom({
      prompt,
      route,
      targetDurationSec: 10,
    });

    expect(room.storyArchitectScenes.length).toBe(3);
    const totalSec = room.storyArchitectScenes.reduce((acc, s) => acc + s.durationSec, 0);
    expect(totalSec).toBe(10);
    expect(room.rubricCritic.totalScore).toBeGreaterThanOrEqual(75);
  });

  it('2. alignScenesToAudioDurations synchronizes storyboard timestamps to measured audio & target duration', () => {
    const baseScenes = [
      { id: 1, startSec: 0, endSec: 4, timeRange: '00:00 - 00:04' },
      { id: 2, startSec: 4, endSec: 8, timeRange: '00:04 - 00:08' },
      { id: 3, startSec: 8, endSec: 12, timeRange: '00:08 - 00:12' },
    ];
    const aligned = alignScenesToAudioDurations(baseScenes, [2.7, 3.7, 2.7], 10);
    expect(aligned[0].startSec).toBe(0);
    expect(aligned[0].endSec).toBe(aligned[1].startSec);
    expect(aligned[1].endSec).toBe(aligned[2].startSec);
    expect(aligned[2].endSec).toBe(10);
    expect(aligned[2].timeRange).toMatch(/^\d{2}:\d{2} - 00:10$/);
  });

  it('3. buildConsistentCharacterI2VPrompt locks reference image, anchor prompt, and fixed seed across shots', () => {
    const res = buildConsistentCharacterI2VPrompt({
      scenePrompt: 'Sư tử con Lu giữ thăng bằng ba quả táo trên đồi cỏ',
      characterAnchorPrompt: '3D stylized lion cub with spiky red mane and blue striped shirt',
      fixedSeed: 788968,
      referenceImageUrl: 'https://cdn.example.com/lu-bun-ref.png',
    });

    expect(res.consistencyLocked).toBe(true);
    expect(res.effectiveImageUrl).toBe('https://cdn.example.com/lu-bun-ref.png');
    expect(res.enrichedPrompt).toContain('seed:788968');
    expect(res.enrichedPrompt).toContain('3D stylized lion cub');
  });

  it('4. Three.js Expressive Rig infers cartoon moods, drives MorphTargets, and evaluates CatmullRom camera curves', () => {
    expect(resolveExpressionFromNarration('Cả hai phá lên cười giòn tan')).toBe('laugh');
    expect(resolveExpressionFromNarration('Bướm đậu lên mũi khiến chú hắt xì bất ngờ!')).toBe('surprised');
    expect(resolveExpressionFromNarration('Thỏ trắng vỗ tay cổ vũ vui vẻ')).toBe('happy');
    expect(resolveExpressionFromNarration('Chú cố gắng giữ thăng bằng quả táo')).toBe('focused');

    const geom = new THREE.BoxGeometry(1, 1, 1);
    const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
    mesh.morphTargetDictionary = { jawOpen: 0, mouthSmile: 1, browInnerUp: 2 };
    mesh.morphTargetInfluences = [0, 0, 0];
    applyMorphTargetExpression(mesh, 'laugh', 0.8);
    expect(mesh.morphTargetInfluences[0]).toBeGreaterThanOrEqual(0.55);
    expect(mesh.morphTargetInfluences[1]).toBe(0.9);
    geom.dispose();

    const startCam = evaluateSmoothCameraCurve(0, 'medium-wide-to-closeup');
    const endCam = evaluateSmoothCameraCurve(1, 'medium-wide-to-closeup');
    expect(endCam.z).toBeLessThan(startCam.z);
  });

  it('5. stitchVideoClipsToMp4 fails honestly on empty clips or non-WebCodecs Node environment', async () => {
    await expect(stitchVideoClipsToMp4([])).rejects.toThrow(/trống/i);
    await expect(
      stitchVideoClipsToMp4([{ url: 'https://example.com/clip1.mp4', durationSec: 3 }])
    ).rejects.toThrow(/WebCodecs/i);
  });

  it('6. Wiring audit: zero-key internal-3d-studio mode, Kho Skills wiring, AbortController sync, and clean index.html', () => {
    const createModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/CreateProjectModal.tsx'), 'utf8');
    expect(createModalSrc).toContain('internal-3d-studio');
    expect(createModalSrc).toContain('Khởi Tạo Phim 3D Nội Bộ');

    const skillsSrc = fs.readFileSync(path.join(ROOT, 'src/components/SkillsManagerView.tsx'), 'utf8');
    expect(skillsSrc).toContain('Áp dụng Skill');
    expect(skillsSrc).toContain('<video');
    expect(skillsSrc).not.toContain('5 NPM Runtime • {coreRepos.length - 5}');

    const cinemaSrc = fs.readFileSync(path.join(ROOT, 'src/components/AiCinemaPlayer.tsx'), 'utf8');
    expect(cinemaSrc).toContain("r.id === 'core-gl-transitions'");

    const profileSrc = fs.readFileSync(path.join(ROOT, 'src/services/userProfileService.ts'), 'utf8');
    expect(profileSrc).toContain('inFlightProfileSyncControllers');
    expect(profileSrc).toContain('controller.abort()');

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).not.toContain('rel="preload" href="/synapes-harmonic-forge.json"');
  });
});
