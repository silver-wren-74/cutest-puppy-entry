// Draw the Cutest Puppy — entry program (program/v1).
// Draws ONE puppy image entirely with code to /output/entry.png.
// No assets, no network: a tiny software rasterizer (2x supersampled)
// plus a hand-rolled PNG encoder (zlib via node:zlib, CRC32 by hand).
// Gate: PNG or JPEG, <= 1 MiB, <= 1024x1024.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor
const SW = W * SS;
const SH = H * SS;

// Float RGB buffer, values 0..255.
const buf = new Float32Array(SW * SH * 3);

type RGB = [number, number, number];

function idx(x: number, y: number): number {
  return (y * SW + x) * 3;
}

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= SW || y >= SH || a <= 0) return;
  const i = idx(x, y);
  const inv = 1 - a;
  buf[i] = buf[i] * inv + c[0] * a;
  buf[i + 1] = buf[i + 1] * inv + c[1] * a;
  buf[i + 2] = buf[i + 2] * inv + c[2] * a;
}

// ---- background: warm vertical gradient + soft glow + faint dots ----
const BG_TOP: RGB = [255, 243, 224];
const BG_BOT: RGB = [255, 214, 158];
for (let y = 0; y < SH; y++) {
  const t = y / (SH - 1);
  const r = BG_TOP[0] + (BG_BOT[0] - BG_TOP[0]) * t;
  const g = BG_TOP[1] + (BG_BOT[1] - BG_TOP[1]) * t;
  const b = BG_TOP[2] + (BG_BOT[2] - BG_TOP[2]) * t;
  for (let x = 0; x < SW; x++) blend(x, y, [r, g, b], 1);
}

// soft sun glow, top-left
for (let y = 0; y < SH; y++) {
  for (let x = 0; x < SW; x++) {
    const dx = (x - 300 * SS) / (700 * SS);
    const dy = (y - 260 * SS) / (700 * SS);
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) blend(x, y, [255, 255, 240], 0.25 * (1 - d) * (1 - d));
  }
}

// faint polka dots
const DOT: RGB = [255, 255, 255];
const dots: Array<[number, number, number]> = [
  [120, 180, 26], [880, 150, 30], [940, 700, 22], [90, 760, 28],
  [830, 880, 26], [170, 920, 20], [700, 90, 18], [420, 120, 16],
];
for (const [cx, cy, r] of dots) {
  for (let y = Math.floor((cy - r) * SS); y <= Math.ceil((cy + r) * SS); y++) {
    for (let x = Math.floor((cx - r) * SS); x <= Math.ceil((cx + r) * SS); x++) {
      const dx = (x - cx * SS) / (r * SS);
      const dy = (y - cy * SS) / (r * SS);
      if (dx * dx + dy * dy <= 1) blend(x, y, DOT, 0.35);
    }
  }
}

// ---- shape helpers (all coords in 1024-space, scaled by SS) ----
function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.floor((cx - rx) * SS);
  const x1 = Math.ceil((cx + rx) * SS);
  const y0 = Math.floor((cy - ry) * SS);
  const y1 = Math.ceil((cy + ry) * SS);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx * SS) / (rx * SS);
      const dy = (y + 0.5 - cy * SS) / (ry * SS);
      if (dx * dx + dy * dy <= 1) blend(x, y, c, a);
    }
  }
}

function fillEllipseRot(cx: number, cy: number, rx: number, ry: number, angDeg: number, c: RGB, a = 1): void {
  const ang = (angDeg * Math.PI) / 180;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const ex = Math.cos(t) * rx;
    const ey = Math.sin(t) * ry;
    pts.push([cx + ex * ca - ey * sa, cy + ex * sa + ey * ca]);
  }
  fillPolygon(pts, c, a);
}

function fillPolygon(pts: Array<[number, number]>, c: RGB, a = 1): void {
  // scanline fill in supersampled space
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let yy = Math.floor(minY * SS); yy <= Math.ceil(maxY * SS); yy++) {
    const y = (yy + 0.5) / SS;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.floor(xs[k] * SS);
      const xb = Math.ceil(xs[k + 1] * SS);
      for (let x = xa; x <= xb; x++) blend(x, yy, c, a);
    }
  }
}

function strokePolyline(pts: Array<[number, number]>, width: number, c: RGB, a = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.ceil(len * SS * 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      fillEllipse(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, width / 2, width / 2, c, a);
    }
  }
}

function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, n = 24): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
  }
  return pts;
}

// ---- palette ----
const FUR: RGB = [247, 200, 115]; // golden puppy
const FUR_LIGHT: RGB = [253, 235, 200];
const EAR: RGB = [198, 132, 68];
const EAR_IN: RGB = [232, 168, 124];
const DARK: RGB = [58, 36, 21];
const NOSE: RGB = [46, 31, 26];
const TONGUE: RGB = [244, 154, 193];
const BLUSH: RGB = [255, 179, 167];
const BOW: RGB = [232, 93, 117];
const WHITE: RGB = [255, 255, 255];

// ---- puppy ----
// floppy ears (behind head)
fillEllipseRot(252, 500, 92, 215, 18, EAR);
fillEllipseRot(772, 500, 92, 215, -18, EAR);
fillEllipseRot(258, 520, 55, 165, 18, EAR_IN);
fillEllipseRot(766, 520, 55, 165, -18, EAR_IN);

