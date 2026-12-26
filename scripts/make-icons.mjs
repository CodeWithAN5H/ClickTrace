// Generates the ClickTrace PNG icons and Windows .ico from a tiny dependency-free rasterizer.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
const icoDir = resolve(__dirname, '../installer/assets');
mkdirSync(outDir, { recursive: true });
mkdirSync(icoDir, { recursive: true });

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function bmpIconImage(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // BITMAPINFOHEADER size
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // XOR + AND mask height
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(size * size * 4, 20);

  const xor = Buffer.alloc(size * size * 4);
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size, 0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      xor[dst] = rgba[src + 2];
      xor[dst + 1] = rgba[src + 1];
      xor[dst + 2] = rgba[src];
      xor[dst + 3] = rgba[src + 3];
      if (rgba[src + 3] === 0) {
        mask[y * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return Buffer.concat([header, xor, mask]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const directory = [];
  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    offset += entry.data.length;
    directory.push(dir);
  }
  return Buffer.concat([header, ...directory, ...entries.map((e) => e.data)]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function insideRoundedRect(u, v, inset, radius) {
  const min = inset;
  const max = 1 - inset;
  if (u < min || u > max || v < min || v > max) return false;
  const r = radius;
  const cx = u < min + r ? min + r : u > max - r ? max - r : u;
  const cy = v < min + r ? min + r : v > max - r ? max - r : v;
  const dx = u - cx;
  const dy = v - cy;
  return dx * dx + dy * dy <= r * r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy || 1;
  const t = clamp01((wx * vx + wy * vy) / len2);
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return Math.hypot(px - cx, py - cy);
}

function over(base, color, alpha) {
  if (alpha <= 0) return base;
  return [
    base[0] * (1 - alpha) + color[0] * alpha,
    base[1] * (1 - alpha) + color[1] * alpha,
    base[2] * (1 - alpha) + color[2] * alpha,
    base[3] <= 0 ? alpha : base[3] + alpha * (1 - base[3]),
  ];
}

const A = { x: 0.29, y: 0.69 };
const B = { x: 0.5, y: 0.35 };
const C = { x: 0.73, y: 0.6 };
const MINT = [140, 224, 200];
const AMBER = [240, 179, 94];
const PALE = [222, 255, 244];

function shade(u, v) {
  const dark = [9, 11, 14];
  const light = [20, 25, 30];
  let col = [
    light[0] + (dark[0] - light[0]) * v,
    light[1] + (dark[1] - light[1]) * v,
    light[2] + (dark[2] - light[2]) * v,
    0,
  ];
  if (!insideRoundedRect(u, v, 0.03, 0.21)) return [0, 0, 0, 0];
  col[3] = 1;
  // Border highlight.
  if (!insideRoundedRect(u, v, 0.045, 0.2)) {
    col = over(col, [255, 255, 255], 0.1);
  }
  // Connector lines.
  const lineWidth = 0.052;
  if (distToSegment(u, v, A.x, A.y, B.x, B.y) < lineWidth) col = over(col, MINT, 0.88);
  if (distToSegment(u, v, B.x, B.y, C.x, C.y) < lineWidth) col = over(col, MINT, 0.88);
  // Nodes.
  const r = 0.095;
  if (Math.hypot(u - A.x, v - A.y) < r) col = over(col, AMBER, 1);
  if (Math.hypot(u - B.x, v - B.y) < r) col = over(col, MINT, 1);
  if (Math.hypot(u - C.x, v - C.y) < r) col = over(col, PALE, 1);
  return col;
}

function renderPixels(size) {
  const SS = 4;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          const c = shade(u, v);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const i = (y * size + x) * 4;
      if (alpha > 0) {
        out[i] = Math.round(clamp01(r / a / 255) * 255);
        out[i + 1] = Math.round(clamp01(g / a / 255) * 255);
        out[i + 2] = Math.round(clamp01(b / a / 255) * 255);
        out[i + 3] = Math.round(clamp01(alpha) * 255);
      }
    }
  }
  return out;
}

for (const size of [16, 32, 48, 128]) {
  const rgba = renderPixels(size);
  const png = encodePng(size, size, rgba);
  const file = resolve(outDir, `icon${size}.png`);
  writeFileSync(file, png);
  console.log(`wrote ${file} (${png.length} bytes)`);
}

// NSIS accepts 16, 32 and 48 pixel icon entries (classic 32-bit BMP entries).
const icoSizes = [16, 32, 48];
const ico = encodeIco(
  icoSizes.map((size) => ({ size, data: bmpIconImage(size, renderPixels(size)) })),
);
const icoFile = resolve(icoDir, 'clicktrace.ico');
writeFileSync(icoFile, ico);
console.log(`wrote ${icoFile} (${ico.length} bytes, sizes ${icoSizes.join(', ')})`);
