import { Project } from '../../types';

export interface AiCinemaPlayerProps {
  project: Project;
  aspectRatio: '16:9' | '9:16' | '4:5';
  showSocialMockup: 'none' | 'tiktok' | 'youtube';
  activeSceneId?: number | null;
  onSelectScene?: (sceneId: number) => void;
  onUpdateProject?: (updated: Project) => void;
  onOpenVoiceStudio?: () => void;
  onOpenShortcutsModal?: () => void;
  onOpenLiveDubbingModal?: () => void;
  onOpenStitcherStudio?: () => void;
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}
