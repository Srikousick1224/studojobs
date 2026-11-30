// Draws the StudoJob app icons (the same shapes as src/components/ui/Logo.tsx) into public/icons/*.png.
// Pure Node (zlib only), no new package. Run: node scripts/dev/make-pwa-icons.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BRAND = [0x6d, 0x4a, 0xff], WHITE = [255, 255, 255], MINT = [0x3e, 0xe0, 0xb3];

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const inRoundRect = (x, y, w, r) => { const cx = Math.min(Math.max(x, r), w - r), cy = Math.min(Math.max(y, r), w - r); return x >= 0 && y >= 0 && x <= w && y <= w && Math.hypot(x - cx, y - cy) <= r; };

/** Colour at a point of the 32x32 logo, or null for transparent. `full` = square background (maskable / Apple). */
function logoAt(x, y, full) {
  if (Math.hypot(x - 16, y - 24) <= 2) return MINT;
  if (Math.min(segDist(x, y, 9, 20.5, 16, 11), segDist(x, y, 16, 11, 23, 20.5)) <= 1.5) return WHITE;
  return full || inRoundRect(x, y, 32, 10) ? BRAND : null;
}

/** `scale` < 1 shrinks the logo into the maskable "safe zone"; 4x4 samples per pixel smooth the edges. */
export function drawIcon(size, { full = false, scale = 1 } = {}) {
  const out = Buffer.alloc(size * size * 4);
  const S = 4;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const u = ((px + (sx + 0.5) / S) / size - 0.5) / scale * 32 + 16, v = ((py + (sy + 0.5) / S) / size - 0.5) / scale * 32 + 16;
      const inside = u >= 0 && v >= 0 && u <= 32 && v <= 32;
      const c = inside ? logoAt(u, v, full) : full ? BRAND : null;
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const i = (py * size + px) * 4;
    if (a) { out[i] = Math.round(r / a); out[i + 1] = Math.round(g / a); out[i + 2] = Math.round(b / a); }
    out[i + 3] = Math.round((255 * a) / (S * S));
  }
  return encodePng(size, out);
}

export const ICONS = [
  { file: "icon-192.png", size: 192, opts: {} },
  { file: "icon-512.png", size: 512, opts: {} },
  { file: "icon-maskable-512.png", size: 512, opts: { full: true, scale: 0.7 } },
  { file: "apple-touch-icon.png", size: 180, opts: { full: true, scale: 0.8 } },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.join(ROOT, "public", "icons");
  fs.mkdirSync(dir, { recursive: true });
  for (const i of ICONS) { fs.writeFileSync(path.join(dir, i.file), drawIcon(i.size, i.opts)); console.log("wrote", i.file); }
}
