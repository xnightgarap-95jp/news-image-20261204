// news-image-20261204 v2 — "Friday 4 December 2026, in one image".
// Node 22, standard library only. Draws a 1024x1024 newspaper front page with
// a tiny software rasterizer (own 5x7 bitmap font, own PNG encoder) and writes
// it to $MAKEFUN_OUTPUT_DIR/entry.png (default /output). Deterministic: the
// same bytes on every run, no network, no randomness, no time or date reads.
//
// Every story on the page happened on, or was first reported on, Friday
// 4 December 2026, and every number traces to a source read on 4 Dec 2026:
// the US and Canadian jobs reports (released 4 Dec 08:30 ET), chess game 9
// (played 4 Dec 15:00 CET), the Abu Dhabi Grand Prix practice sessions
// (4 Dec), the Friday fixtures and openings listed in the "also on" column.
// The one number that could NOT be verified from two independent sources —
// the actual BLS payrolls total, claimed by a single obscure site — is NOT
// used: the jobs story is written as the release itself, with the published
// consensus forecasts (~90,000 jobs, 4.1% jobless) labelled as expectations.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const W = 1024;
const H = 1024;

// ---- colours ----
const PAPER: RGB = [246, 241, 231];
const INK: RGB = [20, 20, 20];
const RED: RGB = [176, 42, 30];
const BLUE: RGB = [29, 78, 137];
const GOLD: RGB = [201, 162, 39];
const MUTED: RGB = [107, 101, 90];
const CARD: RGB = [255, 255, 255];
const SKY: RGB = [214, 232, 240];
const GREEN: RGB = [46, 125, 50];
const CREAM2: RGB = [238, 231, 214];

type RGB = [number, number, number];

// ---- CRC32 (PNG chunks) ----
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

// Encode an RGB buffer (W x H x 3) as a PNG with filter 0 on every scanline.
function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- canvas ----
class Canvas {
  buf: Uint8Array;
  clip: { x: number; y: number; w: number; h: number } | null = null;
  constructor() {
    this.buf = new Uint8Array(W * H * 3);
  }
  set(x: number, y: number, c: RGB): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
    if (this.clip && (xi < this.clip.x || yi < this.clip.y || xi >= this.clip.x + this.clip.w || yi >= this.clip.y + this.clip.h)) return;
    const i = (yi * W + xi) * 3;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
  }
  fill(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(W, x + w);
    const y1 = Math.min(H, y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c);
    }
  }
  // 1px outline rect
  frame(x: number, y: number, w: number, h: number, c: RGB): void {
    this.fill(x, y, w, 1, c);
    this.fill(x, y + h - 1, w, 1, c);
    this.fill(x, y, 1, h, c);
    this.fill(x + w - 1, y, 1, h, c);
  }
  hline(x: number, y: number, w: number, c: RGB): void {
    this.fill(x, y, w, 1, c);
  }
  vline(x: number, y: number, h: number, c: RGB): void {
    this.fill(x, y, 1, h, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.set(x, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
  disc(cx: number, cy: number, r: number, c: RGB): void {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r) this.set(cx + x, cy + y, c);
      }
    }
  }
  ring(cx: number, cy: number, r: number, c: RGB): void {
    for (let a = 0; a < 360; a += 2) {
      const rad = (a * Math.PI) / 180;
      this.set(Math.round(cx + r * Math.cos(rad)), Math.round(cy + r * Math.sin(rad)), c);
    }
  }
  // Scanline-filled polygon; pts are [x, y] pairs.
  poly(pts: Array<[number, number]>, c: RGB): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
          xs.push(Math.round(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])));
        }
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = xs[k]!; x <= xs[k + 1]!; x++) this.set(x, y, c);
      }
    }
  }
}

// ---- 5x7 bitmap font: each glyph is 7 rows of 5 bits ('#' = on) ----
const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#..##', '#.#.#', '##..#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
};

