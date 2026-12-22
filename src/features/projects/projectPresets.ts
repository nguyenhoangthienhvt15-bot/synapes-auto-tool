import { PlatformFormatPreset, StoryboardScene } from '../../types';

export const MAX_VIDEO_DURATION_SEC = 120;

export const PLATFORM_FORMAT_PRESETS: PlatformFormatPreset[] = [
  {
    id: 'youtube-long-16-9',
    platform: 'youtube',
    platformLabel: '16:9 Ngang',
    title: 'Khung Ngang Full HD • 16:9',
    aspectRatio: '16:9',
    displayRatio: '16:9',
    resolution: '1920x1080 (16:9)',
    recommendedMinutes: 2,
    description: 'Khung hình ngang chuẩn Full HD 1920x1080 (16:9) cho video chuyên sâu & trình chiếu',
    promptStyleHint: '16:9 ngang 1920x1080, kể chuyện có chiều sâu và giữ chân người xem',
  },
  {
    id: 'tiktok-viral-9-16',
    platform: 'tiktok',
    platformLabel: '9:16 Dọc',
    title: 'Khung Dọc Full HD • 9:16',
    aspectRatio: '9:16',
    displayRatio: '9:16',
    resolution: '1080x1920 (9:16)',
    recommendedMinutes: 1,
    description: 'Khung hình dọc chuẩn Full HD 1080x1920 (9:16) tối ưu video ngắn nhịp cắt nhanh',
    promptStyleHint: '9:16 dọc 1080x1920 nhịp cắt nhanh, hook 3 giây đầu gây tò mò',
  },
  {
    id: 'instagram-feed-4-5',
    platform: 'instagram',
    platformLabel: '4:5 Chân Dung',
    title: 'Khung Chân Dung HD • 4:5',
    aspectRatio: '4:5',
    displayRatio: '4:5',
    resolution: '1080x1350 (4:5)',
    recommendedMinutes: 1,
    description: 'Khung hình chân dung 1080x1350 (4:5) tối ưu hiển thị toàn màn hình di động',
    promptStyleHint: '4:5 1080x1350 nổi bật giữa bảng tin di động',
  },
];

export const STUDIO_VOICE_OPTIONS = [
  { id: '', label: 'Tự động theo thể loại Video' },
  { id: 'vi-sg-male-1', label: 'Anh Nam Minh (Sài Gòn — Năng động)' },
  { id: 'vi-sg-female-1', label: 'Chị Diệu Thảo (Sài Gòn — Truyền cảm)' },
  { id: 'vi-dn-male-1', label: 'Anh Văn Quang (Thời sự 24h — Dõng dạc)' },
  { id: 'vi-hn-male-1', label: 'Anh Hoàng (Hà Nội — Trầm Phóng sự)' },
  { id: 'vi-hn-female-1', label: 'Chị Hoài My (Hà Nội — Chuẩn Mực)' },
  { id: 'vi-apple-keynote-male', label: 'Anh Tuấn Kiệt (Keynote Điện Ảnh)' },
];

export const CAMERA_MOTION_OPTIONS: { id: StoryboardScene['cameraMotion']; label: string }[] = [
  { id: 'dolly-in', label: 'Dolly-In (Đẩy cận)' },
  { id: 'pan-right', label: 'Pan-Right (Lia phải)' },
  { id: 'orbit', label: 'Orbit (Quay vòng 3D)' },
  { id: 'crane-up', label: 'Crane-Up (Nâng góc cao)' },
  { id: 'pan-left', label: 'Pan-Left (Lia trái)' },
  { id: 'dolly-out', label: 'Dolly-Out (Lùi toàn cảnh)' },
];

export async function compressImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh đã chọn.'));
    reader.readAsDataURL(file);
  });

  return await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const w = img.naturalWidth || img.width || 1;
      const h = img.naturalHeight || img.height || 1;
      const scale = Math.min(1, maxDim / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export function recalculatePreviewTimeline(scenes: StoryboardScene[]): StoryboardScene[] {
  let acc = 0;
  const fmt = (sec: number) =>
    `${Math.floor(sec / 60)
      .toString()
      .padStart(2, '0')}:${(sec % 60).toString().padStart(2, '0')}`;
  return scenes.map((s, idx) => {
    const dur = Math.max(2, Math.min(120, Math.round((s.endSec || 0) - (s.startSec || 0)) || 6));
    const startSec = acc;
    const endSec = startSec + dur;
    acc = endSec;
    return {
      ...s,
      sceneNumber: idx + 1,
      startSec,
      endSec,
      timeRange: `${fmt(startSec)} - ${fmt(endSec)}`,
    };
  });
}