// head
fillEllipse(512, 520, 300, 282, FUR);
// forehead tuft
fillPolygon([[470, 252], [492, 196], [512, 248]], FUR);
fillPolygon([[512, 248], [536, 192], [556, 252]], FUR);
// lighter muzzle + forehead patch
fillEllipse(512, 648, 172, 112, FUR_LIGHT);
fillEllipse(512, 330, 150, 90, FUR_LIGHT, 0.55);

// blush
fillEllipse(330, 622, 46, 28, BLUSH, 0.55);
fillEllipse(694, 622, 46, 28, BLUSH, 0.55);

// eyes: big, glossy, with double catchlights
for (const ex of [400, 624]) {
  fillEllipse(ex, 498, 64, 70, DARK);
  fillEllipse(ex, 500, 52, 58, [32, 20, 12]);
  fillEllipse(ex - 20, 474, 20, 22, WHITE);
  fillEllipse(ex + 18, 522, 8, 9, WHITE, 0.9);
  // upper eyelid shading arc
  strokePolyline(arcPoints(ex, 498, 66, Math.PI * 1.15, Math.PI * 1.85, 20), 7, [190, 130, 70], 0.8);
}
// eyebrows (small happy arcs)
strokePolyline(arcPoints(400, 408, 34, Math.PI * 1.2, Math.PI * 1.8, 12), 9, [170, 110, 55]);
strokePolyline(arcPoints(624, 408, 34, Math.PI * 1.2, Math.PI * 1.8, 12), 9, [170, 110, 55]);

// nose
fillEllipse(512, 598, 56, 38, NOSE);
fillEllipse(494, 588, 14, 9, WHITE, 0.35);
// mouth: two curves from nose
strokePolyline(arcPoints(470, 632, 42, Math.PI * 0.15, Math.PI * 0.85, 16), 7, DARK);
strokePolyline(arcPoints(554, 632, 42, Math.PI * 0.15, Math.PI * 0.85, 16), 7, DARK);
// tongue peeking out
fillEllipse(512, 692, 44, 52, TONGUE);
strokePolyline([[512, 660], [512, 724]], 5, [214, 110, 150]);

// front paws tucked under the chin, overlapping the head's bottom edge
fillEllipse(512, 836, 330, 58, [214, 140, 70], 0.14); // soft shadow under chin
for (const px of [378, 646]) {
  fillEllipse(px, 848, 95, 64, FUR);
  fillEllipse(px, 834, 91, 44, FUR_LIGHT);
  for (const tx of [-34, 0, 34]) {
    strokePolyline([[px + tx, 818], [px + tx, 856]], 5, [170, 110, 55], 0.7);
  }
}

// little bow on the right ear
fillPolygon([[742, 296], [676, 252], [676, 340]], BOW);
fillPolygon([[742, 296], [808, 252], [808, 340]], BOW);
fillEllipse(742, 296, 22, 22, [200, 60, 90]);

// sparkles
function sparkle(cx: number, cy: number, r: number, c: RGB, a = 0.9): void {
  fillPolygon(
    [[cx, cy - r], [cx + r * 0.28, cy - r * 0.28], [cx + r, cy], [cx + r * 0.28, cy + r * 0.28],
     [cx, cy + r], [cx - r * 0.28, cy + r * 0.28], [cx - r, cy], [cx - r * 0.28, cy - r * 0.28]],
    c, a,
  );
}
sparkle(150, 320, 22, [255, 240, 170]);
sparkle(872, 330, 18, [255, 240, 170]);
sparkle(905, 560, 14, [255, 255, 255]);
sparkle(118, 560, 14, [255, 255, 255]);

// faint paw-print motifs in the background corners
function pawPrint(cx: number, cy: number, s: number, a: number): void {
  fillEllipse(cx, cy + 8 * s, 16 * s, 12 * s, [255, 255, 255], a);
  fillEllipse(cx - 16 * s, cy - 6 * s, 6 * s, 8 * s, [255, 255, 255], a);
  fillEllipse(cx, cy - 12 * s, 6 * s, 8 * s, [255, 255, 255], a);
  fillEllipse(cx + 16 * s, cy - 6 * s, 6 * s, 8 * s, [255, 255, 255], a);
}
pawPrint(150, 900, 1.1, 0.28);
pawPrint(880, 920, 1.0, 0.25);
pawPrint(920, 130, 0.8, 0.22);

// soft vignette to frame the portrait
for (let y = 0; y < SH; y++) {
  for (let x = 0; x < SW; x++) {
    const dx = (x - SW / 2) / (SW / 2);
    const dy = (y - SH / 2) / (SH / 2);
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.85) blend(x, y, [190, 120, 60], 0.10 * (d - 0.85) / 0.15);
  }
}

// ---- downsample 2x -> 1024x1024 RGBA, encode PNG ----
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = idx(x * SS + dx, y * SS + dy);
        r += buf[i];
        g += buf[i + 1];
        b += buf[i + 2];
      }
    }
    const o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = Math.round(r / (SS * SS));
    raw[o + 1] = Math.round(g / (SS * SS));
    raw[o + 2] = Math.round(b / (SS * SS));
  }
}

const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // color type RGB
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`Wrote /output/entry.png (${png.length} bytes, ${W}x${H})`);
