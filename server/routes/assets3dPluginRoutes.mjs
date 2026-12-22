import fs from 'node:fs';
import path from 'path';
import crypto from 'node:crypto';
import {
  MODEL_3D_STYLE_CATALOG_SERVER,
  validateMultiViewRequestServer,
  runByokVisionConsistencyCheckServer,
  dispatchByok3DReconstructionServer,
  pollAsset3DJobStatusServer,
} from '../multiview3dOrchestrator.mjs';
import {
  VIDEO_AI_PROVIDER_CATALOG,
  submitVideoAiJobServer,
  pollVideoAiJobServer,
  persistRenderedVideoServer,
  resolveNormalizedVideoProvider,
  sanitizePublicRenderJobRecord,
  extractCommonVideoUrl,
  buildKlingJwtToken,
} from '../videoAiOrchestrator.mjs';
import {
  FREE_IMAGE_KEYFRAME_CATALOG,
  generateFreeKeyframeImageServer,
} from '../imageKeyframeService.mjs';
import { checkComfyUiWorkerHealthServer } from '../comfyuiGraphBuilder.mjs';

export async function handleAssets3dPluginRoutes(ctx) {
  const {
    req,
    res,
    rawUrl,
    cleanUrl,
    requireUserAuth,
    readJsonBody,
    writeJsonAtomic,
    withFileLock,
    sanitizePayloadValue,
    isSafeExternalUrl,
    resolveAndValidateSafeUrl,
    safeOutboundFetch,
    DATA_DIR,
  } = ctx;

  const dataDir = DATA_DIR || path.resolve(process.cwd(), 'data');
  const renderJobsFile = path.join(dataDir, 'render_jobs.json');
  const assets3dFile = path.join(dataDir, 'assets_3d_manifests.json');

  const persistRenderJobsToDisk = async (jobsMap) => {
    try {
      const sanitizedList = Array.from(jobsMap.values())
        .slice(-300)
        .map((rec) => {
          if (!rec || typeof rec !== 'object') return null;
          const { _internalAuth: _ia, apiKey: _ak, workerToken: _wt, ...safeRec } = rec;
          return safeRec;
        })
        .filter(Boolean);
      const writeFn = () => {
        if (typeof writeJsonAtomic === 'function') {
          writeJsonAtomic(renderJobsFile, sanitizedList);
        } else {
          fs.mkdirSync(dataDir, { recursive: true });
          fs.writeFileSync(renderJobsFile, JSON.stringify(sanitizedList, null, 2), 'utf8');
        }
      };
      if (typeof withFileLock === 'function') {
        await withFileLock(renderJobsFile, writeFn);
      } else {
        writeFn();
      }
    } catch {
      // ignore non-fatal render job persistence errors
    }
  };

  if (!globalThis.__SYNAPES_RENDER_JOBS) {
    const initialRenderJobs = new Map();
    try {
      if (fs.existsSync(renderJobsFile)) {
        const parsed = JSON.parse(fs.readFileSync(renderJobsFile, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const rec of parsed.slice(-300)) {
            if (rec && typeof rec === 'object' && rec.jobId) {
              initialRenderJobs.set(String(rec.jobId), rec);
            }
          }
        }
      }
    } catch {
      // ignore corrupt render_jobs.json on boot
    }
    globalThis.__SYNAPES_RENDER_JOBS = initialRenderJobs;
  }
  const RENDER_JOBS_MAP = globalThis.__SYNAPES_RENDER_JOBS;

  if (cleanUrl === '/api/image-keyframe/providers' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, providers: FREE_IMAGE_KEYFRAME_CATALOG }));
    return true;
  }

  if (cleanUrl === '/api/image-keyframe/generate' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req, 8 * 1024 * 1024)) || {}) || {};
      const outcome = await generateFreeKeyframeImageServer({
        provider: body.provider,
        prompt: body.prompt,
        aspectRatio: body.aspectRatio,
        seed: body.seed,
        characterAnchors: body.characterAnchors,
        referenceImageUrls: body.referenceImageUrls,
        cameraAngle: body.cameraAngle,
        lightingStyle: body.lightingStyle,
        isCharacterSheet: Boolean(body.isCharacterSheet),
        apiKey: body.apiKey,
        workerUrl: body.workerUrl,
        resolveAndValidateSafeUrl,
        safeOutboundFetch,
      });
      if (!outcome.ok) {
        res.writeHead(outcome.httpStatus || 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: outcome.code || 'KEYFRAME_GENERATE_ERROR',
            error: outcome.error || 'Không thể tạo ảnh keyframe.',
          })
        );
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, ...outcome }));
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      const status = msg.includes('Payload Too Large') ? 413 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: msg }));
      return true;
    }
  }

  if (cleanUrl === '/api/video-ai/providers' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, providers: VIDEO_AI_PROVIDER_CATALOG }));
    return true;
  }

  if (cleanUrl === '/api/video-ai/comfyui-health' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req, 1024 * 64)) || {}) || {};
      const report = await checkComfyUiWorkerHealthServer({
        workerUrl: body.workerUrl,
        workerToken: body.workerToken,
        resolveAndValidateSafeUrl,
        safeOutboundFetch,
      });
      res.writeHead(report.httpStatus || (report.ok ? 200 : 400), {
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(JSON.stringify({ success: Boolean(report.ok), ...report }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl.startsWith('/api/video-ai/free-kit/') && req.method === 'GET') {
    const kitTargetMap = {
      '/api/video-ai/free-kit/workflow': {
        file: path.resolve(process.cwd(), 'workflows', 'comfyui_pixar_3d_flf2v_mmaudio_free.json'),
        downloadName: 'comfyui_pixar_3d_flf2v_mmaudio_free.json',
        contentType: 'application/json; charset=utf-8',
      },
      '/api/video-ai/free-kit/kaggle-notebook': {
        file: path.resolve(process.cwd(), 'kaggle_workers', 'SYNAPES_Free_Pixar3D_FLF2V_MMAudio_2xT4.ipynb'),
        downloadName: 'SYNAPES_Free_Pixar3D_FLF2V_MMAudio_2xT4.ipynb',
        contentType: 'application/json; charset=utf-8',
      },
      '/api/video-ai/free-kit/worker-script': {
        file: path.resolve(process.cwd(), 'scripts', 'kaggle_comfyui_worker.py'),
        downloadName: 'kaggle_comfyui_worker.py',
        contentType: 'text/x-python; charset=utf-8',
      },
    };
    const kitEntry = kitTargetMap[cleanUrl];
    if (!kitEntry || !fs.existsSync(kitEntry.file)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không tìm thấy tệp Free Cinema Kit.' }));
      return true;
    }
    const content = fs.readFileSync(kitEntry.file, 'utf8');
    res.writeHead(200, {
      'Content-Type': kitEntry.contentType,
      'Content-Disposition': `attachment; filename="${kitEntry.downloadName}"`,
    });
    res.end(content);
    return true;
  }

  if (cleanUrl === '/api/render-jobs/submit' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req, 12 * 1024 * 1024)) || {}) || {};
      const outcome = await submitVideoAiJobServer({
        provider: body.provider,
        modelId: body.modelId,
        prompt: body.prompt,
        negativePrompt: body.negativePrompt,
        imageUrl: body.imageUrl,
        referenceImageUrls: Array.isArray(body.referenceImageUrls) ? body.referenceImageUrls : undefined,
        endFrameImageUrl: body.endFrameImageUrl,
        generateAudio: Boolean(body.generateAudio),
        seed: body.seed,
        takeIndex: body.takeIndex,
        aspectRatio: body.aspectRatio,
        durationSec: body.durationSec,
        continuityLinkId: body.continuityLinkId,
        seriesId: body.seriesId,
        episodeIndex: body.episodeIndex,
        sealedDurationSec: body.sealedDurationSec,
        multiAi3dDetailTier: body.multiAi3dDetailTier,
        apiKey: body.apiKey,
        workerUrl: body.workerUrl,
        workerToken: body.workerToken,
        endpointUrl: body.endpointUrl,
        pollUrl: body.pollUrl,
        pollMethod: body.pollMethod,
        authHeaderName: body.authHeaderName,
        inputMapping: body.inputMapping,
        outputMapping: body.outputMapping,
        workflow: body.workflow,
        requireKey: Boolean(body.requireKey),
        ownerUserCode: auth.userCode,
        resolveAndValidateSafeUrl,
        safeOutboundFetch,
      });

      if (!outcome.ok) {
        res.writeHead(outcome.httpStatus || 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: outcome.code || 'RENDER_SUBMIT_ERROR',
            error: outcome.error || 'Không thể khởi tạo tác vụ render video.',
          })
        );
        return true;
      }

      if (outcome.jobRecord.status === 'completed' && !outcome.jobRecord.savedFilePath) {
        await persistRenderedVideoServer({
          record: outcome.jobRecord,
          dataDir,
          resolveAndValidateSafeUrl,
          safeOutboundFetch,
        });
      }

      while (RENDER_JOBS_MAP.size >= 300) {
        const oldest = RENDER_JOBS_MAP.keys().next().value;
        if (oldest !== undefined) RENDER_JOBS_MAP.delete(oldest);
        else break;
      }

      RENDER_JOBS_MAP.set(outcome.jobRecord.jobId, outcome.jobRecord);
      await persistRenderJobsToDisk(RENDER_JOBS_MAP);
      res.writeHead(outcome.httpStatus || 202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, ...sanitizePublicRenderJobRecord(outcome.jobRecord) }));
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      const status = msg.includes('Payload Too Large') ? 413 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: msg }));
      return true;
    }
  }

  if (cleanUrl === '/api/render-jobs/status' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    const parsed = new URL(rawUrl, 'http://localhost');
    const jobId = (parsed.searchParams.get('jobId') || '').trim();
    const record = RENDER_JOBS_MAP.get(jobId);
    if (!record) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không tìm thấy Job ID.' }));
      return true;
    }
    if (record.ownerUserCode && String(record.ownerUserCode).toUpperCase() !== auth.userCode) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền xem tiến độ render của tài khoản khác.' }));
      return true;
    }

    await pollVideoAiJobServer({
      record,
      resolveAndValidateSafeUrl,
      safeOutboundFetch,
    });

    if (record.status === 'completed' && !record.savedFilePath) {
      await persistRenderedVideoServer({
        record,
        dataDir,
        resolveAndValidateSafeUrl,
        safeOutboundFetch,
      });
    }
    await persistRenderJobsToDisk(RENDER_JOBS_MAP);

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, ...sanitizePublicRenderJobRecord(record) }));
    return true;
  }

  if (cleanUrl === '/api/render-jobs/saved' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const jobId = (parsed.searchParams.get('jobId') || '').trim();
      const record = RENDER_JOBS_MAP.get(jobId);
      if (!record || !record.savedFilePath) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Chưa có tệp video lưu trữ vĩnh viễn cho Job ID này.' }));
        return true;
      }
      if (record.ownerUserCode && String(record.ownerUserCode).toUpperCase() !== auth.userCode) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền truy cập video của tài khoản khác.' }));
        return true;
      }

      const videosRoot = path.join(dataDir, 'rendered_videos');
      const resolvedPath = path.resolve(String(record.savedFilePath));
      const rel = path.relative(videosRoot, resolvedPath);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(resolvedPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Tệp video lưu trữ không còn tồn tại trên đĩa.' }));
        return true;
      }

      const stat = fs.statSync(resolvedPath);
      const totalSize = stat.size;
      const contentType = record.savedContentType || 'video/mp4';
      const rangeHeader = String(req.headers.range || '').trim();

      if (rangeHeader) {
        const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
        if (!rangeMatch) {
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
          res.end();
          return true;
        }
        let start = rangeMatch[1] ? Number.parseInt(rangeMatch[1], 10) : 0;
        let end = rangeMatch[2] ? Number.parseInt(rangeMatch[2], 10) : totalSize - 1;
        if (!rangeMatch[1] && rangeMatch[2]) {
          start = Math.max(0, totalSize - end);
          end = totalSize - 1;
        }
        if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalSize || end < start) {
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
          res.end();
          return true;
        }
        end = Math.min(end, totalSize - 1);
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Cache-Control': 'private, max-age=600',
        });
        fs.createReadStream(resolvedPath, { start, end }).pipe(res);
        return true;
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': String(totalSize),
        'Accept-Ranges': 'bytes',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'private, max-age=600',
      });
      fs.createReadStream(resolvedPath).pipe(res);
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: `Lỗi đọc video đã lưu: ${String(err?.message || err)}` }));
      return true;
    }
  }

  if (cleanUrl === '/api/render-jobs/upload-local' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const maxUploadBytes = 48 * 1024 * 1024;
      const contentLen = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(contentLen) && contentLen > maxUploadBytes) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'UPLOAD_TOO_LARGE', error: 'Tệp video vượt quá giới hạn 48MB.' }));
        return true;
      }

      const rawCt = String(req.headers['content-type'] || 'video/mp4').split(';')[0].trim().toLowerCase();
      if (!/^video\/(mp4|webm|quicktime|x-matroska|ogg)$/i.test(rawCt)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'INVALID_MIME_TYPE', error: 'Chỉ chấp nhận tệp video nhị phân (MP4, WebM, MOV).' }));
        return true;
      }

      const rawBuffer = await new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        let settled = false;
        req.on('data', (chunk) => {
          if (settled) return;
          total += chunk.length;
          if (total > maxUploadBytes) {
            settled = true;
            reject(new Error('PAYLOAD_TOO_LARGE'));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => {
          if (!settled) {
            settled = true;
            resolve(Buffer.concat(chunks));
          }
        });
        req.on('error', (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      });

      if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length < 256) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'EMPTY_VIDEO_UPLOAD', error: 'Dữ liệu video tải lên rỗng hoặc không hợp lệ.' }));
        return true;
      }

      const isWebm = rawCt.includes('webm');
      const ext = isWebm ? '.webm' : '.mp4';
      const userDirName =
        String(auth.userCode || 'PUBLIC')
          .trim()
          .toUpperCase()
          .replace(/[^A-Za-z0-9_-]/g, '_') || 'PUBLIC';
      const userVideosDir = path.join(dataDir, 'rendered_videos', userDirName);
      fs.mkdirSync(userVideosDir, { recursive: true });
      const uploadJobId = `upload_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const savedFilePath = path.join(userVideosDir, `${uploadJobId}${ext}`);
      fs.writeFileSync(savedFilePath, rawBuffer);

      const now = new Date().toISOString();
      const videoUrl = `/api/render-jobs/saved?jobId=${encodeURIComponent(uploadJobId)}`;
      const uploadRecord = {
        jobId: uploadJobId,
        ownerUserCode: auth.userCode,
        status: 'completed',
        provider: 'local-binary-upload',
        modelId: 'browser-export',
        savedFilePath,
        savedContentType: isWebm ? 'video/webm' : 'video/mp4',
        savedBytes: rawBuffer.length,
        videoUrl,
        createdAt: now,
        updatedAt: now,
      };
      while (RENDER_JOBS_MAP.size >= 300) {
        const oldest = RENDER_JOBS_MAP.keys().next().value;
        if (oldest !== undefined) RENDER_JOBS_MAP.delete(oldest);
        else break;
      }
      RENDER_JOBS_MAP.set(uploadJobId, uploadRecord);
      await persistRenderJobsToDisk(RENDER_JOBS_MAP);

      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: true,
          jobId: uploadJobId,
          videoUrl,
          savedBytes: rawBuffer.length,
          contentType: uploadRecord.savedContentType,
        })
      );
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      const status = msg.includes('PAYLOAD_TOO_LARGE') ? 413 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: status === 413 ? 'Tệp video vượt quá 48MB.' : msg }));
      return true;
    }
  }

  if (cleanUrl === '/api/render-jobs/media' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const jobId = (parsed.searchParams.get('jobId') || '').trim();
      const record = RENDER_JOBS_MAP.get(jobId);
      if (!record || !record._internalVideoUri) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Không tìm thấy tệp video hợp lệ cho Job ID này.' }));
        return true;
      }
      if (record.ownerUserCode && String(record.ownerUserCode).toUpperCase() !== auth.userCode) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền tải video của tài khoản khác.' }));
        return true;
      }

      const safety = await resolveAndValidateSafeUrl(record._internalVideoUri);
      if (!safety.ok) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'SSRF_BLOCKED_MEDIA_URL', error: `URL video bị chặn (${safety.reason}).` }));
        return true;
      }

      const headers = { Accept: 'video/*,*/*' };
      if (record._internalAuth?.provider === 'google-veo' && record._internalAuth?.apiKey) {
        headers['x-goog-api-key'] = record._internalAuth.apiKey;
      } else if (record._internalAuth?.apiKey) {
        headers.Authorization = `Bearer ${record._internalAuth.apiKey}`;
      }

      const upstream = await safeOutboundFetch(record._internalVideoUri, {
        method: 'GET',
        headers,
        timeoutMs: 30000,
        maxBytes: 80 * 1024 * 1024,
      });
      if (!upstream.ok) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: `Upstream video trả về HTTP ${upstream.status}` }));
        return true;
      }

      const ab = await upstream.arrayBuffer();
      const buf = Buffer.from(ab);
      const upstreamCt = String(upstream.headers?.get?.('content-type') || 'video/mp4').split(';')[0].trim() || 'video/mp4';
      res.writeHead(200, {
        'Content-Type': upstreamCt.startsWith('video/') ? upstreamCt : 'video/mp4',
        'Content-Length': String(buf.length),
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'private, max-age=600',
      });
      res.end(buf);
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      res.writeHead(msg.includes('SSRF_BLOCKED') ? 403 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: `Lỗi tải video AI: ${msg}` }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // NGÀY 1: MULTI-VIEW 3D ASSET RECONSTRUCTION API (/api/assets-3d/*) — BYOK
  // --------------------------------------------------------------------------
  if (!globalThis.__SYNAPES_ASSETS_3D_JOBS) {
    const initialAssets = new Map();
    try {
      if (fs.existsSync(assets3dFile)) {
        const parsed = JSON.parse(fs.readFileSync(assets3dFile, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const item of parsed.slice(0, 200).reverse()) {
            if (item && typeof item === 'object' && item.jobId) {
              initialAssets.set(String(item.jobId), item);
            }
          }
        }
      }
    } catch {
      // ignore corrupt assets_3d_manifests.json on boot
    }
    globalThis.__SYNAPES_ASSETS_3D_JOBS = initialAssets;
  }
  const ASSETS_3D_JOBS = globalThis.__SYNAPES_ASSETS_3D_JOBS;

  if (cleanUrl === '/api/assets-3d/styles' && req.method === 'GET') {
    const parsed = new URL(rawUrl, 'http://localhost');
    const requestedTier = String(parsed.searchParams.get('planTier') || 'enterprise').toLowerCase();
    const styles = MODEL_3D_STYLE_CATALOG_SERVER.map((s) => ({
      ...s,
      unlocked: true,
      badge: 'LABS',
    }));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, mode: 'LABS', planTier: requestedTier, styles }));
    return true;
  }

  if (cleanUrl === '/api/assets-3d/status' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;

    const parsed = new URL(rawUrl, 'http://localhost');
    const jobId = (parsed.searchParams.get('jobId') || '').trim();
    const manifest = ASSETS_3D_JOBS.get(jobId);
    if (!manifest) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Không tìm thấy Manifest 3D cho Job ID này.' }));
      return true;
    }
    if (manifest.ownerUserCode && String(manifest.ownerUserCode).toUpperCase() !== auth.userCode) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền xem Manifest 3D của tài khoản khác.' }));
      return true;
    }

    const updatedManifest = await pollAsset3DJobStatusServer({
      manifest,
      assetsMap: ASSETS_3D_JOBS,
      dataDir,
      resolveAndValidateSafeUrl,
      isSafeExternalUrl,
      apiKeyOverride: String(req.headers['x-byok-3d-key'] || '').trim(),
    });

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, manifest: updatedManifest }));
    return true;
  }

  if (cleanUrl === '/api/assets-3d/worker-health' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;

    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const workerUrl = String(body.workerUrl || '').trim().replace(/\/+$/, '');
      const apiKey = String(body.apiKey || '').trim();
      if (!/^https:\/\//i.test(workerUrl)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'SSRF_BLOCKED_WORKER_URL', error: 'Worker URL bắt buộc dùng HTTPS công khai.' }));
        return true;
      }

      const safety = await resolveAndValidateSafeUrl(workerUrl);
      if (!safety.ok) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'SSRF_BLOCKED_WORKER_URL',
            error: `Worker URL bị từ chối bởi bộ lọc SSRF/DNS (${safety.reason}).`,
          })
        );
        return true;
      }

      const t0 = Date.now();
      try {
        const headers = { Accept: 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const hRes = await safeOutboundFetch(`${workerUrl}/health`, {
          method: 'GET',
          headers,
          timeoutMs: 8000,
        });
        const latencyMs = Date.now() - t0;
        if (!hRes.ok) {
          const errTxt = await hRes.text().catch(() => '');
          res.writeHead(hRes.status >= 400 ? hRes.status : 502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              healthy: false,
              latencyMs,
              code: 'WORKER_HEALTH_ERROR',
              error: `Worker trả về HTTP ${hRes.status}: ${errTxt.slice(0, 160)}`,
            })
          );
          return true;
        }
        const workerInfo = await hRes.json().catch(() => ({}));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, healthy: true, latencyMs, worker: workerInfo }));
        return true;
      } catch (netErr) {
        const errMsg = String(netErr?.message || netErr);
        const isSsrf = errMsg.includes('SSRF_BLOCKED');
        res.writeHead(isSsrf ? 403 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            healthy: false,
            code: isSsrf ? 'SSRF_BLOCKED_WORKER_URL' : 'WORKER_UNREACHABLE',
            error: isSsrf ? errMsg : `Không kết nối được tới ${workerUrl}/health (${errMsg})`,
          })
        );
        return true;
      }
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/assets-3d/glb-proxy' && req.method === 'GET') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;

    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const jobId = (parsed.searchParams.get('jobId') || '').trim();
      const manifest = ASSETS_3D_JOBS.get(jobId);
      if (!manifest || !manifest.glbUrl) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Chưa có URL tệp .GLB hợp lệ cho Job ID này.' }));
        return true;
      }
      if (manifest.ownerUserCode && String(manifest.ownerUserCode).toUpperCase() !== auth.userCode) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'FORBIDDEN_CROSS_USER', error: 'Không có quyền tải mô hình 3D của tài khoản khác.' }));
        return true;
      }

      const safety = await resolveAndValidateSafeUrl(manifest.glbUrl);
      if (!safety.ok) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'SSRF_BLOCKED_GLB_URL', error: `URL .GLB bị chặn (${safety.reason}).` }));
        return true;
      }

      try {
        const upstream = await safeOutboundFetch(manifest.glbUrl, {
          timeoutMs: 25000,
          maxBytes: 64 * 1024 * 1024,
        });
        if (!upstream.ok) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: `Upstream GLB trả về HTTP ${upstream.status}` }));
          return true;
        }
        const ab = await upstream.arrayBuffer();
        if (ab.byteLength > 64 * 1024 * 1024) {
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, error: 'Tệp .GLB vượt quá giới hạn 64MB.' }));
          return true;
        }
        const buf = Buffer.from(ab);
        const magic = buf.length >= 12 ? buf.subarray(0, 4).toString('ascii') : '';
        if (magic !== 'glTF') {
          res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, code: 'INVALID_GLB_BINARY', error: 'Dữ liệu trả về không phải tệp nhị phân glTF 2.0 (.glb) hợp lệ.' }));
          return true;
        }
        res.writeHead(200, {
          'Content-Type': 'model/gltf-binary',
          'Content-Length': String(buf.length),
          'Cache-Control': 'private, max-age=600',
        });
        res.end(buf);
        return true;
      } catch (fetchErr) {
        const msg = String(fetchErr?.message || fetchErr);
        res.writeHead(msg.includes('SSRF_BLOCKED') ? 403 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: `Lỗi tải .GLB: ${String(fetchErr?.message || fetchErr)}` }));
        return true;
      }
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  if (cleanUrl === '/api/assets-3d/reconstruct' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;

    try {
      const body = sanitizePayloadValue((await readJsonBody(req, 24 * 1024 * 1024)) || {}) || {};
      const validation = validateMultiViewRequestServer(body);
      if (!validation.ok) {
        res.writeHead(validation.httpStatus, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: validation.code,
            error: validation.error,
          })
        );
        return true;
      }

      const visionCheck = await runByokVisionConsistencyCheckServer(
        body.byokLlm,
        validation.parsedImages,
        String(body.characterName || 'Nhân vật 3D'),
        validation.styleMeta,
        resolveAndValidateSafeUrl
      );

      while (ASSETS_3D_JOBS.size >= 200) {
        const oldest = ASSETS_3D_JOBS.keys().next().value;
        if (oldest !== undefined) ASSETS_3D_JOBS.delete(oldest);
        else break;
      }

      const dispatchOutcome = await dispatchByok3DReconstructionServer({
        body,
        validation,
        visionCheck,
        isSafeExternalUrl,
        resolveAndValidateSafeUrl,
        assetsMap: ASSETS_3D_JOBS,
        dataDir,
        ownerUserCode: auth.userCode,
      });

      res.writeHead(dispatchOutcome.httpStatus, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(dispatchOutcome.payload));
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      const status = msg.includes('Payload Too Large') ? 413 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, code: 'RECONSTRUCT_ERROR', error: msg }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // SERVER-SIDE PLUGIN PROXY (/api/plugin/dispatch) — ASYNC QUEUE >= 60S — PROTECTED
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/plugin/dispatch' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const provider = String(body.provider || 'kling').trim().toLowerCase();
      const endpoint = String(body.endpoint || '').trim();
      const apiKey = String(body.apiKey || '').trim();

      const isPlaceholderUrl =
        !endpoint ||
        endpoint.includes('your-custom-api.com') ||
        endpoint.includes('your-comfyui-worker.trycloudflare.com');
      if (isPlaceholderUrl) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            code: 'PLACEHOLDER_ENDPOINT_URL',
            error: 'Vui lòng nhập URL endpoint HTTPS thực tế (không dùng URL mẫu).',
          })
        );
        return true;
      }

      const endpointSafety = await resolveAndValidateSafeUrl(endpoint);
      if (!endpointSafety.ok || !/^https:\/\//i.test(endpoint)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: `Chính sách SSRF: Endpoint plugin không hợp lệ hoặc bị chặn (${endpointSafety.reason || 'non_https'}).` }));
        return true;
      }

      const allowKeylessWebhook = Boolean(body.allowKeylessWebhook);
      if ((!apiKey || apiKey.length < 10) && !allowKeylessWebhook) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            dispatched: false,
            mode: 'missing_api_token',
            provider,
            message: 'Thiếu API Key thương mại hợp lệ để khởi tạo tiến trình render video trên Plugin.',
          })
        );
        return true;
      }

      const normalizedProvider = resolveNormalizedVideoProvider(provider, endpoint);
      const explicitPrompt = String(
        body.prompt || body.payload?.prompt || body.payload?.sourcePrompt || ''
      ).trim();

      if (explicitPrompt || body.inputMapping) {
        const outcome = await submitVideoAiJobServer({
          provider: normalizedProvider,
          modelId: String(body.modelId || body.payload?.model || '').trim(),
          prompt: explicitPrompt || 'Generate video scene',
          imageUrl: String(body.imageUrl || body.payload?.imageUrl || '').trim(),
          aspectRatio: String(body.aspectRatio || body.payload?.aspectRatio || '16:9'),
          durationSec: Number(body.durationSec || 5),
          apiKey,
          endpointUrl: endpoint,
          inputMapping: String(body.inputMapping || ''),
          outputMapping: String(body.outputMapping || ''),
          requireKey: !allowKeylessWebhook && normalizedProvider !== 'custom-plugin-url',
          ownerUserCode: auth.userCode,
          resolveAndValidateSafeUrl,
          safeOutboundFetch,
        });

        if (!outcome.ok) {
          const isSsrf = outcome.code === 'SSRF_BLOCKED_WORKER_URL';
          res.writeHead(outcome.httpStatus || 502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: false,
              dispatched: false,
              mode: isSsrf ? 'ssrf_blocked' : 'upstream_error',
              provider: normalizedProvider,
              message: outcome.error,
            })
          );
          return true;
        }

        if (outcome.jobRecord.status === 'completed' && !outcome.jobRecord.savedFilePath) {
          await persistRenderedVideoServer({
            record: outcome.jobRecord,
            dataDir,
            resolveAndValidateSafeUrl,
            safeOutboundFetch,
          });
        }

        while (RENDER_JOBS_MAP.size >= 300) {
          const oldest = RENDER_JOBS_MAP.keys().next().value;
          if (oldest !== undefined) RENDER_JOBS_MAP.delete(oldest);
          else break;
        }
        RENDER_JOBS_MAP.set(outcome.jobRecord.jobId, outcome.jobRecord);
        await persistRenderJobsToDisk(RENDER_JOBS_MAP);
        const pub = sanitizePublicRenderJobRecord(outcome.jobRecord);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: true,
            dispatched: true,
            mode: 'live_api_verified',
            statusCode: 200,
            ...pub,
          })
        );
        return true;
      }

      try {
        const genericHeaders = { 'Content-Type': 'application/json' };
        if (apiKey) genericHeaders.Authorization = `Bearer ${apiKey}`;
        const upstreamRes = await safeOutboundFetch(endpoint, {
          method: 'POST',
          headers: genericHeaders,
          body: JSON.stringify(body.payload || {}),
          timeoutMs: 60000,
        });
        if (upstreamRes.ok) {
          const upstreamData = await upstreamRes.json().catch(() => ({}));
          const upstreamJobId = String(
            upstreamData?.jobId || upstreamData?.task_id || upstreamData?.id || upstreamData?.request_id || ''
          ).trim();
          const outputMappingStr = String(body.outputMapping || '').trim();
          const immediateVideoUrl = extractCommonVideoUrl(upstreamData, outputMappingStr);
          const rawPollCandidate = String(
            upstreamData?.status_url ||
              upstreamData?.poll_url ||
              upstreamData?.urls?.get ||
              upstreamData?.data?.status_url ||
              upstreamData?.data?.poll_url ||
              upstreamData?.data?.urls?.get ||
              ''
          ).trim();
          let resolvedPollUrl = '';
          if (rawPollCandidate) {
            if (/^https:\/\//i.test(rawPollCandidate)) {
              resolvedPollUrl = rawPollCandidate;
            } else if (rawPollCandidate.startsWith('/')) {
              try {
                resolvedPollUrl = new URL(rawPollCandidate, endpoint).href;
              } catch {
                resolvedPollUrl = '';
              }
            }
          } else if (upstreamJobId) {
            resolvedPollUrl = `${endpoint.replace(/\/+$/, '')}/${encodeURIComponent(upstreamJobId)}`;
          }

          const jobId = `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
          const genericRecord = {
            jobId,
            upstreamJobId: upstreamJobId || undefined,
            ownerUserCode: auth.userCode,
            status: immediateVideoUrl
              ? 'completed'
              : resolvedPollUrl
                ? 'processing'
                : upstreamData?.status || 'queued',
            provider: normalizedProvider,
            videoUrl: immediateVideoUrl || '',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            data: upstreamData,
            _internalAuth: {
              provider: 'custom-plugin-url',
              apiKey,
              pollUrl: resolvedPollUrl,
              pollMethod: 'GET',
              outputMapping: outputMappingStr,
            },
          };

          if (genericRecord.status === 'completed' && !genericRecord.savedFilePath) {
            await persistRenderedVideoServer({
              record: genericRecord,
              dataDir,
              resolveAndValidateSafeUrl,
              safeOutboundFetch,
            });
          }

          while (RENDER_JOBS_MAP.size >= 300) {
            const oldest = RENDER_JOBS_MAP.keys().next().value;
            if (oldest !== undefined) RENDER_JOBS_MAP.delete(oldest);
            else break;
          }
          RENDER_JOBS_MAP.set(jobId, genericRecord);
          await persistRenderJobsToDisk(RENDER_JOBS_MAP);
          const pubGeneric = sanitizePublicRenderJobRecord(genericRecord);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: true,
              dispatched: true,
              mode: 'live_api_verified',
              statusCode: upstreamRes.status,
              ...pubGeneric,
            })
          );
          return true;
        }
        res.writeHead(upstreamRes.status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            dispatched: false,
            mode: 'upstream_error',
            provider,
            upstreamStatus: upstreamRes.status,
            message: `Plugin API trả về lỗi HTTP ${upstreamRes.status}`,
          })
        );
        return true;
      } catch (netErr) {
        const netMsg = String(netErr?.message || netErr);
        const isSsrf = netMsg.includes('SSRF_BLOCKED');
        res.writeHead(isSsrf ? 403 : 502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            success: false,
            dispatched: false,
            mode: isSsrf ? 'ssrf_blocked' : 'network_error',
            provider,
            message: isSsrf ? netMsg : `Upstream timeout/network: ${netMsg}`,
          })
        );
        return true;
      }
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // SERVER-SIDE AI KEY MODEL DISCOVERY PROXY (/api/ai/discover-models)
  // Tránh CORS trình duyệt cho Gemini / OpenAI / Claude / DeepSeek / Grok
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/ai/discover-models' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const provider = String(body.provider || '').trim().toLowerCase();
      const apiKey = String(body.apiKey || '').trim();
      const rawEndpoint = String(body.endpoint || '').trim();

      if (!apiKey || apiKey.length < 6) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, models: [], message: 'Thiếu API Key hợp lệ để đọc danh sách models.' }));
        return true;
      }

      const defaultBases = {
        gemini: 'https://generativelanguage.googleapis.com/v1beta',
        openai: 'https://api.openai.com/v1',
        claude: 'https://api.anthropic.com/v1',
        deepseek: 'https://api.deepseek.com/v1',
        grok: 'https://api.x.ai/v1',
      };
      const baseEndpoint = (rawEndpoint || defaultBases[provider] || '').replace(/\/+$/, '');
      if (!baseEndpoint || !/^https:\/\//i.test(baseEndpoint)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, models: [], message: 'Provider hoặc Endpoint HTTPS không hợp lệ.' }));
        return true;
      }
      const baseSafety = await resolveAndValidateSafeUrl(baseEndpoint);
      if (!baseSafety.ok) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, models: [], message: `Endpoint bị chặn bởi SSRF (${baseSafety.reason}).` }));
        return true;
      }

      const targetUrl = `${baseEndpoint}/models`;
      const reqHeaders =
        provider === 'gemini'
          ? { Accept: 'application/json', 'x-goog-api-key': apiKey }
          : provider === 'claude'
            ? { Accept: 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
            : { Accept: 'application/json', Authorization: `Bearer ${apiKey}` };

      const probeRes = await safeOutboundFetch(targetUrl, {
        method: 'GET',
        headers: reqHeaders,
        timeoutMs: 10000,
      });
      const json = await probeRes.json().catch(() => null);
      if (!probeRes.ok) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          provider,
          httpStatus: probeRes.status,
          models: [],
          message: json?.error?.message || json?.message || `API ${provider} từ chối yêu cầu (HTTP ${probeRes.status}).`,
        }));
        return true;
      }

      const nonScriptRe = /(embedding|aqa|imagen|-image|-tts|tts-|veo|audio|-live|realtime|robotics|computer-use|learnlm|whisper|dall-e|moderation|transcribe|babbage|davinci)/i;
      let models = [];
      if (provider === 'gemini') {
        const list = Array.isArray(json?.models) ? json.models : [];
        models = list
          .map((m) => ({
            id: String(m.name || '').replace(/^models\//, ''),
            name: String(m.displayName || m.name || '').replace(/^models\//, ''),
            tag: 'Google Gemini Live Proxy',
            description: m.description,
            inputTokenLimit: m.inputTokenLimit,
            outputTokenLimit: m.outputTokenLimit,
            isLiveFromKey: true,
            isRecommended: /gemini-2\.5-(flash|pro)|gemini-2\.0-flash/i.test(String(m.name || '')),
            methods: Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [],
          }))
          .filter((m) => m.id && /gemini/i.test(m.id) && !nonScriptRe.test(m.id) && (m.methods.length === 0 || m.methods.includes('generateContent')))
          .map(({ methods: _m, ...rest }) => rest);
      } else {
        const list = Array.isArray(json?.data) ? json.data : [];
        models = list
          .map((m) => ({
            id: String(m.id || ''),
            name: String(m.display_name || m.id || ''),
            tag: `${provider.toUpperCase()} Live Proxy`,
            isLiveFromKey: true,
            isRecommended: /(gpt-4o|claude-3-7-sonnet|deepseek-chat|grok-2)/i.test(String(m.id || '')),
          }))
          .filter((m) => {
            if (!m.id || nonScriptRe.test(m.id)) return false;
            if (provider === 'openai') {
              const isOfficialOpenAi = /^https:\/\/api\.openai\.com(?:\/|$)/i.test(baseEndpoint);
              return isOfficialOpenAi ? /^(gpt-|o1|o3|o4|chatgpt-)/i.test(m.id) : true;
            }
            return true;
          });
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        success: models.length > 0,
        provider,
        models,
        rawCount: models.length,
        message: models.length > 0
          ? `Đã đọc thành công ${models.length} mô hình từ ${provider.toUpperCase()} qua Server Proxy.`
          : `API Key ${provider.toUpperCase()} hợp lệ nhưng không có mô hình tương thích.`,
      }));
      return true;
    } catch (err) {
      const msg = String(err?.message || err);
      const isSsrf = msg.includes('SSRF_BLOCKED');
      res.writeHead(isSsrf ? 403 : 200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, models: [], message: isSsrf ? msg : `Lỗi proxy đọc models: ${msg}` }));
      return true;
    }
  }

  // --------------------------------------------------------------------------
  // SERVER-SIDE PLUGIN & API KEY REAL MODEL DISCOVERY (/api/plugin/discover-models)
  // Xác định đúng nhà phát triển (ElevenLabs / OpenAI / Kling / ComfyUI / Webhook) & đọc thật qua HTTP
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/plugin/discover-models' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const apiKey = String(body.apiKey || '').trim();
      const rawEndpoint = String(body.endpoint || '').trim();
      const isPlaceholderUrl =
        !rawEndpoint ||
        rawEndpoint.includes('your-custom-api.com') ||
        rawEndpoint.includes('your-comfyui-worker.trycloudflare.com');
      const hasExplicitHttpsUrl = Boolean(!isPlaceholderUrl && /^https:\/\//i.test(rawEndpoint));

      if ((!apiKey || apiKey.length < 8) && !hasExplicitHttpsUrl) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'EMPTY_KEY', vendor: 'Unknown', models: [], message: 'Vui lòng nhập API Token hoặc HTTPS Plugin URL hợp lệ.' }));
        return true;
      }

      if (hasExplicitHttpsUrl) {
        const endpointSafety = await resolveAndValidateSafeUrl(rawEndpoint);
        if (!endpointSafety.ok) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, vendor: 'Blocked', models: [], message: `Endpoint bị chặn bởi SSRF (${endpointSafety.reason}).` }));
          return true;
        }
      }

      const isKnownVendorEndpoint =
        /(?:api\.elevenlabs\.io|api\.openai\.com|generativelanguage\.googleapis\.com|api\.klingai\.com|api\.dev\.runwayml\.com|queue\.fal\.run|api\.fal\.ai|open\.bigmodel\.cn|api\.anthropic\.com|api\.x\.ai)/i.test(
          rawEndpoint
        );
      const isElevenLabsKey = /^sk_[a-f0-9]{40,64}$/i.test(apiKey) || /elevenlabs\.io/i.test(rawEndpoint);
      const isKlingKey =
        /api\.klingai\.com/i.test(rawEndpoint) ||
        (!hasExplicitHttpsUrl && /^[A-Za-z0-9_-]{8,}:[A-Za-z0-9_-]{12,}$/.test(apiKey) && !/^fal/i.test(apiKey));
      const isRunwayKey =
        /api\.dev\.runwayml\.com/i.test(rawEndpoint) || (!hasExplicitHttpsUrl && /^key_[A-Za-z0-9_-]{20,}$/.test(apiKey));
      const isFalKey = /queue\.fal\.run|api\.fal\.ai/i.test(rawEndpoint);
      const isZhipuKey = /open\.bigmodel\.cn/i.test(rawEndpoint);
      const isClaudeKey =
        /api\.anthropic\.com/i.test(rawEndpoint) || (!hasExplicitHttpsUrl && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(apiKey));
      const isGrokKey =
        /api\.x\.ai/i.test(rawEndpoint) || (!hasExplicitHttpsUrl && /^xai-[A-Za-z0-9_-]{20,}$/.test(apiKey));
      const isOpenAiKey =
        (!hasExplicitHttpsUrl || /api\.openai\.com/i.test(rawEndpoint)) &&
        /^sk-(proj-)?[A-Za-z0-9_-]{20,}$/.test(apiKey) &&
        !/^sk-ant-/i.test(apiKey) &&
        !/^sk_[a-f0-9]{40,64}$/i.test(apiKey);
      const isGeminiKey =
        (!hasExplicitHttpsUrl || /generativelanguage\.googleapis\.com/i.test(rawEndpoint)) &&
        /^AIza[A-Za-z0-9_-]{20,}$/.test(apiKey);

      try {
        // 0. VIDEO AI TOOL PROVIDERS (Kling AI JWT, RunwayML, fal.ai, Zhipu BigModel, Claude, Grok)
        if (isKlingKey && apiKey.length >= 10) {
          const jwtToken = buildKlingJwtToken(apiKey);
          const probeRes = await safeOutboundFetch(
            'https://api.klingai.com/v1/videos/text2video?pageNum=1&pageSize=1',
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${jwtToken}`, Accept: 'application/json' },
              timeoutMs: 10000,
            }
          );
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && (data?.code === 0 || data?.code === undefined)) {
            const models = [
              { id: 'kling-v2-6', name: 'Kling 2.6 Pro', tag: 'Kling Official • Cinema 1080p', isLiveFromKey: true, isRecommended: true, brand: 'kling' },
              { id: 'kling-v2-5-turbo', name: 'Kling 2.5 Turbo', tag: 'Kling Official • Fast I2V & T2V', isLiveFromKey: true, brand: 'kling' },
            ];
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'kling_jwt_verified',
              vendor: 'Kling AI (Kuaishou)',
              endpoint: 'https://api.klingai.com/v1/videos/text2video',
              models,
              message: `Đã ký JWT HS256 & xác thực thật Kling Official API (${models.length} mô hình sẵn sàng).`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'Kling AI (Kuaishou)',
            endpoint: 'https://api.klingai.com/v1/videos/text2video',
            httpStatus: probeRes.status,
            models: [],
            message: `Kling API từ chối AccessKey:SecretKey (HTTP ${probeRes.status}): ${data?.message || 'Kiểm tra lại cặp AccessKey:SecretKey'}`,
          }));
          return true;
        }

        if (isRunwayKey && apiKey.length >= 10) {
          const probeRes = await safeOutboundFetch('https://api.dev.runwayml.com/v1/organization', {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'X-Runway-Version': '2024-11-06',
              Accept: 'application/json',
            },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok) {
            const credits = data?.creditBalance !== undefined ? ` • ${data.creditBalance} credits` : '';
            const models = [
              { id: 'gen4_turbo', name: 'Runway Gen-4 Turbo', tag: `RunwayML Live${credits}`, isLiveFromKey: true, isRecommended: true, brand: 'runway' },
              { id: 'gen3a_turbo', name: 'Runway Gen-3 Alpha Turbo', tag: 'RunwayML Live • I2V/T2V', isLiveFromKey: true, brand: 'runway' },
            ];
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'runway_org_verified',
              vendor: 'RunwayML',
              endpoint: 'https://api.dev.runwayml.com/v1/image_to_video',
              models,
              message: `Đã xác thực thật RunwayML Dev API${credits} (${models.length} mô hình).`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'RunwayML',
            endpoint: 'https://api.dev.runwayml.com/v1/image_to_video',
            httpStatus: probeRes.status,
            models: [],
            message: `RunwayML API từ chối Key (HTTP ${probeRes.status}): ${data?.error || 'Key không hợp lệ'}`,
          }));
          return true;
        }

        if (isFalKey && apiKey.length >= 8) {
          const probeRes = await safeOutboundFetch('https://api.fal.ai/v1/models?limit=12', {
            method: 'GET',
            headers: { Authorization: `Key ${apiKey}`, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok) {
            const rawArr = Array.isArray(data?.models) ? data.models : Array.isArray(data?.data) ? data.data : [];
            const liveModels = rawArr
              .slice(0, 12)
              .map((m) => ({
                id: String(m.endpoint_id || m.id || ''),
                name: String(m.metadata?.display_name || m.endpoint_id || m.id || ''),
                tag: 'fal.ai Queue Live',
                isLiveFromKey: true,
                brand: 'fal-ai',
              }))
              .filter((m) => m.id);
            const models =
              liveModels.length > 0
                ? liveModels
                : [
                    { id: 'fal-ai/kling-video/v1.6/standard/image-to-video', name: 'fal.ai Kling 1.6 I2V', tag: 'fal.ai Verified', isLiveFromKey: true, isRecommended: true, brand: 'fal-ai' },
                    { id: 'fal-ai/veo2', name: 'fal.ai Google Veo 2', tag: 'fal.ai Verified', isLiveFromKey: true, brand: 'fal-ai' },
                    { id: 'fal-ai/minimax/video-01', name: 'fal.ai Hailuo MiniMax', tag: 'fal.ai Verified', isLiveFromKey: true, brand: 'fal-ai' },
                  ];
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'fal_key_verified',
              vendor: 'fal.ai',
              endpoint: 'https://queue.fal.run',
              models,
              message: `Đã xác thực thật fal.ai API Key (${models.length} mô hình video khả dụng).`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'fal.ai',
            endpoint: 'https://queue.fal.run',
            httpStatus: probeRes.status,
            models: [],
            message: `fal.ai từ chối API Key (HTTP ${probeRes.status}).`,
          }));
          return true;
        }

        if (isZhipuKey && apiKey.length >= 8) {
          const probeRes = await safeOutboundFetch('https://open.bigmodel.cn/api/paas/v4/models', {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok) {
            const models = [
              { id: 'cogvideox-flash', name: 'CogVideoX-Flash ($0 Free)', tag: 'Zhipu BigModel Verified', isLiveFromKey: true, isRecommended: true, brand: 'zhipu-cogvideox' },
              { id: 'cogvideox-2', name: 'CogVideoX-2 Pro', tag: 'Zhipu BigModel Verified', isLiveFromKey: true, brand: 'zhipu-cogvideox' },
            ];
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'zhipu_verified',
              vendor: 'Zhipu AI BigModel',
              endpoint: 'https://open.bigmodel.cn/api/paas/v4/videos/generations',
              models,
              message: `Đã xác thực thật Zhipu BigModel API Key (${models.length} mô hình CogVideoX).`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'Zhipu AI BigModel',
            httpStatus: probeRes.status,
            models: [],
            message: `Zhipu BigModel từ chối API Key (HTTP ${probeRes.status}): ${data?.error?.message || 'Key không hợp lệ'}`,
          }));
          return true;
        }

        if (isClaudeKey && apiKey.length >= 10) {
          const probeRes = await safeOutboundFetch('https://api.anthropic.com/v1/models', {
            method: 'GET',
            headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && Array.isArray(data?.data)) {
            const models = data.data.slice(0, 20).map((m) => ({
              id: String(m.id),
              name: String(m.display_name || m.id),
              tag: 'Anthropic Claude Live',
              isLiveFromKey: true,
              brand: 'claude',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: 'Anthropic Claude',
              endpoint: 'https://api.anthropic.com/v1',
              models,
              message: `Đã đọc thật ${models.length} mô hình từ Anthropic Claude Key.`,
            }));
            return true;
          }
        }

        if (isGrokKey && apiKey.length >= 10) {
          const probeRes = await safeOutboundFetch('https://api.x.ai/v1/models', {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && Array.isArray(data?.data)) {
            const models = data.data.slice(0, 20).map((m) => ({
              id: String(m.id),
              name: String(m.id),
              tag: 'xAI Grok Live',
              isLiveFromKey: true,
              brand: 'grok',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: 'xAI Grok',
              endpoint: 'https://api.x.ai/v1',
              models,
              message: `Đã đọc thật ${models.length} mô hình từ xAI Grok Key.`,
            }));
            return true;
          }
        }

        // 1. Custom / Third-party Explicit Endpoint FIRST (không bị prefix sk- ép sang api.openai.com)
        if (hasExplicitHttpsUrl && !isKnownVendorEndpoint) {
          const parsedUrl = new URL(rawEndpoint);
          const baseOrigin = parsedUrl.origin;

          if (apiKey.length >= 6) {
            const modelsUrl = `${parsedUrl.pathname.endsWith('/v1') ? rawEndpoint.replace(/\/+$/, '') : baseOrigin + '/v1'}/models`;
            const modelsRes = await safeOutboundFetch(modelsUrl, {
              method: 'GET',
              headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
              timeoutMs: 9000,
            }).catch(() => null);
            const mData = modelsRes ? await modelsRes.json().catch(() => null) : null;
            const arr = Array.isArray(mData?.models) ? mData.models : Array.isArray(mData?.data) ? mData.data : Array.isArray(mData) ? mData : [];
            if (modelsRes?.ok && arr.length > 0) {
              const models = arr.slice(0, 20).map((m) => ({
                id: String(m.id || m.model_id || m.name),
                name: String(m.name || m.id || m.model_id),
                tag: `${parsedUrl.hostname} • Live API`,
                isLiveFromKey: true,
                brand: 'custom',
              }));
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({
                success: true,
                discoveryMode: 'live_models',
                vendor: parsedUrl.hostname,
                endpoint: rawEndpoint,
                models,
                message: `Đã đọc thật ${models.length} mô hình từ ${parsedUrl.hostname}.`,
              }));
              return true;
            }
          }

          // Thử nhận diện ComfyUI GPU Worker (/system_stats)
          const comfyRes = await safeOutboundFetch(`${baseOrigin}/system_stats`, {
            method: 'GET',
            headers: apiKey ? { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } : { Accept: 'application/json' },
            timeoutMs: 5000,
          }).catch(() => null);
          if (comfyRes?.ok) {
            const comfyData = await comfyRes.json().catch(() => ({}));
            const ver = comfyData?.system?.comfyui_version || 'ready';
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'comfyui_worker',
              vendor: 'ComfyUI GPU Worker',
              endpoint: baseOrigin,
              models: [
                {
                  id: 'wan2.2-i2v-comfyui',
                  name: `ComfyUI Worker (${ver})`,
                  tag: `${parsedUrl.hostname} • /system_stats OK`,
                  isLiveFromKey: true,
                  isRecommended: true,
                  brand: 'comfyui-kaggle-gpu',
                },
              ],
              message: `Đã kết nối ComfyUI Worker (${ver}) tại ${baseOrigin}.`,
            }));
            return true;
          }

          // Kiểm tra độ sống của Custom Webhook URL (GET, nếu 405 POST-only vẫn ghi nhận endpoint sống)
          const reachHeaders = apiKey
            ? { Authorization: `Bearer ${apiKey}`, Accept: 'application/json,*/*' }
            : { Accept: 'application/json,*/*' };
          let reachRes = await safeOutboundFetch(rawEndpoint, {
            method: 'GET',
            headers: reachHeaders,
            timeoutMs: 6000,
          }).catch(() => null);
          if (!reachRes) {
            reachRes = await safeOutboundFetch(rawEndpoint, {
              method: 'HEAD',
              headers: reachHeaders,
              timeoutMs: 5000,
            }).catch(() => null);
          }

          if (reachRes && (reachRes.ok || reachRes.status === 405)) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              discoveryMode: 'webhook_reachable',
              vendor: parsedUrl.hostname,
              endpoint: rawEndpoint,
              httpStatus: reachRes.status,
              models: [
                {
                  id: 'custom-webhook',
                  name: `${parsedUrl.hostname} Webhook`,
                  tag: `HTTPS Reachable (HTTP ${reachRes.status})`,
                  isLiveFromKey: true,
                  isRecommended: true,
                  brand: 'custom',
                },
              ],
              message: `Endpoint Webhook ${parsedUrl.hostname} trực tuyến (HTTP ${reachRes.status}) và sẵn sàng nhận payload JSON.`,
            }));
            return true;
          }

          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            discoveryMode: reachRes ? 'upstream_error' : 'unreachable',
            vendor: parsedUrl.hostname,
            endpoint: rawEndpoint,
            httpStatus: reachRes?.status || 502,
            models: [],
            message: reachRes
              ? `Máy chủ ${parsedUrl.hostname} phản hồi HTTP ${reachRes.status}.`
              : `Không thể kết nối tới ${rawEndpoint}.`,
          }));
          return true;
        }

        if (isElevenLabsKey) {
          const probeRes = await safeOutboundFetch('https://api.elevenlabs.io/v1/models', {
            method: 'GET',
            headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && Array.isArray(data)) {
            const models = data.map((m) => ({
              id: String(m.model_id || m.name || 'eleven_multilingual_v2'),
              name: String(m.name || m.model_id),
              tag: `${m.can_do_text_to_speech ? 'TTS Active' : 'Model'} • ${Array.isArray(m.languages) ? `${m.languages.length} ngôn ngữ` : 'ElevenLabs'}`,
              isLiveFromKey: true,
              isRecommended: String(m.model_id).includes('multilingual_v2'),
              brand: 'elevenlabs',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: 'ElevenLabs',
              endpoint: 'https://api.elevenlabs.io/v1/text-to-speech',
              permissionStatus: 'full_access',
              models,
              message: `Đã kết nối thật tới ElevenLabs API và đọc được ${models.length} mô hình từ Key của bạn.`,
            }));
            return true;
          }
          const detailStatus = String(data?.detail?.status || '');
          const detailMsg = String(data?.detail?.message || `HTTP ${probeRes.status}`);
          if (probeRes.status === 401 && detailStatus === 'missing_permissions') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: false,
              vendor: 'ElevenLabs',
              endpoint: 'https://api.elevenlabs.io/v1/text-to-speech',
              permissionStatus: 'missing_permissions',
              httpStatus: probeRes.status,
              models: [],
              message: `Đã nhận diện đúng Key của nhà phát triển ElevenLabs (api.elevenlabs.io), nhưng Key đang bị giới hạn quyền API (${detailMsg}) nên không đọc được danh sách /v1/models.`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'ElevenLabs',
            endpoint: 'https://api.elevenlabs.io/v1/text-to-speech',
            permissionStatus: 'unauthorized',
            httpStatus: probeRes.status,
            models: [],
            message: `ElevenLabs API từ chối Key (HTTP ${probeRes.status}): ${detailMsg}`,
          }));
          return true;
        }

        if (isOpenAiKey) {
          const probeRes = await safeOutboundFetch('https://api.openai.com/v1/models', {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && Array.isArray(data?.data)) {
            const models = data.data.slice(0, 20).map((m) => ({
              id: String(m.id),
              name: String(m.id),
              tag: 'OpenAI Live Model',
              isLiveFromKey: true,
              brand: 'custom',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: 'OpenAI',
              endpoint: 'https://api.openai.com/v1',
              models,
              message: `Đã đọc thật ${models.length} mô hình từ OpenAI Key.`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'OpenAI',
            models: [],
            httpStatus: probeRes.status,
            message: `OpenAI API trả về lỗi HTTP ${probeRes.status}: ${data?.error?.message || 'Key không hợp lệ'}`,
          }));
          return true;
        }

        if (isGeminiKey) {
          const probeRes = await safeOutboundFetch('https://generativelanguage.googleapis.com/v1beta/models', {
            method: 'GET',
            headers: { 'x-goog-api-key': apiKey, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          if (probeRes.ok && Array.isArray(data?.models)) {
            const models = data.models.slice(0, 20).map((m) => ({
              id: String(m.name || '').replace(/^models\//, ''),
              name: String(m.displayName || m.name || '').replace(/^models\//, ''),
              tag: 'Google Gemini Live',
              isLiveFromKey: true,
              brand: 'custom',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: 'Google Gemini',
              endpoint: 'https://generativelanguage.googleapis.com/v1beta',
              models,
              message: `Đã đọc thật ${models.length} mô hình từ Gemini Key.`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: 'Google Gemini',
            models: [],
            httpStatus: probeRes.status,
            message: `Gemini API trả về HTTP ${probeRes.status}: ${data?.error?.message || 'Key không hợp lệ'}`,
          }));
          return true;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          vendor: 'Chưa xác định',
          models: [],
          message: 'Không nhận diện được Endpoint thực tế để truy vấn danh sách model. Vui lòng chọn đúng Endpoint API của nhà cung cấp.',
        }));
        return true;
      } catch (netErr) {
        const netMsg = String(netErr?.message || netErr);
        const isSsrf = netMsg.includes('SSRF_BLOCKED');
        res.writeHead(isSsrf ? 403 : 200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          success: false,
          vendor: isSsrf ? 'Blocked' : isElevenLabsKey ? 'ElevenLabs' : 'Plugin API',
          models: [],
          message: isSsrf ? netMsg : `Lỗi kết nối tới API nhà phát triển: ${netMsg}`,
        }));
        return true;
      }
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, models: [], message: String(err?.message || err) }));
      return true;
    }
  }

  return false;
}