// lowercase (x-height rows 2-6; ascenders reach row 0, descenders row 6)
const LOWER: Record<string, string[]> = {
  a: ['.....', '.....', '.####.', '....#', '.####.', '#...#', '.####.'],
  b: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'],
  c: ['.....', '.....', '.####.', '#....', '#....', '#....', '.####.'],
  d: ['....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'],
  e: ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.'],
  f: ['..##.', '.#..#', '.#...', '####.', '.#...', '.#...', '.#...'],
  g: ['.....', '.####', '#...#', '#...#', '.####', '....#', '.###.'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  i: ['.....', '..#..', '.....', '.##..', '..#..', '..#..', '.###.'],
  j: ['.....', '..#..', '.....', '..##.', '...#.', '...#.', '.##..'],
  k: ['#....', '#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.'],
  l: ['.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  m: ['.....', '.....', '##.#.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  n: ['.....', '.....', '####.', '#...#', '#...#', '#...#', '#...#'],
  o: ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.'],
  p: ['.....', '.....', '####.', '#...#', '#...#', '####.', '#....'],
  q: ['.....', '.....', '.####', '#...#', '#...#', '.####', '....#'],
  r: ['.....', '.....', '#.##.', '##..#', '#....', '#....', '#....'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
  t: ['.#...', '.#...', '####.', '.#...', '.#...', '.#...', '..##.'],
  u: ['.....', '.....', '#...#', '#...#', '#...#', '#..##', '.##.#'],
  v: ['.....', '.....', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  w: ['.....', '.....', '#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  y: ['.....', '.....', '#...#', '#...#', '.###.', '...#.', '.##..'],
  z: ['.....', '.....', '#####', '...#.', '..#..', '.#...', '#####'],
};

// punctuation
const PUNCT: Record<string, string[]> = {
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.....', '.##..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.#...'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.#.#.', '.....', '.....', '.....', '.....'],
  '(': ['...#.', '..#..', '..#..', '..#..', '..#..', '..#..', '...#.'],
  ')': ['.#...', '..#..', '..#..', '..#..', '..#..', '..#..', '.#...'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '%': ['#...#', '#..#.', '...#.', '..#..', '.#...', '.#..#', '#...#'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '+': ['.....', '..#..', '..#..', '.###.', '..#..', '..#..', '.....'],
  '=': ['.....', '.....', '.###.', '.....', '.###.', '.....', '.....'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  '*': ['.....', '.#.#.', '..#..', '#####', '..#..', '.#.#.', '.....'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  '@': ['.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.###.'],
  '|': ['..#..', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  '\u2022': ['.....', '.....', '..##.', '.####', '..##.', '.....', '.....'], // bullet
};

function glyph(ch: string): string[] {
  if (FONT[ch]) return FONT[ch]!;
  if (LOWER[ch]) return LOWER[ch]!;
  if (PUNCT[ch]) return PUNCT[ch]!;
  return PUNCT[' ']!;
}

// Width of a string at a font scale (1 unit = 1px at scale 1; advance 6).
function textW(s: string, scale: number): number {
  if (s.length === 0) return 0;
  return s.length * 6 * scale - 1 * scale;
}

// Draw text; align 'l' (x = left), 'c' (x = centre), 'r' (x = right).
function text(cv: Canvas, s: string, x: number, y: number, scale: number, c: RGB, align: 'l' | 'c' | 'r' = 'l'): void {
  let x0 = x;
  if (align === 'c') x0 = x - Math.floor(textW(s, scale) / 2);
  if (align === 'r') x0 = x - textW(s, scale);
  for (let i = 0; i < s.length; i++) {
    const g = glyph(s[i]!);
    const gx = x0 + i * 6 * scale;
    for (let row = 0; row < 7; row++) {
      const bits = g[row]!;
      for (let col = 0; col < 5; col++) {
        if (bits[col] === '#') cv.fill(gx + col * scale, y + row * scale, scale, scale, c);
      }
    }
  }
}

// Greedy word wrap into lines no wider than maxW px at the given scale.
function wrap(s: string, maxW: number, scale: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const trial = cur === '' ? w : cur + ' ' + w;
    if (textW(trial, scale) <= maxW || cur === '') {
      cur = trial;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

// Draw wrapped text, return the y just below the last line.
function para(cv: Canvas, s: string, x: number, y: number, maxW: number, scale: number, c: RGB, lh: number): number {
  const lines = wrap(s, maxW, scale);
  for (let i = 0; i < lines.length; i++) text(cv, lines[i]!, x, y + i * lh, scale, c);
  return y + lines.length * lh;
}

// ---- scenes: every scene draws only inside its own (x, y, w, h) box ----
// The canvas clip is set for the box, so a scene can never paint outside it.
function starPts(cx: number, cy: number, r: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const rad = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push([Math.round(cx + rr * Math.cos(rad)), Math.round(cy + rr * Math.sin(rad))]);
  }
  return pts;
}

function ellipsePts(cx: number, cy: number, rx: number, ry: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let a = 0; a < 360; a += 10) {
    const rad = (a * Math.PI) / 180;
    pts.push([Math.round(cx + rx * Math.cos(rad)), Math.round(cy + ry * Math.sin(rad))]);
  }
  return pts;
}

// kind: 'jobs' | 'canada' | 'chess' | 'f1' | 'football' | 'art' | 'dubai' |
//        'big12' | 'marathon' | 'clockenflap' | 'jingle' | 'noah' | 'esop' | 'romania'
function scene(cv: Canvas, kind: string, x: number, y: number, w: number, h: number): void {
  cv.clip = { x, y, w, h };
  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2);
  if (kind === 'jobs') {
    cv.fill(x, y, w, h, SKY);
    const base = y + h - 6;
    const bw = Math.floor(w / 7);
    const gaps = Math.floor(w / 14);
    const heights = [0.95, 0.55, 0.38];
    const cols = [INK, BLUE, GOLD];
    for (let i = 0; i < 3; i++) {
      const bh = Math.floor((h - 14) * heights[i]!);
      cv.fill(x + gaps + i * (bw + gaps), base - bh, bw, bh, cols[i]!);
    }
    cv.fill(x, base, w, 2, INK);
    cv.disc(x + w - 12, y + 10, 7, GOLD);
    cv.ring(x + w - 12, y + 10, 7, INK);
  } else if (kind === 'canada') {
    cv.fill(x, y, w, h, CARD);
    cv.fill(x, y, 6, h, RED);
    cv.fill(x + w - 6, y, 6, h, RED);
    const s = Math.min(w, h) * 0.36;
    const lx = cx;
    const ly = cy - 2;
    const leaf: Array<[number, number]> = [
      [lx, ly - s], [lx + s * 0.18, ly - s * 0.55], [lx + s * 0.55, ly - s * 0.7],
      [lx + s * 0.42, ly - s * 0.3], [lx + s * 0.85, ly - s * 0.28], [lx + s * 0.5, ly + s * 0.05],
      [lx + s * 0.72, ly + s * 0.45], [lx + s * 0.3, ly + s * 0.35], [lx + s * 0.22, ly + s * 0.7],
      [lx, ly + s * 0.42], [lx - s * 0.22, ly + s * 0.7], [lx - s * 0.3, ly + s * 0.35],
      [lx - s * 0.72, ly + s * 0.45], [lx - s * 0.5, ly + s * 0.05], [lx - s * 0.85, ly - s * 0.28],
      [lx - s * 0.42, ly - s * 0.3], [lx - s * 0.55, ly - s * 0.7], [lx - s * 0.18, ly - s * 0.55],
    ];
    cv.poly(leaf.map((p) => [Math.round(p[0]), Math.round(p[1])] as [number, number]), RED);
    cv.fill(Math.round(lx) - 1, Math.round(ly + s * 0.4), 3, Math.round(s * 0.5), RED);
  } else if (kind === 'chess') {
    const sq = Math.floor(Math.min(w, h) / 4);
    const bx = cx - 2 * sq;
    const by = cy - 2 * sq;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        cv.fill(bx + c * sq, by + r * sq, sq, sq, (r + c) % 2 === 0 ? CARD : INK);
      }
    }
    cv.frame(bx, by, sq * 4, sq * 4, INK);
    cv.disc(bx + sq, by + sq, Math.floor(sq * 0.38), CARD);
    cv.ring(bx + sq, by + sq, Math.floor(sq * 0.38), INK);
    cv.disc(bx + 3 * sq, by + 3 * sq, Math.floor(sq * 0.38), RED);
    cv.ring(bx + 3 * sq, by + 3 * sq, Math.floor(sq * 0.38), INK);
    cv.disc(bx + 2 * sq, by + sq, Math.floor(sq * 0.3), BLUE);
    cv.disc(bx + sq, by + 2 * sq, Math.floor(sq * 0.3), GOLD);
  } else if (kind === 'f1') {
    cv.fill(x, y, w, h, SKY);
    const gy = y + h - 8;
    cv.fill(x, gy, w, 2, INK);
    const carY = gy - 16;
    const carX = x + Math.floor(w * 0.08);
    const carW = Math.floor(w * 0.62);
    cv.poly(
      [
        [carX, carY + 10], [carX + 6, carY + 2], [carX + carW * 0.45, carY],
        [carX + carW * 0.62, carY + 4], [carX + carW, carY + 6], [carX + carW, carY + 10],
      ],
      RED,
    );
    cv.fill(carX + Math.floor(carW * 0.3), carY - 4, Math.floor(carW * 0.22), 6, INK);
    cv.disc(carX + Math.floor(carW * 0.2), gy - 2, 7, INK);
    cv.disc(carX + Math.floor(carW * 0.2), gy - 2, 3, CARD);
    cv.disc(carX + Math.floor(carW * 0.82), gy - 2, 7, INK);
    cv.disc(carX + Math.floor(carW * 0.82), gy - 2, 3, CARD);
    const fx = x + w - Math.floor(w * 0.16);
    const fy = y + 4;
    cv.fill(fx, fy, 2, h - 14, INK);
    const fw = Math.floor(w * 0.12);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        cv.fill(fx + 2 + c * Math.floor(fw / 3), fy + r * 6, Math.floor(fw / 3), 6, (r + c) % 2 === 0 ? INK : CARD);
      }
    }
  } else if (kind === 'football') {
    cv.fill(x, y, w, h, [74, 158, 74]);
    cv.fill(x + 3, y + 3, w - 6, h - 6, [96, 178, 96]);
    cv.frame(x + 3, y + 3, w - 6, h - 6, CARD);
    cv.vline(cx, y + 3, h - 6, CARD);
    cv.ring(cx, cy, Math.floor(h * 0.2), CARD);
    cv.disc(cx, cy, Math.floor(h * 0.16), CARD);
    cv.disc(cx, cy, Math.floor(h * 0.16) - 2, INK);
    cv.disc(cx - 2, cy - 2, 2, CARD);
    cv.disc(cx + 3, cy + 2, 2, CARD);
  } else if (kind === 'art') {
    cv.fill(x, y, w, h, CREAM2);
    const ex = x + Math.floor(w * 0.12);
    const ey = y + 4;
    const ew = Math.floor(w * 0.5);
    const eh = Math.floor(h * 0.55);
    cv.line(ex, ey + eh, ex + Math.floor(ew / 2), ey, [120, 72, 20]);
    cv.line(ex + ew, ey + eh, ex + Math.floor(ew / 2), ey, [120, 72, 20]);
    cv.fill(ex + 2, ey + 2, ew - 4, eh - 4, CARD);
    cv.frame(ex + 2, ey + 2, ew - 4, eh - 4, INK);
    cv.disc(ex + Math.floor(ew * 0.3), ey + Math.floor(eh * 0.3), 5, RED);
    cv.disc(ex + Math.floor(ew * 0.65), ey + Math.floor(eh * 0.55), 6, BLUE);
    cv.disc(ex + Math.floor(ew * 0.35), ey + Math.floor(eh * 0.68), 4, GOLD);
    const px = x + Math.floor(w * 0.68);
    const py = y + h - 16;
    cv.poly(ellipsePts(px, py, Math.floor(w * 0.15), 9), [222, 196, 150]);
    cv.disc(px - 8, py - 2, 3, RED);
    cv.disc(px, py - 5, 3, BLUE);
    cv.disc(px + 8, py - 2, 3, GOLD);
  } else if (kind === 'dubai') {
    cv.fill(x, y, w, h, [255, 238, 186]);
    cv.disc(x + 14, y + 12, 9, GOLD);
    for (let a = 0; a < 8; a++) {
      const rad = (a * Math.PI) / 4;
      cv.line(x + 14 + Math.round(12 * Math.cos(rad)), y + 12 + Math.round(12 * Math.sin(rad)), x + 14 + Math.round(17 * Math.cos(rad)), y + 12 + Math.round(17 * Math.sin(rad)), GOLD);
    }
    const bw = Math.floor(w / 5);
    const by = y + h - 6;
    const bagCols: RGB[] = [RED, BLUE, [0, 128, 128]];
    for (let i = 0; i < 3; i++) {
      const bx = x + Math.floor(w * 0.18) + i * (bw + 6);
      const bh = Math.floor(h * 0.42) - i * 3;
      cv.fill(bx, by - bh, bw, bh, bagCols[i]!);
      cv.ring(bx + Math.floor(bw / 2), by - bh - 2, 4, INK);
    }
    cv.fill(x, by, w, 2, INK);
  } else if (kind === 'big12') {
    cv.fill(x, y, w, h, [34, 64, 34]);
    const gx = x + Math.floor(w * 0.1);
    const gy = y + 6;
    cv.fill(gx, gy, 3, Math.floor(h * 0.5), GOLD);
    cv.fill(gx + Math.floor(w * 0.5), gy, 3, Math.floor(h * 0.5), GOLD);
    cv.fill(gx, gy, Math.floor(w * 0.5) + 3, 3, GOLD);
    cv.poly(ellipsePts(cx + Math.floor(w * 0.08), cy + Math.floor(h * 0.12), Math.floor(w * 0.22), Math.floor(h * 0.16)), [122, 72, 32]);
    cv.fill(cx + Math.floor(w * 0.08) - 12, cy + Math.floor(h * 0.12) - 1, 24, 2, CARD);
    for (let i = -1; i <= 1; i++) cv.fill(cx + Math.floor(w * 0.08) + i * 8 - 1, cy + Math.floor(h * 0.12) - 5, 2, 10, CARD);
    cv.fill(x, y + h - 6, w, 2, CARD);
  } else if (kind === 'marathon') {
    cv.fill(x, y, w, h, SKY);
    const gy = y + h - 10;
    const tw = Math.floor(w / 9);
    cv.fill(x + Math.floor(w * 0.12), gy - Math.floor(h * 0.5), tw, Math.floor(h * 0.5), INK);
    cv.fill(x + Math.floor(w * 0.42), gy - Math.floor(h * 0.62), tw, Math.floor(h * 0.62), INK);
    cv.fill(x + Math.floor(w * 0.72), gy - Math.floor(h * 0.45), tw, Math.floor(h * 0.45), INK);
    cv.fill(x + Math.floor(w * 0.08), gy - Math.floor(h * 0.68), Math.floor(w * 0.84), 4, INK);
    cv.fill(x, gy, w, 2, INK);
    cv.fill(x, gy + 2, w, 8, [90, 90, 90]);
    const rx = x + Math.floor(w * 0.5);
    const ry = gy - 4;
    cv.disc(rx, ry - 16, 4, RED);
    cv.line(rx, ry - 12, rx + 2, ry - 2, RED);
    cv.line(rx + 2, ry - 2, rx - 6, ry + 4, RED);
    cv.line(rx + 2, ry - 2, rx + 9, ry + 2, RED);
    cv.line(rx, ry - 10, rx - 7, ry - 5, RED);
    cv.line(rx, ry - 10, rx + 8, ry - 8, RED);
  } else if (kind === 'clockenflap') {
    cv.fill(x, y, w, h, [24, 24, 48]);
    cv.fill(x + Math.floor(w * 0.15), y + 6, Math.floor(w * 0.7), Math.floor(h * 0.3), [58, 28, 84]);
    cv.fill(x + Math.floor(w * 0.15), y + 6, Math.floor(w * 0.7), 3, GOLD);
    cv.disc(cx - 14, y + Math.floor(h * 0.2), 4, GOLD);
    cv.disc(cx + 10, y + Math.floor(h * 0.16), 4, RED);
    const ny = y + h - 8;
    for (let i = 0; i < 6; i++) {
      const hx = x + 6 + i * Math.floor((w - 12) / 5);
      cv.disc(hx, ny - 4, 4, [200, 200, 200]);
      cv.fill(hx - 4, ny, 8, 4, [200, 200, 200]);
    }
    cv.disc(x + Math.floor(w * 0.2), y + Math.floor(h * 0.55), 3, CARD);
    cv.fill(x + Math.floor(w * 0.2) + 2, y + Math.floor(h * 0.55) - 10, 2, 10, CARD);
    cv.disc(x + Math.floor(w * 0.78), y + Math.floor(h * 0.5), 3, GOLD);
    cv.fill(x + Math.floor(w * 0.78) + 2, y + Math.floor(h * 0.5) - 10, 2, 10, GOLD);
  } else if (kind === 'jingle') {
    cv.fill(x, y, w, h, [28, 16, 48]);
    cv.poly(starPts(cx, y + Math.floor(h * 0.3), Math.floor(h * 0.26)), GOLD);
    cv.line(x + 4, y + Math.floor(h * 0.55), x + w - 4, y + Math.floor(h * 0.5), [120, 120, 160]);
    for (let i = 0; i < 7; i++) {
      const lx = x + 8 + i * Math.floor((w - 16) / 6);
      cv.disc(lx, y + Math.floor(h * 0.52) + (i % 2 === 0 ? 2 : 5), 2, [RED, GOLD, BLUE, [0, 200, 120]][i % 4]!);
    }
    cv.disc(x + Math.floor(w * 0.2), y + Math.floor(h * 0.72), 3, CARD);
    cv.fill(x + Math.floor(w * 0.2) + 2, y + Math.floor(h * 0.72) - 9, 2, 9, CARD);
    cv.disc(x + Math.floor(w * 0.8), y + Math.floor(h * 0.68), 3, GOLD);
    cv.fill(x + Math.floor(w * 0.8) + 2, y + Math.floor(h * 0.68) - 9, 2, 9, GOLD);
    cv.fill(x, y + h - 4, w, 2, GOLD);
  } else if (kind === 'noah') {
    cv.fill(x, y, w, h, [16, 16, 26]);
    cv.poly([[cx - 5, y + 2], [cx + 5, y + 2], [cx + Math.floor(w * 0.25), y + h - 2], [cx - Math.floor(w * 0.25), y + h - 2]], [64, 64, 92]);
    const mr = Math.max(4, Math.floor(h * 0.3));
    const my = y + Math.floor(h * 0.32);
    cv.disc(cx, my, mr, [210, 210, 210]);
    cv.ring(cx, my, mr, INK);
    cv.fill(cx - 2, my + mr - 1, 4, y + h - 4 - (my + mr - 1), [150, 150, 150]);
    cv.fill(cx - 7, y + h - 4, 14, 2, [150, 150, 150]);
  } else if (kind === 'esop') {
    cv.fill(x, y, w, h, [232, 244, 232]);
    const ax = x + 6;
    const ay = y + h - 12;
    cv.line(ax, ay, ax + Math.floor(w * 0.55), ay - Math.floor(h * 0.5), GREEN);
    cv.line(ax, ay, ax + Math.floor(w * 0.55), ay - Math.floor(h * 0.5), GREEN);
    const hx = ax + Math.floor(w * 0.55);
    const hy = ay - Math.floor(h * 0.5);
    cv.poly([[hx, hy - 6], [hx + 8, hy + 2], [hx, hy + 2], [hx + 2, hy - 2]], GREEN);
    const bx = x + Math.floor(w * 0.55);
    const by = y + h - 8;
    cv.poly([[bx, by - 18], [bx + Math.floor(w * 0.32), by - 18], [bx + Math.floor(w * 0.26), by], [bx + 4, by]], BLUE);
    cv.line(bx, by - 18, bx - 8, by - 26, BLUE);
    cv.disc(bx + 8, by + 3, 3, INK);
    cv.disc(bx + Math.floor(w * 0.24), by + 3, 3, INK);
    cv.disc(x + Math.floor(w * 0.2), y + 12, 8, GOLD);
    cv.ring(x + Math.floor(w * 0.2), y + 12, 8, INK);
  } else if (kind === 'romania') {
    cv.fill(x, y, w, h, CREAM2);
    const fx = x + Math.floor(w * 0.08);
    const fy = y + 6;
    cv.fill(fx, fy, 2, Math.floor(h * 0.55), INK);
    const fw = Math.floor(w * 0.16);
    cv.fill(fx + 2, fy, Math.floor(fw / 3), Math.floor(h * 0.32), BLUE);
    cv.fill(fx + 2 + Math.floor(fw / 3), fy, Math.floor(fw / 3), Math.floor(h * 0.32), GOLD);
    cv.fill(fx + 2 + Math.floor(2 * fw / 3), fy, Math.floor(fw / 3), Math.floor(h * 0.32), RED);
    const px = x + Math.floor(w * 0.55);
    const py = y + h - 8;
    cv.fill(px - 16, py - 18, 32, 18, [120, 120, 120]);
    cv.fill(px - 20, py - 22, 40, 4, INK);
    cv.disc(px, py - 30, 5, INK);
    cv.fill(px - 4, py - 25, 8, 6, INK);
    cv.poly(
      [
        [x + w - 34, y + 8], [x + w - 6, y + 8], [x + w - 6, y + 24], [x + w - 18, y + 24], [x + w - 22, y + 32], [x + w - 26, y + 24],
      ],
      CARD,
    );
    cv.disc(x + w - 28, y + 14, 2, INK);
    cv.disc(x + w - 20, y + 14, 2, INK);
    cv.disc(x + w - 12, y + 14, 2, INK);
  }
  cv.clip = null;
}

// ---- extra glyph aliases (tilde, middle dot, curly quote, dashes) ----
PUNCT['~'] = ['.....', '.....', '.....', '.##.#', '#.##.', '.....', '.....'];
PUNCT['\u00b7'] = PUNCT['\u2022']!;
PUNCT['\u2019'] = PUNCT["'"]!;
PUNCT['\u2013'] = PUNCT['-']!;
PUNCT['\u2014'] = PUNCT['-']!;

// ---- story data (all verified 4 Dec 2026; see header note) ----
type Story = { kicker: string; head: string; body: string; kind: string };

const ROW1: Story[] = [
  {
    kicker: 'CANADA \u2022 ECONOMY',
    head: "Canada's jobs report lands too",
    body: "Statistics Canada releases November's jobs survey at 8:30am ET. About 20,000 jobs expected.",
    kind: 'canada',
  },
  {
    kicker: 'GENEVA \u2022 CHESS',
    head: 'Game 9: Sindarov has White',
    body: 'The challenger leads champion Gukesh 5-3 after a 41-move draw in game 8. Game 9 starts 15:00 CET.',
    kind: 'chess',
  },
  {
    kicker: 'ABU DHABI \u2022 FORMULA 1',
    head: 'Finale weekend begins',
    body: 'Practice at 13:30 and 17:00 local at Yas Marina. Antonelli is already champion.',
    kind: 'f1',
  },
];

const ROW2: Story[] = [
  {
    kicker: 'SINGAPORE \u2022 COMIC CON',
    head: 'Frank Miller live on stage',
    body: 'Frank Miller joins Peach Momoko for a live Q&A at Comic Con preview night.',
    kind: 'art',
  },
  {
    kicker: 'MIAMI \u2022 ART',
    head: 'Art Basel opens in Miami',
    body: 'The fair runs Friday to Sunday, the biggest art event in the Americas.',
    kind: 'art',
  },
  {
    kicker: 'DUBAI \u2022 SHOPPING',
    head: 'Shopping festival begins',
    body: 'The 32nd Dubai Shopping Festival starts today and runs to 17 January.',
    kind: 'dubai',
  },
  {
    kicker: 'TEXAS \u2022 FOOTBALL',
    head: 'Big 12 title game today',
    body: 'The Big 12 Football Championship is played in Arlington today.',
    kind: 'big12',
  },
];

const ROW3: Story[] = [
  {
    kicker: 'SINGAPORE \u2022 RUNNING',
    head: 'Marathon weekend starts',
    body: 'The Singapore Marathon runs Friday to Sunday.',
    kind: 'marathon',
  },
  {
    kicker: 'HONG KONG \u2022 MUSIC',
    head: 'Clockenflap opens',
    body: "Hong Kong's Clockenflap festival runs Friday to Sunday.",
    kind: 'clockenflap',
  },
  {
    kicker: 'LOS ANGELES \u2022 MUSIC',
    head: 'Jingle Ball tonight',
    body: 'Jingle Ball in Inglewood tonight: Rodrigo, Duff and RAYE.',
    kind: 'jingle',
  },
  {
    kicker: 'DOHA \u2022 COMEDY',
    head: 'Trevor Noah live in Doha',
    body: "Trevor Noah's live show hits Doha tonight.",
    kind: 'noah',
  },
];

const ROW4: Story[] = [
  {
    kicker: 'INDIA \u2022 BUSINESS',
    head: 'Flipkart staff cash in shares',
    body: 'Walmart will buy back Flipkart staff shares, starting a long-awaited share sale, a note says.',
    kind: 'esop',
  },
  {
    kicker: 'ROMANIA \u2022 POLITICS',
    head: 'President rejects speech row',
    body: 'President Nicusor Dan rejected claims his National Day speech excused corruption.',
    kind: 'romania',
  },
];

const ALSO_ON: string[] = [
  'F2 practice and qualifying at Yas Marina',
  'AZM GT Trophy practice and qualifying',
  'F1 FP2 runs at race time, the best guide',
  "Vesti drives Russell's Mercedes in FP1",
  'RBC sees Canada adding 30,000 jobs',
  'Dow Jones poll: US adds 86,000 jobs',
  'Chicago Fed nowcast: US jobless 4.11%',
  'Singapore Comic Con opens',
  'TCG Con Arabia opens in Riyadh',
  'Penang lion dance invitational opens',
  'Winter Chalet opens in Los Angeles',
  '16/360 Grand Prix Week in Abu Dhabi',
  'Revierderby weekend: Schalke v Dortmund',
  'BTS ARIRANG tour plays Bangkok',
  'Coro de estancias closes in Madrid',
  'Anyma plays the Grand Prix after-party',
  'Romania orders 20 new clinic inspections',
  'A13 highway study signed: 98.7m lei',
  '18% of Romanians plan to emigrate',
  'Bear strolls a Maramures sidewalk',
  'Rights body condemns Beltran killing',
  '37% of Romanians abroad want to return',
  'F1 practice: 09:30 and 13:00 UTC',
  'No sprint at the Abu Dhabi finale',
  '58-lap season finale on Sunday',
];

// ---- world map: land spans [row, colStart, colEnd] on a 48 x 24 grid ----
const LAND: Array<[number, number, number]> = [
  [0, 14, 18], [1, 3, 12], [1, 16, 20], [2, 2, 13], [2, 16, 20], [2, 23, 28], [2, 30, 46],
  [3, 2, 14], [3, 17, 20], [3, 22, 29], [3, 30, 47], [4, 3, 14], [4, 22, 28], [4, 30, 47],
  [5, 4, 13], [5, 22, 27], [5, 31, 46], [6, 5, 12], [6, 22, 27], [6, 31, 45], [6, 41, 43],
  [7, 6, 11], [7, 22, 30], [7, 32, 44], [8, 7, 10], [8, 22, 30], [8, 33, 43],
  [9, 8, 10], [9, 23, 30], [9, 34, 42], [10, 13, 18], [10, 24, 29], [10, 35, 41],
  [11, 13, 18], [11, 24, 29], [11, 36, 41], [12, 14, 18], [12, 25, 29], [12, 36, 40],
  [13, 14, 17], [13, 25, 28], [13, 37, 44], [14, 15, 17], [14, 25, 28], [14, 39, 44],
  [15, 15, 16], [15, 26, 27], [15, 40, 43], [16, 16, 16], [16, 26, 27], [16, 40, 43],
  [17, 16, 16], [17, 41, 42], [18, 16, 16],
];

// Pins are placed by hand on the 192 x 48 map so neighbours stay readable.
const PINS: Array<[number, number]> = [
  [49, 15], [60, 15], [64, 21], [68, 16], [70, 14], [74, 9], [108, 8],
  [111, 14], [118, 14], [126, 12], [141, 18], [153, 21], [167, 24], [173, 18],
];

function drawMap(cv: Canvas, mx: number, my: number): void {
  const cw = 4;
  const ch = 2;
  for (const s of LAND) {
    cv.fill(mx + s[1] * cw, my + s[0] * ch, (s[2] - s[1] + 1) * cw, ch, [70, 96, 118]);
  }
  for (const p of PINS) {
    cv.disc(mx + p[0], my + p[1], 2, RED);
    cv.ring(mx + p[0], my + p[1], 3, CARD);
  }
}

// ---- card: kicker + headline + body + a scene strip at the bottom ----
function card(cv: Canvas, x: number, y: number, w: number, h: number, s: Story): void {
  cv.fill(x, y, w, h, CARD);
  cv.frame(x, y, w, h, INK);
  text(cv, s.kicker, x + 8, y + 7, 1.5, RED);
  const headLines = wrap(s.head, w - 16, 2);
  for (let i = 0; i < headLines.length && i < 2; i++) {
    text(cv, headLines[i]!, x + 8, y + 23 + i * 15, 2, INK);
  }
  const bodyY = y + 23 + Math.min(headLines.length, 2) * 15 + 4;
  const bodyLines = wrap(s.body, w - 16, 1.5);
  for (let i = 0; i < bodyLines.length && i < 3; i++) {
    text(cv, bodyLines[i]!, x + 8, bodyY + i * 12, 1.5, INK);
  }
  const sceneTop = bodyY + Math.min(bodyLines.length, 3) * 12 + 6;
  const sceneH = y + h - 6 - sceneTop;
  if (sceneH >= 14) scene(cv, s.kind, x + 8, sceneTop, w - 16, sceneH);
}

// Wide card (row 4): scene on the right, text on the left.
function wideCard(cv: Canvas, x: number, y: number, w: number, h: number, s: Story): void {
  cv.fill(x, y, w, h, CARD);
  cv.frame(x, y, w, h, INK);
  const sceneW = 124;
  const textWpx = w - sceneW - 24;
  text(cv, s.kicker, x + 8, y + 7, 1.5, RED);
  const headLines = wrap(s.head, textWpx, 2);
  for (let i = 0; i < headLines.length && i < 2; i++) {
    text(cv, headLines[i]!, x + 8, y + 23 + i * 15, 2, INK);
  }
  const bodyY = y + 23 + Math.min(headLines.length, 2) * 15 + 4;
  const bodyLines = wrap(s.body, textWpx, 1.5);
  for (let i = 0; i < bodyLines.length && i < 3; i++) {
    text(cv, bodyLines[i]!, x + 8, bodyY + i * 12, 1.5, INK);
  }
  scene(cv, s.kind, x + w - sceneW - 8, y + 8, sceneW, h - 16);
}

function main(): void {
  const cv = new Canvas();
  cv.fill(0, 0, W, H, PAPER);

  // ---- masthead ----
  text(cv, "THE WORLD'S NEWS, IN ONE IMAGE", 512, 10, 2, MUTED, 'c');
  text(cv, 'FRIDAY 4 DECEMBER 2026', 512, 30, 5, INK, 'c');
  text(cv, 'NORTH AMERICA \u2022 EUROPE \u2022 MIDDLE EAST \u2022 ASIA \u2022 SOUTH AMERICA  —  39 STORIES', 512, 72, 1.5, MUTED, 'c');
  cv.fill(16, 88, 992, 2, INK);
  cv.fill(16, 91, 992, 1, INK);

  // ---- hero: the US jobs report ----
  const hx = 16;
  const hy = 96;
  const hw = 992;
  const hh = 140;
  cv.fill(hx, hy, hw, hh, CARD);
  cv.frame(hx, hy, hw, hh, INK);
  text(cv, 'UNITED STATES \u2022 ECONOMY', hx + 12, hy + 10, 1.5, RED);
  text(cv, 'JOBS DAY IN AMERICA', hx + 12, hy + 26, 4, INK);
  para(
    cv,
    "The Bureau of Labor Statistics releases November's jobs report at 8:30am ET today - the last big read on hiring before the Federal Reserve sets rates on 9 December.",
    hx + 12,
    hy + 62,
    620,
    1.5,
    INK,
    13,
  );
  cv.fill(hx + 12, hy + 108, 620, 1, GOLD);
  text(cv, '~90,000 JOBS EXPECTED \u2022 4.1% JOBLESS \u2022 OCT +165,000', hx + 12, hy + 116, 2, INK);
  scene(cv, 'jobs', hx + 660, hy + 10, 320, 120);

  // ---- featured rows ----
  const row1Y = 244;
  const row1X = [16, 350, 684];
  for (let i = 0; i < ROW1.length; i++) card(cv, row1X[i]!, row1Y, 322, 132, ROW1[i]!);
  const row2Y = 384;
  const row2X = [16, 266, 516, 766];
  for (let i = 0; i < ROW2.length; i++) card(cv, row2X[i]!, row2Y, 242, 120, ROW2[i]!);
  const row3Y = 512;
  for (let i = 0; i < ROW3.length; i++) card(cv, row2X[i]!, row3Y, 242, 112, ROW3[i]!);
  const row4Y = 632;
  wideCard(cv, 16, row4Y, 492, 108, ROW4[0]!);
  wideCard(cv, 516, row4Y, 492, 108, ROW4[1]!);

  // ---- also on ----
  const aoY = 748;
  text(cv, 'ALSO ON FRIDAY 4 DECEMBER', 16, aoY, 2, RED);
  cv.fill(16, aoY + 16, 992, 1, INK);
  const itemY0 = aoY + 24;
  const lh = 14;
  for (let i = 0; i < ALSO_ON.length; i++) {
    const col = i < 13 ? 0 : 1;
    const row = i < 13 ? i : i - 13;
    const ix = col === 0 ? 16 : 520;
    const iy = itemY0 + row * lh;
    cv.disc(ix + 3, iy + 5, 2, RED);
    text(cv, ALSO_ON[i]!, ix + 10, iy, 1.5, INK);
  }

  // ---- bottom band: world map, UTC timeline, date check ----
  drawMap(cv, 16, 956);
  text(cv, 'UTC TODAY', 224, 956, 1.5, RED);
  text(cv, '09:30 F1 PRACTICE 1 \u2022 13:00 PRACTICE 2 \u2022 13:30 US + CANADA JOBS', 224, 972, 1.5, INK);
  text(cv, '14:00 CHESS GAME 9', 224, 988, 1.5, INK);
  cv.fill(16, 1002, 992, 16, INK);
  text(
    cv,
    'DATE CHECK - Every story here happened on, or was first reported on, Friday 4 December 2026.',
    512,
    1006,
    1.5,
    PAPER,
    'c',
  );

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const png = encodePNG(cv.buf, W, H);
  writeFileSync(join(outDir, 'entry.png'), png);
  console.error(`wrote ${join(outDir, 'entry.png')} (${png.length} bytes, ${W}x${H})`);
}

main();
