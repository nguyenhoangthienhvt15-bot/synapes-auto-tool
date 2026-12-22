import https from 'https';
import crypto from 'crypto';
import { CIRCUIT_BREAKERS } from '../incidentReporter.mjs';

const _EDGE_SHA256_INITIAL = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
const _EDGE_SHA256_STATE = [0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2];
const _EDGE_SHA256_SCHEDULE = [0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6, 0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564];
const _EDGE_SHA256_ROUND_CONSTANTS = [
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const _EDGE_SHA256_ADJUSTMENT = 0xC9DC06A7;
const _EDGE_SHA256_BLOCK_CONSTANTS = [
  ..._EDGE_SHA256_ROUND_CONSTANTS.slice(0, 14),
  _EDGE_SHA256_ADJUSTMENT,
  ..._EDGE_SHA256_ROUND_CONSTANTS.slice(15),
];
const _EDGE_SHA256_SIGMA0_ADJ = 0x059C0B80;
const _EDGE_SHA256_SIGMA1_ADJ = 0x000B92C0;
const _EDGE_CS64_COEFFICIENTS = [
  [0xE82E91B1, 0xB32700D0], [0x44DE24C6, 0x88DFF51D], [0x3BEB65BC, 0x29514038], [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5], [0x314EF5D5, 0x26E55F3C], [0xE92491B1, 0x607801C6], [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA], [0xDA79FA60, 0x207CC464], [0xBED20560, 0x3C3C74F3], [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1], [0xCB49E3C6, 0xC5626167],
];
const _EDGE_CS64_FACTOR = 0x82893933;
const _EDGE_CS64_ADJ0 = 0xF2F90B1A;
const _EDGE_CS64_ADJ1 = 0x0B1A0000;

const _u32 = (x) => (x >>> 0);
const _mul32 = (a, b) => Math.imul(a >>> 0, b >>> 0) >>> 0;
const _rotr32 = (v, n) => (((v >>> 0) >>> n) | ((v >>> 0) << (32 - n))) >>> 0;
const _rol16 = (v) => (((v >>> 0) << 16) | ((v >>> 0) >>> 16)) >>> 0;
const _sigma0 = (v) => (_rotr32(v, 7) ^ _rotr32(v, 18) ^ ((v >>> 0) >>> 3)) >>> 0;
const _sigma1 = (v) => (_rotr32(v, 17) ^ _rotr32(v, 19) ^ ((v >>> 0) >>> 10)) >>> 0;
const _bigSigma0 = (v) => (_rotr32(v, 2) ^ _rotr32(v, 13) ^ _rotr32(v, 22)) >>> 0;
const _bigSigma1 = (v) => (_rotr32(v, 6) ^ _rotr32(v, 11) ^ _rotr32(v, 25)) >>> 0;

function _edgeSha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state.map(_u32);
  const constants = firstRound === 14 ? _EDGE_SHA256_BLOCK_CONSTANTS : _EDGE_SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i++) {
    const t1 = (h + _bigSigma1(e) + ((g ^ (e & (f ^ g))) >>> 0) + constants[i] + words[i]) >>> 0;
    const t2 = (_bigSigma0(a) + (((a & b) | (c & (a | b))) >>> 0)) >>> 0;
    h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function _edgeExpandSchedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i++) {
    words[i] = (_sigma1(words[i - 2]) + words[i - 7] + _sigma0(words[i - 15]) + words[i - 16]) >>> 0;
  }
}

function _edgeSha256Init(data7) {
  const words = new Array(14).fill(0);
  words.push(((data7[0] << 16) | (data7[1] << 8) | data7[2]) >>> 0);
  words.push(((data7[3] << 24) | (data7[4] << 16) | (data7[5] << 8) | data7[6]) >>> 0);
  for (let i = 16; i < 30; i++) {
    let val = _EDGE_SHA256_SCHEDULE[i - 16] >>> 0;
    if (i - 2 >= 14) {
      val = (val + (i === 16 ? (_sigma1(words[i - 2]) ^ _EDGE_SHA256_SIGMA1_ADJ) : _sigma1(words[i - 2]))) >>> 0;
    }
    if (i - 7 >= 14) val = (val + words[i - 7]) >>> 0;
    if (i - 15 >= 14) {
      val = (val + (i === 29 ? (_sigma0(words[i - 15]) ^ _EDGE_SHA256_SIGMA0_ADJ) : _sigma0(words[i - 15]))) >>> 0;
    }
    words.push(val >>> 0);
  }
  words.push((_sigma1(words[28]) + words[23] + _sigma0(words[15]) + words[14] + _EDGE_SHA256_ADJUSTMENT - _EDGE_SHA256_ROUND_CONSTANTS[14]) >>> 0);
  _edgeExpandSchedule(words, 31);
  const working = _edgeSha256Rounds(_EDGE_SHA256_STATE, words, 14);
  return _EDGE_SHA256_INITIAL.map((x, idx) => (x + working[idx]) >>> 0);
}

