import path from 'path';
import crypto from 'crypto';
import {
  MODEL_3D_STYLE_CATALOG_SERVER,
  validateMultiViewRequestServer,
  runByokVisionConsistencyCheckServer,
  dispatchByok3DReconstructionServer,
  pollAsset3DJobStatusServer,
} from '../multiview3dOrchestrator.mjs';

export async function handleAssets3dPluginRoutes(ctx) {
  const {
    req,
    res,
    rawUrl,
    cleanUrl,
    requireUserAuth,
    readJsonBody,
    sanitizePayloadValue,
    isSafeExternalUrl,
    resolveAndValidateSafeUrl,
    safeOutboundFetch,
  } = ctx;

  if (!globalThis.__SYNAPES_RENDER_JOBS) {
    globalThis.__SYNAPES_RENDER_JOBS = new Map();
  }
  const RENDER_JOBS_MAP = globalThis.__SYNAPES_RENDER_JOBS;

  if (cleanUrl === '/api/render-jobs/submit' && req.method === 'POST') {
    const auth = requireUserAuth(req, res, '', rawUrl);
    if (!auth) return true;
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const prompt = String(body.prompt || '').trim();
      const workerUrl = String(body.workerUrl || process.env.COMFYUI_WORKER_URL || '').trim();
      if (!prompt) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Prompt render không được để trống.' }));
        return true;
      }
      if (workerUrl) {
        const safety = await resolveAndValidateSafeUrl(workerUrl);
        if (!safety.ok) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ success: false, code: 'SSRF_BLOCKED_WORKER_URL', error: `Worker URL bị chặn bởi SSRF Guard (${safety.reason}).` }));
          return true;
        }
      }
      const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const jobRecord = {
        jobId,
        ownerUserCode: auth.userCode,
        status: 'queued',
        provider: body.provider || (workerUrl ? 'comfyui-kaggle-gpu' : 'async-queue'),
        prompt,
        workerUrl,
        createdAt: new Date().toISOString(),
        videoUrl: '',
      };

      if (workerUrl && /^https:\/\//i.test(workerUrl)) {
        try {
          const workerToken = String(body.workerToken || '').trim();
          const wRes = await safeOutboundFetch(`${workerUrl.replace(/\/$/, '')}/prompt`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
            },
            body: JSON.stringify({ prompt: body.workflow || { text: prompt }, client_id: jobId }),
            timeoutMs: 30000,
          });
          if (wRes.ok) {
            const wJson = await wRes.json().catch(() => ({}));
            jobRecord.status = 'processing';
            jobRecord.upstreamPromptId = wJson.prompt_id || '';
          }
        } catch (workerErr) {
          const errMsg = String(workerErr?.message || workerErr);
          if (errMsg.includes('SSRF_BLOCKED')) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, code: 'SSRF_BLOCKED_WORKER_URL', error: errMsg }));
            return true;
          }
          jobRecord.workerError = errMsg;
        }
      }

      RENDER_JOBS_MAP.set(jobId, jobRecord);
      const { workerUrl: _internalWorkerUrl, ...publicRecord } = jobRecord;
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: true, ...publicRecord }));
      return true;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: String(err?.message || err) }));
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
    if (record.workerUrl && record.upstreamPromptId && record.status === 'processing' && /^https:\/\//i.test(record.workerUrl)) {
      try {
        const histRes = await safeOutboundFetch(
          `${record.workerUrl.replace(/\/$/, '')}/history/${encodeURIComponent(record.upstreamPromptId)}`,
          { method: 'GET', timeoutMs: 5000 }
        );
        if (histRes.ok) {
          const histJson = await histRes.json().catch(() => ({}));
          const entry = histJson?.[record.upstreamPromptId];
          const outputs = entry?.outputs && typeof entry.outputs === 'object' ? Object.values(entry.outputs) : [];
          for (const out of outputs) {
            const mediaList = [...(out?.gifs || []), ...(out?.videos || []), ...(out?.images || [])];
            const firstMedia = mediaList[0];
            if (firstMedia?.filename) {
              const q = new URLSearchParams({
                filename: String(firstMedia.filename),
                ...(firstMedia.subfolder ? { subfolder: String(firstMedia.subfolder) } : {}),
                ...(firstMedia.type ? { type: String(firstMedia.type) } : {}),
              });
              record.status = 'completed';
              record.videoUrl = `${record.workerUrl.replace(/\/$/, '')}/view?${q.toString()}`;
              break;
            }
          }
        }
      } catch {
        // keep current processing state on transient worker poll error
      }
    }
    const { workerUrl: _internalWorkerUrl, ...publicRecord } = record;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: true, ...publicRecord }));
    return true;
  }

  // --------------------------------------------------------------------------
  // NGÀY 1: MULTI-VIEW 3D ASSET RECONSTRUCTION API (/api/assets-3d/*) — BYOK
  // --------------------------------------------------------------------------
  if (!globalThis.__SYNAPES_ASSETS_3D_JOBS) {
    globalThis.__SYNAPES_ASSETS_3D_JOBS = new Map();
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
      dataDir: path.resolve(process.cwd(), 'data'),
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
        dataDir: path.resolve(process.cwd(), 'data'),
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

      const endpointSafety = await resolveAndValidateSafeUrl(endpoint);
      if (!endpointSafety.ok || !/^https:\/\//i.test(endpoint)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: `Chính sách SSRF: Endpoint plugin không hợp lệ hoặc bị chặn (${endpointSafety.reason || 'non_https'}).` }));
        return true;
      }

      if (!apiKey || apiKey.length < 10) {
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

      try {
        const upstreamRes = await safeOutboundFetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body.payload || {}),
          timeoutMs: 60000,
        });
        if (upstreamRes.ok) {
          const upstreamData = await upstreamRes.json().catch(() => ({}));
          const jobId = upstreamData?.jobId || upstreamData?.task_id || `job_${Date.now()}`;
          RENDER_JOBS_MAP.set(jobId, {
            jobId,
            ownerUserCode: auth.userCode,
            status: upstreamData?.status || 'queued',
            provider,
            createdAt: new Date().toISOString(),
            data: upstreamData,
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              success: true,
              dispatched: true,
              jobId,
              status: upstreamData?.status || 'queued',
              mode: 'live_api_verified',
              provider,
              statusCode: upstreamRes.status,
              data: upstreamData,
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
  // SERVER-SIDE PLUGIN & API KEY REAL MODEL DISCOVERY (/api/plugin/discover-models)
  // Xác định đúng nhà phát triển (ElevenLabs / OpenAI / Kling / Custom) & đọc thật qua HTTP
  // --------------------------------------------------------------------------
  if (cleanUrl === '/api/plugin/discover-models' && req.method === 'POST') {
    try {
      const body = sanitizePayloadValue((await readJsonBody(req)) || {}) || {};
      const apiKey = String(body.apiKey || '').trim();
      const rawEndpoint = String(body.endpoint || '').trim();
      if (!apiKey || apiKey.length < 8) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, code: 'EMPTY_KEY', vendor: 'Unknown', models: [], message: 'Vui lòng nhập API Token hợp lệ.' }));
        return true;
      }

      const isElevenLabsKey = /^sk_[a-f0-9]{40,64}$/i.test(apiKey) || /elevenlabs\.io/i.test(rawEndpoint);
      const isOpenAiKey = /^sk-(proj-)?[A-Za-z0-9_-]{20,}$/.test(apiKey) && !/^sk_[a-f0-9]{40,64}$/i.test(apiKey);
      const isGeminiKey = /^AIza[A-Za-z0-9_-]{20,}$/.test(apiKey);

      try {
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

        if (rawEndpoint && /^https:\/\//i.test(rawEndpoint)) {
          const baseOrigin = new URL(rawEndpoint).origin;
          const safety = await resolveAndValidateSafeUrl(baseOrigin);
          if (!safety.ok) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, vendor: 'Blocked', models: [], message: `Endpoint bị chặn bởi SSRF (${safety.reason}).` }));
            return true;
          }
          const probeRes = await safeOutboundFetch(`${baseOrigin}/v1/models`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
            timeoutMs: 10000,
          });
          const data = await probeRes.json().catch(() => null);
          const arr = Array.isArray(data?.models) ? data.models : Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
          if (probeRes.ok && arr.length > 0) {
            const models = arr.slice(0, 20).map((m) => ({
              id: String(m.id || m.model_id || m.name),
              name: String(m.name || m.id || m.model_id),
              tag: `${new URL(rawEndpoint).hostname} • Live API`,
              isLiveFromKey: true,
              brand: 'custom',
            }));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              vendor: new URL(rawEndpoint).hostname,
              endpoint: baseOrigin,
              models,
              message: `Đã đọc thật ${models.length} mô hình từ ${baseOrigin}.`,
            }));
            return true;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            vendor: new URL(rawEndpoint).hostname,
            endpoint: baseOrigin,
            httpStatus: probeRes.status,
            models: [],
            message: `Máy chủ ${baseOrigin}/v1/models phản hồi HTTP ${probeRes.status}. Không trả về danh sách model giả lập.`,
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
