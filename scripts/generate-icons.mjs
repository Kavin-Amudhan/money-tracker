import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');

// Standard CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoBmpFrame(width, height, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8); // XOR + AND mask
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(width * height * 4, 20);

  const xorPixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y; // bottom-up
    for (let x = 0; x < width; x++) {
      const srcIdx = (srcY * width + x) * 4;
      const dstIdx = (y * width + x) * 4;
      xorPixels[dstIdx] = rgba[srcIdx + 2]; // B
      xorPixels[dstIdx + 1] = rgba[srcIdx + 1]; // G
      xorPixels[dstIdx + 2] = rgba[srcIdx]; // R
      xorPixels[dstIdx + 3] = rgba[srcIdx + 3]; // A
    }
  }

  const andRowBytes = Math.ceil(width / 32) * 4;
  const andMask = Buffer.alloc(andRowBytes * height, 0);
  return Buffer.concat([header, xorPixels, andMask]);
}

function encodeIco(frames) {
  const dir = Buffer.alloc(6 + frames.length * 16);
  dir.writeUInt16LE(0, 0); // reserved
  dir.writeUInt16LE(1, 2); // type 1 = ICO
  dir.writeUInt16LE(frames.length, 4);

  let offset = dir.length;
  for (let i = 0; i < frames.length; i++) {
    const { size, payload } = frames[i];
    const entryOff = 6 + i * 16;
    dir[entryOff] = size >= 256 ? 0 : size;
    dir[entryOff + 1] = size >= 256 ? 0 : size;
    dir[entryOff + 2] = 0;
    dir[entryOff + 3] = 0;
    dir.writeUInt16LE(1, entryOff + 4); // planes
    dir.writeUInt16LE(32, entryOff + 6); // bpp
    dir.writeUInt32LE(payload.length, entryOff + 8);
    dir.writeUInt32LE(offset, entryOff + 12);
    offset += payload.length;
  }

  return Buffer.concat([dir, ...frames.map((f) => f.payload)]);
}

// Signed distance to a rounded box centered at (0.5, 0.5)
function sdRoundedBox(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px - 0.5) - halfW + radius;
  const qy = Math.abs(py - 0.5) - halfH + radius;
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - radius;
}

// Distance from point (px, py) to segment (ax, ay)-(bx, by)
function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq)) : 0;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function blendPixel(dst, idx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = Math.min(1, a);
  const invA = 1 - srcA;
  const prevA = dst[idx + 3] / 255;
  const outA = srcA + prevA * invA;
  if (outA <= 0) return;
  dst[idx] = clampByte((r * srcA + dst[idx] * prevA * invA) / outA);
  dst[idx + 1] = clampByte((g * srcA + dst[idx + 1] * prevA * invA) / outA);
  dst[idx + 2] = clampByte((b * srcA + dst[idx + 2] * prevA * invA) / outA);
  dst[idx + 3] = clampByte(outA * 255);
}

