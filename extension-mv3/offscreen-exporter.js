// Offscreen Document WebCodecs VideoEncoder Pipeline for Zero-Blotch 4K / Long Video Export
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen' || msg?.type !== 'START_OFFSCREEN_WEBCODECS_EXPORT') return;

  (async () => {
    if (typeof VideoEncoder === 'undefined') {
      throw new Error('WebCodecs VideoEncoder API is not available in this Chromium runtime.');
    }

    const width = Math.max(320, Math.min(3840, Number(msg.width) || 1920));
    const height = Math.max(240, Math.min(2160, Number(msg.height) || 1080));
    const fps = Math.max(12, Math.min(60, Number(msg.fps) || 30));
    const durationSec = Math.max(1, Math.min(300, Number(msg.durationSec) || 5));
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const scenes = Array.isArray(msg.scenes) ? msg.scenes : [];
    const title = String(msg.title || 'SYNAPES Studio Export');

    const canvas = document.getElementById('offscreen-canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in offscreen document.');
    }

    let encodedChunkCount = 0;
    let keyFrameCount = 0;
    let totalEncodedBytes = 0;
    const encodedPackets = [];
    const MAX_BUFFER_BYTES = 32 * 1024 * 1024;
    let encodeError = null;

    const encoder = new VideoEncoder({
      output: (chunk) => {
        encodedChunkCount += 1;
        if (chunk.type === 'key') keyFrameCount += 1;
        totalEncodedBytes += chunk.byteLength;
        if (totalEncodedBytes <= MAX_BUFFER_BYTES) {
          const buf = new Uint8Array(chunk.byteLength);
          chunk.copyTo(buf);
          encodedPackets.push(buf);
        }
      },
      error: (err) => {
        encodeError = err;
      },
    });

    encoder.configure({
      codec: 'avc1.4d002a',
      width,
      height,
      bitrate: width >= 3840 ? 18_000_000 : 8_000_000,
      framerate: fps,
    });

    const maxFrames = Math.min(totalFrames, Number(msg.maxFrames) || fps * 30);
    for (let i = 0; i < maxFrames; i += 1) {
      if (encodeError) throw encodeError;
      const tSec = i / fps;
      const sceneIdx = scenes.length > 0 ? Math.min(scenes.length - 1, Math.floor((i / maxFrames) * scenes.length)) : 0;
      const activeScene = scenes[sceneIdx];

      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#09090b');
      bgGrad.addColorStop(1, '#18181b');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = '#f4f4f5';
      ctx.font = `bold ${Math.round(height * 0.036)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(activeScene?.headline || title, width / 2, height * 0.48);

      if (activeScene?.voiceover) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `${Math.round(height * 0.022)}px system-ui, sans-serif`;
        ctx.fillText(String(activeScene.voiceover).slice(0, 96), width / 2, height * 0.56);
      }

      ctx.fillStyle = '#38bdf8';
      ctx.font = `${Math.round(height * 0.016)}px monospace`;
      ctx.fillText(`${tSec.toFixed(2)}s • ${width}x${height} @ ${fps}fps`, width / 2, height * 0.9);

      const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1_000_000) / fps) });
      encoder.encode(vf, { keyFrame: i % fps === 0 });
      vf.close();
      if (encoder.encodeQueueSize > 8) {
        await encoder.flush();
      }
    }

    await encoder.flush();
    encoder.close();
    if (encodeError) throw encodeError;

    sendResponse({
      ok: true,
      encodedChunkCount,
      keyFrameCount,
      totalEncodedBytes,
      bufferedPackets: encodedPackets.length,
      durationSec: maxFrames / fps,
      resolution: `${width}x${height}`,
      fps,
    });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || 'Offscreen encode error' });
  });

  return true;
});