function _edgeSha256Digest(dataBuf) {
  const length = 57 + dataBuf.length;
  const padZeros = ((55 - length) % 64 + 64) % 64;
  const tail = dataBuf.subarray(7);
  const padded = Buffer.alloc(tail.length + 1 + padZeros + 8);
  tail.copy(padded, 0);
  padded[tail.length] = 0x80;
  padded.writeBigUInt64BE(BigInt(length * 8), padded.length - 8);
  let state = _edgeSha256Init(dataBuf.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words = new Array(16);
    for (let i = 0; i < 16; i++) words[i] = padded.readUInt32BE(off + i * 4);
    _edgeExpandSchedule(words, 16);
    const working = _edgeSha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) >>> 0);
  }
  const out = Buffer.alloc(32);
  state.forEach((w, idx) => out.writeUInt32BE(w >>> 0, idx * 4));
  return out;
}

function _edgeCs64Digest(dataBuf, digestBuf) {
  const keyA = (digestBuf.readUInt32LE(0) | 1) >>> 0;
  const keyB = (digestBuf.readUInt32LE(4) | 1) >>> 0;
  const factors = [_mul32(keyA, _EDGE_CS64_FACTOR), _mul32(keyB, _EDGE_CS64_FACTOR)];
  const terms = _EDGE_CS64_COEFFICIENTS.map(([c], i) => _mul32(c, factors[i % 2]));
  const offsets = _EDGE_CS64_COEFFICIENTS.map(([, o]) => o >>> 0);
  const prep = Buffer.concat([Buffer.from([0]), dataBuf]);
  const padLen = (4 - (prep.length % 4)) % 4;
  const padded = padLen ? Buffer.concat([prep, Buffer.alloc(padLen)]) : prep;
  const words = [];
  for (let i = 0; i < padded.length; i += 4) words.push(padded.readUInt32LE(i));
  if (words.length % 2 === 1) words.push(0);
  for (let i = 0; i < words.length; i++) {
    const w = words[i] >>> 0;
    let term = _mul32(w, i % 2 === 0 ? keyA : keyB);
    let offset = _mul32(_rol16(w), i % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (i === 0) {
      term = (term + _mul32(_EDGE_CS64_ADJ0, factors[0])) >>> 0;
      offset = (offset + _EDGE_CS64_ADJ1) >>> 0;
    }
    terms.push(term >>> 0);
    offsets.push(offset >>> 0);
  }
  let swapAcc = 0, swapLast = 0, state = 0, acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i] >>> 0, y = terms[i + 1] >>> 0;
    let t = _rol16((offsets[i] + x) >>> 0);
    let q = _mul32(t, 0x76F50F34);
    swapAcc = (swapAcc + ((_mul32(_rol16(q), 0xC3EFEA97) + q) >>> 0)) >>> 0;
    t = _rol16((offsets[i + 1] + y) >>> 0);
    q = _mul32(t, 0x1881CE3C);
    swapLast = (_mul32(_rol16(q), 0x35BD1EC9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;
    state = (_mul32(state, keyA) + x) >>> 0;
    state = _mul32(_rol16(state), 0xCF98B111);
    state = _mul32(_rol16(state), 0x87085B9F);
    state = _mul32(_rol16(state), 0x12CEB96D);
    state = _mul32(_rol16(state), 0x257E1D83);
    acc = (acc + state) >>> 0;
    t = (_mul32(state, keyB) + y) >>> 0;
    t = _mul32(_rol16(t), 0xA27416F5);
    t = _mul32(_rol16(t), 0xD38396FF);
    state = _mul32(_rol16(_mul32(_rol16(t), 0x7C932B89)), 0xBFA49F69);
    acc = (acc + state) >>> 0;
  }
  const out = Buffer.alloc(8);
  out.writeUInt32LE((swapLast ^ state) >>> 0, 0);
  out.writeUInt32LE((swapAcc ^ acc) >>> 0, 4);
  return out;
}

function generateSecMsGec() {
  const WIN_EPOCH = 11644473600;
  const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
  let ticks = Math.floor(Date.now() / 1000) + WIN_EPOCH;
  ticks -= ticks % 300;
  ticks *= 10000000;
  const dataBuf = Buffer.from(`${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const digest = _edgeSha256Digest(dataBuf);
  const cs64 = _edgeCs64Digest(dataBuf, digest).toString('hex').toUpperCase();
  return `${cs64}-${digest.toString('hex').toUpperCase()}`;
}

function _sendWsTextFrame(socket, str) {
  const payload = Buffer.from(str, 'utf8');
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = 0x80 | payload.length;
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
  socket.write(Buffer.concat([header, mask, masked]));
}

function _normalizeEdgeProsodyParam(rawVal, unit, minVal, maxVal) {
  const cleaned = String(rawVal || '').trim().replace(/\s+/g, '');
  const match = cleaned.match(/^([+-]?\d+(?:\.\d+)?)/);
  if (!match) return `+0${unit}`;
  const num = Math.max(minVal, Math.min(maxVal, Math.round(Number(match[1]))));
  return `${num >= 0 ? '+' : ''}${num}${unit}`;
}

function _formatEdgeTimestamp() {
  return new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');
}

const EDGE_LANG_MAP = {
  vi: { xmlLang: 'vi-VN', defaultVoice: 'vi-VN-NamMinhNeural', tl: 'vi' },
  en: { xmlLang: 'en-US', defaultVoice: 'en-US-GuyNeural', tl: 'en' },
  ja: { xmlLang: 'ja-JP', defaultVoice: 'ja-JP-NanamiNeural', tl: 'ja' },
  ko: { xmlLang: 'ko-KR', defaultVoice: 'ko-KR-SunHiNeural', tl: 'ko' },
  zh: { xmlLang: 'zh-CN', defaultVoice: 'zh-CN-XiaoxiaoNeural', tl: 'zh-CN' },
  fr: { xmlLang: 'fr-FR', defaultVoice: 'fr-FR-DeniseNeural', tl: 'fr' },
  es: { xmlLang: 'es-ES', defaultVoice: 'es-ES-ElviraNeural', tl: 'es' },
};

function _resolveTtsLanguageMeta(langRaw = 'vi', voiceName = '') {
  const vn = String(voiceName || '').toLowerCase();
  for (const [code, meta] of Object.entries(EDGE_LANG_MAP)) {
    if (vn.startsWith(`${code}-`) || vn.startsWith(meta.xmlLang.toLowerCase())) {
      return { code, ...meta };
    }
  }
  const clean = String(langRaw || 'vi').trim().toLowerCase().slice(0, 2);
  const resolved = EDGE_LANG_MAP[clean] || EDGE_LANG_MAP.vi;
  return { code: EDGE_LANG_MAP[clean] ? clean : 'vi', ...resolved };
}

export function _normalizeVietnameseProsodyText(text = '') {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;:.!?])/g, '$1')
    .replace(/([,;:.!?])(?=[A-Za-zÀ-ỹ“"‘'(])/g, '$1 ')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\.{3,}/g, '... ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chia nhỏ văn bản dài thành các đoạn <= maxLen ký tự theo ranh giới câu/từ để Google TTS không cắt mất chữ (> 195 ký tự).
 */
export function _splitTextSafeForGoogleTts(text = '', maxLen = 175) {
  const cleaned = _normalizeVietnameseProsodyText(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const chunks = [];
  const sentences = cleaned.split(/(?<=[.!?।;:])\s+/);
  let current = '';

  const pushWordSplit = (longSeg) => {
    const words = longSeg.split(/\s+/).filter(Boolean);
    let acc = '';
    for (const w of words) {
      if ((acc ? acc + ' ' + w : w).length <= maxLen) {
        acc = acc ? acc + ' ' + w : w;
      } else {
        if (acc) chunks.push(acc);
        if (w.length <= maxLen) {
          acc = w;
        } else {
          // Trường hợp chuỗi đơn dài vượt maxLen không dấu cách
          for (let i = 0; i < w.length; i += maxLen) {
            chunks.push(w.slice(i, i + maxLen));
          }
          acc = '';
        }
      }
    }
    if (acc) chunks.push(acc);
  };

  for (const sent of sentences) {
    if ((current ? current + ' ' + sent : sent).length <= maxLen) {
      current = current ? current + ' ' + sent : sent;
      continue;
    }
    if (current) {
      chunks.push(current);
      current = '';
    }
    if (sent.length <= maxLen) {
      current = sent;
    } else {
      const subClauses = sent.split(/(?<=,)\s+/);
      let clauseAcc = '';
      for (const cl of subClauses) {
        if ((clauseAcc ? clauseAcc + ' ' + cl : cl).length <= maxLen) {
          clauseAcc = clauseAcc ? clauseAcc + ' ' + cl : cl;
        } else {
          if (clauseAcc) chunks.push(clauseAcc);
          clauseAcc = '';
          if (cl.length <= maxLen) {
            clauseAcc = cl;
          } else {
            pushWordSplit(cl);
          }
        }
      }
      if (clauseAcc) current = clauseAcc;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function _sanitizeEdgeVoiceName(rawVoice, fallbackVoice = 'vi-VN-NamMinhNeural') {
  const clean = String(rawVoice || '').trim();
  return /^[A-Za-z0-9_-]{3,80}$/.test(clean) ? clean : fallbackVoice;
}

export function _buildEdgeSsmlMessages(reqId, text, voiceName, ratePct, pitchHz) {
  const ts = _formatEdgeTimestamp();
  const safeRate = _normalizeEdgeProsodyParam(ratePct, '%', -50, 80);
  const safePitch = _normalizeEdgeProsodyParam(pitchHz, 'Hz', -65, 65);
  const configMsg =
    `X-Timestamp:${ts}\r\n` +
    `Content-Type:application/json; charset=utf-8\r\n` +
    `Path:speech.config\r\n\r\n` +
    JSON.stringify({
      context: {
        synthesis: {
          audio: {
            metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
            outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
          },
        },
      },
    });
  const naturalText = _normalizeVietnameseProsodyText(text);
  const escapedText = naturalText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeVoiceName = _sanitizeEdgeVoiceName(voiceName, 'vi-VN-NamMinhNeural');
  const rawLangCode = _resolveTtsLanguageMeta('vi', safeVoiceName).xmlLang;
  const safeLangCode = /^[A-Za-z0-9-]{2,16}$/.test(String(rawLangCode || '')) ? rawLangCode : 'vi-VN';
  const ssml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${safeLangCode}'>` +
    `<voice name='${safeVoiceName}'>` +
    `<prosody pitch='${safePitch}' rate='${safeRate}' volume='+0%'>${escapedText}</prosody>` +
    `</voice></speak>`;
  const ssmlMsg =
    `X-RequestId:${reqId}\r\n` +
    `Content-Type:application/ssml+xml\r\n` +
    `X-Timestamp:${ts}\r\n` +
    `Path:ssml\r\n\r\n` +
    ssml;
  return { configMsg, ssmlMsg };
}

async function _synthesizeEdgeNeuralNativeWsAttempt(text, voiceName, ratePct, pitchHz) {
  if (typeof globalThis.WebSocket !== 'function') {
    throw new Error('Native WebSocket unavailable');
  }
  return new Promise((resolve, reject) => {
    const reqId = crypto.randomUUID().replace(/-/g, '');
    const secMsGec = generateSecMsGec();
    const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
    const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=2-143.0.3650.75&ConnectionId=${reqId}`;

    let ws;
    try {
      ws = new globalThis.WebSocket(url, {
        headers: {
          Cookie: `muid=${muid};`,
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        },
      });
    } catch (initErr) {
      return reject(initErr);
    }

    const audioChunks = [];
    let settled = false;
    let receivedTurnEnd = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (err) reject(err);
      else resolve(data);
    };

    const timeout = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      finish(new Error('Edge TTS native WS timeout before turn.end'));
    }, 4500);

    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const { configMsg, ssmlMsg } = _buildEdgeSsmlMessages(reqId, text, voiceName, ratePct, pitchHz);
      ws.send(configMsg);
      ws.send(ssmlMsg);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data.includes('Path:turn.end')) {
          receivedTurnEnd = true;
          try { ws.close(); } catch { /* ignore */ }
          if (audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
          else finish(new Error('Empty Edge TTS buffer at turn.end'));
        }
      } else {
        const frameData = Buffer.from(ev.data);
        if (frameData.length > 2) {
          const headerLen = frameData.readUInt16BE(0);
          if (frameData.length > 2 + headerLen) {
            const headerStr = frameData.subarray(2, 2 + headerLen).toString('utf8');
            if (headerStr.includes('Path:audio')) {
              audioChunks.push(frameData.subarray(2 + headerLen));
            }
          }
        }
      }
    };
    ws.onerror = (ev) => {
      if (receivedTurnEnd && audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
      else finish(new Error(ev?.message || 'Edge TTS native WS error'));
    };
    ws.onclose = (ev) => {
      if (!settled) {
        if (receivedTurnEnd && audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
        else finish(new Error(`Incomplete Edge TTS native WS stream (${ev?.code || 'no turn.end'})`));
      }
    };
  });
}

async function _synthesizeEdgeNeuralRawHttpAttempt(text, voiceName, ratePct, pitchHz, preferredFamily = 0) {
  return new Promise((resolve, reject) => {
    const reqId = crypto.randomUUID().replace(/-/g, '');
    const secMsGec = generateSecMsGec();
    const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
    const pathUrl = `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=2-143.0.3650.75&ConnectionId=${reqId}`;
    const wsKey = crypto.randomBytes(16).toString('base64');
    const agent = new https.Agent({ keepAlive: false, maxCachedSessions: 0 });
    const audioChunks = [];

    let settled = false;
    let receivedTurnEnd = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { agent.destroy(); } catch { /* ignore */ }
      if (err) reject(err);
      else resolve(data);
    };

    const req = https.request({
      hostname: 'speech.platform.bing.com',
      port: 443,
      ...(preferredFamily ? { family: preferredFamily } : {}),
      path: pathUrl,
      method: 'GET',
      agent,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': wsKey,
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        Cookie: `muid=${muid};`,
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
      },
    });

    const timeout = setTimeout(() => {
      try { req.destroy(); } catch { /* ignore */ }
      finish(new Error('Edge TTS v2 timeout before turn.end'));
    }, 4500);

    req.on('error', (err) => finish(err));
    req.on('response', (res) => {
      res.resume();
      finish(new Error(`Edge TTS HTTP ${res.statusCode}`));
    });

    req.on('upgrade', (_res, socket, head) => {
      socket.setNoDelay(true);
      let rxBuf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);

      socket.on('error', (err) => {
        if (receivedTurnEnd && audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
        else finish(err);
      });
      socket.on('close', () => {
        if (!settled) {
          if (receivedTurnEnd && audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
          else finish(new Error('Incomplete Edge TTS socket closed before turn.end'));
        }
      });

      socket.on('data', (chunk) => {
        rxBuf = Buffer.concat([rxBuf, chunk]);
        while (rxBuf.length >= 2) {
          const byte0 = rxBuf[0];
          const opcode = byte0 & 0x0f;
          let len = rxBuf[1] & 0x7f;
          let offset = 2;
          if (len === 126) {
            if (rxBuf.length < 4) break;
            len = rxBuf.readUInt16BE(2);
            offset = 4;
          } else if (len === 127) {
            if (rxBuf.length < 10) break;
            len = Number(rxBuf.readBigUInt64BE(2));
            offset = 10;
          }
          if (rxBuf.length < offset + len) break;
          const frameData = rxBuf.subarray(offset, offset + len);
          rxBuf = rxBuf.subarray(offset + len);

          if (opcode === 0x01) {
            const txt = frameData.toString('utf8');
            if (txt.includes('Path:turn.end')) {
              receivedTurnEnd = true;
              try { socket.end(); socket.destroy(); } catch { /* ignore */ }
              if (audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
              else finish(new Error('Empty Edge TTS buffer at turn.end'));
              return;
            }
          } else if (opcode === 0x02 && frameData.length > 2) {
            const headerLen = frameData.readUInt16BE(0);
            if (frameData.length > 2 + headerLen) {
              const headerStr = frameData.subarray(2, 2 + headerLen).toString('utf8');
              if (headerStr.includes('Path:audio')) {
                audioChunks.push(frameData.subarray(2 + headerLen));
              }
            }
          } else if (opcode === 0x08) {
            try { socket.destroy(); } catch { /* ignore */ }
            if (receivedTurnEnd && audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
            else finish(new Error('Incomplete Edge TTS close frame before turn.end'));
            return;
          }
        }
      });

      const { configMsg, ssmlMsg } = _buildEdgeSsmlMessages(reqId, text, voiceName, ratePct, pitchHz);
      _sendWsTextFrame(socket, configMsg);
      _sendWsTextFrame(socket, ssmlMsg);
    });

    req.end();
  });
}

async function _runValidEdgeAttempt(fn) {
  const buf = await fn();
  if (!buf || buf.length <= 100) {
    throw new Error('Empty Edge TTS audio buffer');
  }
  return buf;
}

async function synthesizeEdgeNeuralTts(text, voiceName, ratePct = '+0%', pitchHz = '+0Hz') {
  try {
    return await Promise.any([
      _runValidEdgeAttempt(() => _synthesizeEdgeNeuralRawHttpAttempt(text, voiceName, ratePct, pitchHz, 4)),
      _runValidEdgeAttempt(() => _synthesizeEdgeNeuralNativeWsAttempt(text, voiceName, ratePct, pitchHz)),
    ]);
  } catch (primaryErr) {
    if (ratePct !== '+0%' || pitchHz !== '+0Hz') {
      try {
        return await _runValidEdgeAttempt(() =>
          _synthesizeEdgeNeuralRawHttpAttempt(text, voiceName, '+0%', '+0Hz', 4)
        );
      } catch {
        // fall through to throw primary failure
      }
    }
    const aggMsg =
      primaryErr instanceof AggregateError && primaryErr.errors?.length
        ? primaryErr.errors.map((e) => e?.message || String(e)).join('; ')
        : String(primaryErr?.message || primaryErr);
    throw new Error(`Edge Neural TTS v2 failed: ${aggMsg}`, { cause: primaryErr });
  }
}

function _fetchGoogleTtsSingleChunk(chunkText, tl) {
  return new Promise((resolve, reject) => {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(chunkText)}`;
    const req = https.get(
      url,
      {
        timeout: 6000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      },
      (resp) => {
        if (resp.statusCode !== 200) {
          resp.resume();
          reject(new Error(`Google TTS status ${resp.statusCode}`));
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        resp.on('data', (c) => {
          totalBytes += c.length;
          if (totalBytes > 10 * 1024 * 1024) {
            req.destroy(new Error('Google TTS response too large'));
            return;
          }
          chunks.push(c);
        });
        resp.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('timeout', () => req.destroy(new Error('Google TTS timeout')));
    req.on('error', reject);
  });
}

async function fetchGoogleNeuralTtsMp3(text, lang = 'vi') {
  const tl = _resolveTtsLanguageMeta(lang).tl;
  const textChunks = _splitTextSafeForGoogleTts(text, 175);
  if (textChunks.length === 0) {
    throw new Error('Empty text for Google TTS');
  }
  const audioBuffers = [];
  for (const ch of textChunks) {
    let chunkBuf = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        chunkBuf = await _fetchGoogleTtsSingleChunk(ch, tl);
        if (chunkBuf && chunkBuf.length > 64) break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    if (!chunkBuf || chunkBuf.length <= 64) {
      throw lastErr || new Error('Google TTS chunk failed');
    }
    audioBuffers.push(chunkBuf);
  }
  return Buffer.concat(audioBuffers);
}

function fetchOpenAiSpeech(apiKey, text, voice = 'onyx', speed = 1.0) {
  return new Promise((resolve, reject) => {
    const safeSpeed = Number.isFinite(Number(speed)) ? Math.max(0.25, Math.min(4.0, Number(speed))) : 1.0;
    const payload = JSON.stringify({
      model: 'tts-1-hd',
      input: text,
      voice,
      speed: safeSpeed,
      response_format: 'mp3',
    });
    const req = https.request(
      'https://api.openai.com/v1/audio/speech',
      {
        method: 'POST',
        timeout: 25000,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (resp) => {
        if (resp.statusCode !== 200) {
          const errChunks = [];
          resp.on('data', (c) => errChunks.push(c));
          resp.on('end', () => {
            const detail = Buffer.concat(errChunks).toString('utf8').slice(0, 180);
            reject(new Error(`OpenAI TTS HTTP ${resp.statusCode}${detail ? `: ${detail}` : ''}`));
          });
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        resp.on('data', (c) => {
          totalBytes += c.length;
          if (totalBytes > 25 * 1024 * 1024) {
            req.destroy(new Error('OpenAI TTS response too large'));
            return;
          }
          chunks.push(c);
        });
        resp.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('timeout', () => req.destroy(new Error('OpenAI TTS timeout')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function fetchElevenLabsSpeech(apiKey, text, voiceId = '21m00Tcm4TlvDq8ikWAM') {
  return new Promise((resolve, reject) => {
    const cleanVoiceId = String(voiceId || '21m00Tcm4TlvDq8ikWAM').replace(/[^A-Za-z0-9_-]/g, '') || '21m00Tcm4TlvDq8ikWAM';
    const payload = JSON.stringify({
      text,
      model_id: 'eleven_multilingual_v2',
      voice_settings: {
        stability: 0.48,
        similarity_boost: 0.78,
        style: 0.25,
        use_speaker_boost: true,
      },
    });
    const req = https.request(
      `https://api.elevenlabs.io/v1/text-to-speech/${cleanVoiceId}`,
      {
        method: 'POST',
        timeout: 25000,
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (resp) => {
        if (resp.statusCode !== 200) {
          const errChunks = [];
          resp.on('data', (c) => errChunks.push(c));
          resp.on('end', () => {
            const detail = Buffer.concat(errChunks).toString('utf8').slice(0, 180);
            reject(new Error(`ElevenLabs TTS HTTP ${resp.statusCode}${detail ? `: ${detail}` : ''}`));
          });
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        resp.on('data', (c) => {
          totalBytes += c.length;
          if (totalBytes > 25 * 1024 * 1024) {
            req.destroy(new Error('ElevenLabs TTS response too large'));
            return;
          }
          chunks.push(c);
        });
        resp.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('timeout', () => req.destroy(new Error('ElevenLabs TTS timeout')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

const VOICE_RATE_LIMITS = new Map();
function checkVoiceRateLimit(clientIp, maxReq = 90) {
  const now = Date.now();
  const rec = VOICE_RATE_LIMITS.get(clientIp) || { count: 0, resetAt: now + 60000 };
  if (now > rec.resetAt) {
    rec.count = 0;
    rec.resetAt = now + 60000;
  }
  rec.count++;
  VOICE_RATE_LIMITS.set(clientIp, rec);
  if (VOICE_RATE_LIMITS.size > 1000) {
    for (const [k, v] of VOICE_RATE_LIMITS.entries()) {
      if (now > v.resetAt) VOICE_RATE_LIMITS.delete(k);
      if (VOICE_RATE_LIMITS.size <= 800) break;
    }
  }
  return rec.count <= maxReq;
}

export async function handleVoiceStudioRoutes(ctx) {
  const { req, res, rawUrl, cleanUrl, readJsonBody, getTrustedClientIp } = ctx;

  if (cleanUrl === '/api/tts' && (req.method === 'GET' || req.method === 'POST')) {
    try {
      const clientIp = typeof getTrustedClientIp === 'function' ? getTrustedClientIp(req) : '127.0.0.1';
      if (!checkVoiceRateLimit(`tts:${clientIp}`, 90)) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Too many TTS requests' }));
        return true;
      }
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      if (parsedUrl.searchParams.has('openaiKey') || parsedUrl.searchParams.has('elevenlabsKey')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'API keys must not be passed in URL query parameters. Use POST body or headers.' }));
        return true;
      }
      const postBody = req.method === 'POST' ? ((await readJsonBody(req, 512 * 1024)) || {}) : {};
      const text = String(postBody.text || parsedUrl.searchParams.get('text') || 'Xin chào').trim().slice(0, 5000);
      const lang = String(postBody.lang || parsedUrl.searchParams.get('lang') || 'vi');
      const reqVoice = _sanitizeEdgeVoiceName(postBody.voice || parsedUrl.searchParams.get('voice') || '', '');
      const preferredEngine = String(postBody.preferredEngine || parsedUrl.searchParams.get('preferredEngine') || '').trim();
      const langMeta = _resolveTtsLanguageMeta(lang, reqVoice);
      const voice = reqVoice || langMeta.defaultVoice;
      const ratePct = _normalizeEdgeProsodyParam(postBody.rate || parsedUrl.searchParams.get('rate') || '+0%', '%', -50, 80);
      const pitchHz = _normalizeEdgeProsodyParam(postBody.pitch || parsedUrl.searchParams.get('pitch') || '+0Hz', 'Hz', -65, 65);
      const openaiKey = String(postBody.openaiKey || req.headers['x-openai-api-key'] || '').trim();
      const openaiVoice = String(postBody.openaiVoice || parsedUrl.searchParams.get('openaiVoice') || 'onyx').trim();
      const openaiSpeed = Number(postBody.speed || parsedUrl.searchParams.get('speed') || 1.0);
      const elevenlabsKey = String(postBody.elevenlabsKey || req.headers['xi-api-key'] || '').trim();
      const elevenlabsVoiceId = String(postBody.elevenlabsVoiceId || parsedUrl.searchParams.get('elevenlabsVoiceId') || '21m00Tcm4TlvDq8ikWAM').trim();
      const strictByok = Boolean(postBody.strictByok);

      let mp3Buffer = null;
      let engineUsed = 'edge-neural';
      let byokWarning = '';

      if (elevenlabsKey.length > 10 && preferredEngine !== 'google-neural-dsp' && !CIRCUIT_BREAKERS.elevenlabs.isOpen()) {
        try {
          mp3Buffer = await fetchElevenLabsSpeech(elevenlabsKey, text, elevenlabsVoiceId);
          engineUsed = 'elevenlabs-studio';
          CIRCUIT_BREAKERS.elevenlabs.recordSuccess();
        } catch (elErr) {
          CIRCUIT_BREAKERS.elevenlabs.recordFailure();
          byokWarning = String(elErr?.message || elErr);
          if (strictByok) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: `ElevenLabs BYOK thất bại: ${byokWarning}` }));
            return true;
          }
          mp3Buffer = null;
        }
      }

      if (!mp3Buffer && openaiKey && openaiKey.startsWith('sk-') && preferredEngine !== 'google-neural-dsp') {
        try {
          mp3Buffer = await fetchOpenAiSpeech(openaiKey, text, openaiVoice, openaiSpeed);
          engineUsed = 'openai-studio-hd';
        } catch (oaiErr) {
          byokWarning = String(oaiErr?.message || oaiErr);
          if (strictByok) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: `OpenAI TTS BYOK thất bại: ${byokWarning}` }));
            return true;
          }
          mp3Buffer = null;
        }
      }

      if (!mp3Buffer && preferredEngine !== 'google-neural-dsp') {
        const edgeStartMs = Date.now();
        try {
          mp3Buffer = await synthesizeEdgeNeuralTts(text, voice, ratePct, pitchHz);
          if (mp3Buffer && mp3Buffer.length > 256) {
            engineUsed = 'edge-neural';
          } else {
            mp3Buffer = null;
          }
        } catch {
          mp3Buffer = null;
        }
        if (!mp3Buffer && Date.now() - edgeStartMs < 2500) {
          await new Promise((r) => setTimeout(r, 150));
          try {
            mp3Buffer = await synthesizeEdgeNeuralTts(text, voice, ratePct, pitchHz);
            if (mp3Buffer && mp3Buffer.length > 256) {
              engineUsed = 'edge-neural';
            } else {
              mp3Buffer = null;
            }
          } catch {
            mp3Buffer = null;
          }
        }
      }

      if (!mp3Buffer) {
        engineUsed = 'google-neural-dsp';
        mp3Buffer = await fetchGoogleNeuralTtsMp3(text, langMeta.code);
      }

      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': mp3Buffer.length,
        'X-TTS-Engine': engineUsed,
        'X-TTS-Voice': voice,
        'X-TTS-Pitch': pitchHz,
        'X-TTS-Rate': ratePct,
        ...(byokWarning ? { 'X-TTS-Fallback-Reason': byokWarning.replace(/[\r\n]+/g, ' ').slice(0, 140) } : {}),
        'Cache-Control': 'public, max-age=3600',
      });
      res.end(mp3Buffer);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'TTS synthesis failed', details: String(err) }));
    }
    return true;
  }

  if (cleanUrl === '/api/voicestudio/health' || cleanUrl === '/api/voicestudio/v1/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        status: 'ok',
        service: 'synapes-voicestudio-neural-engine',
        version: '2.5.0',
        engines: [
          'edge-neural-24khz',
          'google-neural-dsp',
          'openai-studio-hd',
          'elevenlabs-multilingual-v2',
          'wsola-vocal-tract-dsp',
        ],
      })
    );
    return true;
  }

  if (cleanUrl === '/api/voicestudio/translate-dub' && req.method === 'POST') {
    try {
      const clientIp = typeof getTrustedClientIp === 'function' ? getTrustedClientIp(req) : '127.0.0.1';
      if (!checkVoiceRateLimit(`dub:${clientIp}`, 60)) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Too many translation requests' }));
        return true;
      }
      const body = await readJsonBody(req);
      const lines = Array.isArray(body?.lines)
        ? body.lines.slice(0, 50).map((l) => String(l || '').trim().slice(0, 2000))
        : [];
      const targetLang = String(body?.targetLang || 'en').trim().toLowerCase();

      if (lines.length === 0) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, engine: 'empty', translatedLines: [] }));
        return true;
      }

      if (targetLang === 'vi') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, engine: 'native-vi', translatedLines: lines }));
        return true;
      }

      // Translate each line using Google GTX Neural Machine Translation
      const translateSingleLine = async (text) => {
        if (!text) return '';
        try {
          const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
            targetLang
          )}&dt=t&q=${encodeURIComponent(text)}`;
          const resp = await fetch(gtxUrl, {
            signal: AbortSignal.timeout(10000),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
            },
          });
          if (resp.ok) {
            const data = await resp.json();
            if (Array.isArray(data?.[0])) {
              const joined = data[0]
                .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
                .join('')
                .trim();
              if (joined) return joined;
            }
          }
        } catch {
          // fallback below
        }
        return text;
      };

      // Translate in bounded batches of 5 to avoid triggering Google GTX 429 throttling on long scripts
      const translatedLines = new Array(lines.length);
      const BATCH_SIZE = 5;
      for (let i = 0; i < lines.length; i += BATCH_SIZE) {
        const slice = lines.slice(i, i + BATCH_SIZE);
        const batchOut = await Promise.all(slice.map((line) => translateSingleLine(line)));
        for (let j = 0; j < batchOut.length; j++) {
          translatedLines[i + j] = batchOut[j];
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          engine: 'google-neural-mt',
          targetLang,
          translatedLines,
        })
      );
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String(err) }));
    }
    return true;
  }

  if (cleanUrl === '/api/voicestudio/design-analyze' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const prompt = String(body?.prompt || '').toLowerCase();
      const genderRaw = String(body?.gender || 'Nam');
      const promptWithoutRegions = prompt.replace(/miền\s+nam|nam\s+bộ|việt\s+nam/g, ' ');
      const hasFemaleCue = /(?:^|[\s,.;:!?()'"-])(nữ|cô|chị|em gái|female)(?=$|[\s,.;:!?()'"-])/.test(promptWithoutRegions);
      const hasMaleCue = /(?:^|[\s,.;:!?()'"-])(nam|thanh niên|con trai|boy|male)(?=$|[\s,.;:!?()'"-])/.test(promptWithoutRegions);
      const inferredFemale = hasFemaleCue && !hasMaleCue;
      const gender = inferredFemale ? 'Nữ' : hasMaleCue ? 'Nam' : genderRaw;
      const isSouth = /miền nam|sài gòn|nam bộ|tphcm|hcm|southern/.test(prompt);
      const isCentral = /miền trung|huế|đà nẵng/.test(prompt);
      const isTeenYoung = /17|18|19|20|trẻ|thanh niên|học sinh|sinh viên|teen|youth/.test(prompt) || body?.age === '18-25';
      const age = isTeenYoung ? '18-25' : String(body?.age || '26-45');
      const emotion = String(body?.emotion || '').toLowerCase();

      let pitch = gender === 'Nữ' ? 1.05 : gender === 'Trung tính' ? 0.99 : 0.94;
      let rate = 1.0;
      let warmthDb = gender === 'Nam' ? 3.2 : 2.0;
      let midGainDb = 3.2;
      let highGainDb = 2.4;

      if (age === '18-25') {
        pitch += isSouth ? 0.09 : 0.07;
        rate += 0.06;
        warmthDb = Math.max(0.5, warmthDb - 1.5);
        highGainDb += 1.2;
      } else if (age === '46+') {
        pitch -= 0.06;
        rate -= 0.05;
        warmthDb += 2.0;
      }

      if (isSouth && gender === 'Nam') {
        pitch += 0.02;
        rate = Math.max(rate, 1.05);
        midGainDb = Math.min(5.0, midGainDb + 1.1);
      }

      if (/trầm|ấm|uy lực|baritone|deep|bass|tài liệu/.test(prompt + ' ' + emotion)) {
        pitch -= 0.04;
        warmthDb = Math.min(6.0, warmthDb + 1.5);
      }
      if (/cao|sáng|trong trẻo|soprano|bright|clear|tươi/.test(prompt + ' ' + emotion)) {
        pitch += 0.05;
        highGainDb = Math.min(5.0, highGainDb + 1.4);
      }
      if (/nhanh|sôi nổi|năng lượng|hào hứng|review|tiktok|viral/.test(prompt + ' ' + emotion)) {
        rate = Math.min(1.22, rate + 0.07);
        midGainDb = Math.min(5.0, midGainDb + 1.0);
      }
      if (/chậm|điềm tĩnh|kể chuyện|thư giãn|audiobook|truyền cảm/.test(prompt + ' ' + emotion)) {
        rate = Math.max(0.86, rate - 0.05);
      }

      pitch = Number(Math.max(0.75, Math.min(1.3, pitch)).toFixed(2));
      rate = Number(Math.max(0.8, Math.min(1.3, rate)).toFixed(2));
      warmthDb = Number(Math.max(-2, Math.min(6, warmthDb)).toFixed(1));

      const recommendedVoiceId =
        gender === 'Nữ'
          ? isSouth || age === '18-25'
            ? 'vi-sg-female-1'
            : 'vi-hn-female-1'
          : isSouth
            ? 'vi-sg-male-1'
            : isCentral
              ? 'vi-dn-male-1'
              : age === '46+'
                ? 'vi-doc-quoc-bao'
                : 'vi-hn-male-1';

      const regionLabel = isSouth ? 'Miền Nam' : isCentral ? 'Miền Trung' : 'Miền Bắc / Trung tính';

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          analysisMode: 'rule_based_heuristic',
          gender,
          age,
          inferredGender: gender,
          inferredAgeGroup: age,
          inferredRegion: regionLabel,
          pitch,
          rate,
          warmthDb,
          midGainDb: Number(midGainDb.toFixed(1)),
          highGainDb: Number(highGainDb.toFixed(1)),
          recommendedVoiceId,
          acousticSummary: `${gender} • ${regionLabel} • Nhóm tuổi ${age} • F0 Ratio ${pitch}x • Tempo ${rate}x • LowShelf +${warmthDb}dB • Presence +${midGainDb.toFixed(1)}dB`,
        })
      );
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String(err) }));
    }
    return true;
  }

  return false;
}
