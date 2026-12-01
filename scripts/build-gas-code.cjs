/**
 * ==============================================================================
 * BUILD SCRIPT: SYNC ASSETS INTO SYNAPES STUDIO GOOGLE APPS SCRIPT (Code.js)
 * Đọc ảnh Con Dấu Đỏ Tròn & VietQR Timo từ `public/` (hoặc Base64 inline nếu có)
 * và cập nhật trực tiếp vào `google-apps-script/Code.js` mà vẫn bảo toàn toàn bộ
 * bản vá bảo mật P0/clasp v6 hiện có trong Code.js.
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function resolveAssetDataUri(tsRelPath, fallbackPublicPath, mimeType, label) {
  const tsPath = path.join(ROOT, tsRelPath);
  if (fs.existsSync(tsPath)) {
    const content = fs.readFileSync(tsPath, 'utf8');
    const inlineMatch = content.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/);
    if (inlineMatch) {
      return inlineMatch[0];
    }
    const pathMatch = content.match(/['"](\/[^'"]+\.(?:png|jpg|jpeg|webp))['"]/i);
    if (pathMatch) {
      const candidate = path.join(ROOT, 'public', pathMatch[1].replace(/^\/+/, ''));
      if (fs.existsSync(candidate)) {
        const b64 = fs.readFileSync(candidate).toString('base64');
        return `data:${mimeType};base64,${b64}`;
      }
    }
  }
  const fallbackAbs = path.join(ROOT, fallbackPublicPath);
  if (fs.existsSync(fallbackAbs)) {
    const b64 = fs.readFileSync(fallbackAbs).toString('base64');
    return `data:${mimeType};base64,${b64}`;
  }
  throw new Error(`Không tìm thấy nguồn ảnh hợp lệ cho ${label} (${tsRelPath} hoặc ${fallbackPublicPath})`);
}

const ROUND_STAMP_BASE64 = resolveAssetDataUri(
  'src/data/stampBase64.ts',
  'public/con_dau_do_tron_ks_nguyen_hoang_thien.png',
  'image/png',
  'ROUND_STAMP_BASE64'
);

const TIMO_QR_CODE_BASE64 = resolveAssetDataUri(
  'src/data/qrCodeBase64.ts',
  'public/qr_code_thanh_toan_timo.jpg',
  'image/jpeg',
  'TIMO_QR_CODE_BASE64'
);

console.log(
  '✅ Đã nạp thành công Con dấu đỏ tròn (' +
    ROUND_STAMP_BASE64.length +
    ' chars) và QR Code Timo (' +
    TIMO_QR_CODE_BASE64.length +
    ' chars)'
);

const gasPath = path.join(ROOT, 'google-apps-script', 'Code.js');
if (!fs.existsSync(gasPath)) {
  throw new Error('Không tìm thấy tệp đích google-apps-script/Code.js');
}

const currentGasCode = fs.readFileSync(gasPath, 'utf8');
const stampDeclRe = /^var ROUND_STAMP_BASE64\s*=\s*"[^"]*";/m;
const qrDeclRe = /^var TIMO_QR_CODE_BASE64\s*=\s*"[^"]*";/m;

if (!stampDeclRe.test(currentGasCode) || !qrDeclRe.test(currentGasCode)) {
  throw new Error('Không tìm thấy khai báo ROUND_STAMP_BASE64 hoặc TIMO_QR_CODE_BASE64 trong google-apps-script/Code.js');
}

const nextGasCode = currentGasCode
  .replace(stampDeclRe, () => `var ROUND_STAMP_BASE64 = "${ROUND_STAMP_BASE64}";`)
  .replace(qrDeclRe, () => `var TIMO_QR_CODE_BASE64 = "${TIMO_QR_CODE_BASE64}";`);

fs.writeFileSync(gasPath, nextGasCode, 'utf8');
console.log('✅ Đã đồng bộ asset Base64 vào google-apps-script/Code.js (bảo toàn 100% logic & bản vá P0): ' + gasPath);