// Render crisp supersampled Linear-style dark obsidian + emerald Rupee icon
function renderCashTrackIcon(size) {
  const rgba = Buffer.alloc(size * size * 4, 0);
  const ss = size <= 32 ? 4 : 2; // supersampling grid per pixel
  const aa = 1.2 / size;

  // Rupee geometry in normalized [0..1] coordinates
  const leftX = 0.34;
  const rightX = 0.67;
  const topY = 0.27;
  const midY = 0.42;
  const curveRightX = 0.56;
  const bowBottomY = 0.56;
  const footX = 0.59;
  const footY = 0.76;
  const strokeHalf = size <= 24 ? 0.046 : 0.038;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;

          const boxDist = sdRoundedBox(u, v, 0.45, 0.45, 0.115);
          if (boxDist > aa) continue;
          const boxAlpha = Math.max(0, Math.min(1, 0.5 - boxDist / aa));

          // Dark obsidian gradient (#141418 top -> #09090b bottom) + subtle emerald glow near center
          const glow = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.46) / 0.48);
          let r = 18 - v * 9 + glow * 8;
          let g = 19 - v * 10 + glow * 26;
          let b = 23 - v * 12 + glow * 16;

          // Subtle crisp hairline inner border (#27272a -> emerald tint at top)
          if (boxDist > -0.028) {
            const borderMix = Math.max(0, Math.min(1, (boxDist + 0.028) / 0.015));
            const br = 44 + (1 - v) * 14;
            const bg = 46 + (1 - v) * 24;
            const bb = 52 + (1 - v) * 16;
            r = r * (1 - borderMix) + br * borderMix;
            g = g * (1 - borderMix) + bg * borderMix;
            b = b * (1 - borderMix) + bb * borderMix;
          }

          // Rupee symbol SDF:
          // 1. Top bar
          let dRupee = distToSegment(u, v, leftX, topY, rightX, topY);
          // 2. Middle bar
          dRupee = Math.min(dRupee, distToSegment(u, v, leftX, midY, rightX, midY));
          // 3. Curved neck / bowl on right: piecewise smooth arc from (0.47, topY) through (curveRightX, 0.36) -> (curveRightX, 0.48) -> (leftX, bowBottomY)
          dRupee = Math.min(dRupee, distToSegment(u, v, 0.45, topY, 0.545, 0.32));
          dRupee = Math.min(dRupee, distToSegment(u, v, 0.545, 0.32, curveRightX, 0.415));
          dRupee = Math.min(dRupee, distToSegment(u, v, curveRightX, 0.415, 0.535, 0.505));
          dRupee = Math.min(dRupee, distToSegment(u, v, 0.535, 0.505, leftX, bowBottomY));
          // 4. Diagonal tail from (leftX, bowBottomY) to (footX, footY)
          dRupee = Math.min(dRupee, distToSegment(u, v, leftX, bowBottomY, footX, footY));

          const rupeeCoverage = Math.max(
            0,
            Math.min(1, (strokeHalf - dRupee) / (aa * 0.8) + 0.5)
          );

          if (rupeeCoverage > 0) {
            // Emerald gradient (#34d399 top -> #10b981 bottom)
            const tGrad = Math.max(0, Math.min(1, (v - topY) / (footY - topY)));
            const er = 52 * (1 - tGrad) + 16 * tGrad;
            const eg = 211 * (1 - tGrad) + 185 * tGrad;
            const eb = 153 * (1 - tGrad) + 129 * tGrad;
            r = r * (1 - rupeeCoverage) + er * rupeeCoverage;
            g = g * (1 - rupeeCoverage) + eg * rupeeCoverage;
            b = b * (1 - rupeeCoverage) + eb * rupeeCoverage;
          }

          accR += r * boxAlpha;
          accG += g * boxAlpha;
          accB += b * boxAlpha;
          accA += boxAlpha;
        }
      }

      const samples = ss * ss;
      const finalAlpha = accA / samples;
      if (finalAlpha > 0) {
        const idx = (y * size + x) * 4;
        blendPixel(
          rgba,
          idx,
          accR / accA,
          accG / accA,
          accB / accA,
          finalAlpha
        );
      }
    }
  }

  return rgba;
}

fs.mkdirSync(assetsDir, { recursive: true });

const rgba256 = renderCashTrackIcon(256);
const png256 = encodePng(256, 256, rgba256);
const pngPath = path.join(assetsDir, 'cashtrack.png');
fs.writeFileSync(pngPath, png256);

const icoSizes = [256, 64, 32, 16];
const icoFrames = icoSizes.map((size) => {
  if (size === 256) {
    return { size, payload: png256 };
  }
  const rgba = renderCashTrackIcon(size);
  return { size, payload: encodeIcoBmpFrame(size, size, rgba) };
});

const icoPath = path.join(assetsDir, 'cashtrack.ico');
fs.writeFileSync(icoPath, encodeIco(icoFrames));

console.log(`Generated ${pngPath} (${png256.length} bytes)`);
console.log(`Generated ${icoPath} (${fs.statSync(icoPath).size} bytes)`);
