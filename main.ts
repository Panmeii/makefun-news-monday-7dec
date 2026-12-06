// THE WORLD TODAY — a one-page newspaper front page for Monday 7 December 2026.
//
// Builds a single 1024x1024 PNG summing up the day's world news, drawn entirely
// in code: its own PNG encoder (zlib deflate + PNG chunks), its own raster canvas
// (rectangles, lines, circles, polygons) and its own 5x7 bitmap font. No external
// fonts, images, packages or network access. Standard library only (node:fs,
// node:path, node:zlib). Output is fully deterministic: the same input always
// produces byte-identical output.
//
// Usage:
//   MAKEFUN_OUTPUT_DIR=/output node main.ts
// Writes $MAKEFUN_OUTPUT_DIR/entry.png (default: ./output/entry.png) and then
// verifies the file: it must exist, carry a valid PNG signature, be at most
// 1024x1024 pixels and at most 1 MiB. Any failed check exits non-zero.

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

// ---------------------------------------------------------------------------
// PNG encoder (RFC 2083): IHDR + IDAT (filter 0 scanlines, zlib deflate) + IEND
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width: number, height: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  // One filter byte (0 = none) per scanline, then the raw RGB row.
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0;
    rgb.copy(raw, y * (1 + width * 3) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Raster canvas: an RGB buffer with drawing primitives
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

class Canvas {
  readonly w: number;
  readonly h: number;
  readonly buf: Buffer;
  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 3);
    this.fillRect(0, 0, w, h, bg);
  }
  set(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
  }
  get(x: number, y: number): RGB {
    const i = (y * this.w + x) * 3;
    return [this.buf[i], this.buf[i + 1], this.buf[i + 2]];
  }
  fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, c);
    }
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
    this.fillRect(x, y, w, t, c);
    this.fillRect(x, y + h - t, w, t, c);
    this.fillRect(x, y, t, h, c);
    this.fillRect(x + w - t, y, t, h, c);
  }
  hline(x: number, y: number, w: number, c: RGB, t = 1): void {
    this.fillRect(x, y, w, t, c);
  }
  vline(x: number, y: number, h: number, c: RGB, t = 1): void {
    this.fillRect(x, y, t, h, c);
  }
  // Bresenham line.
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.fillRect(x - Math.floor(t / 2), y - Math.floor(t / 2), t, t, c);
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
  fillCircle(cx: number, cy: number, r: number, c: RGB): void {
    for (let y = -r; y <= r; y++) {
      const half = Math.floor(Math.sqrt(r * r - y * y));
      for (let x = -half; x <= half; x++) this.set(cx + x, cy + y, c);
    }
  }
  // Filled upper half-disc (dome): rows from cy-r up to cy.
  fillDome(cx: number, cy: number, r: number, c: RGB): void {
    for (let y = -r; y <= 0; y++) {
      const half = Math.floor(Math.sqrt(r * r - y * y));
      for (let x = -half; x <= half; x++) this.set(cx + x, cy + y, c);
    }
  }
  // Filled triangle by scanline interpolation.
  fillTriangle(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    c: RGB,
  ): void {
    const minY = Math.min(y0, y1, y2);
    const maxY = Math.max(y0, y1, y2);
    for (let y = minY; y <= maxY; y++) {
      const xs: number[] = [];
      const edges: Array<[number, number, number, number]> = [
        [x0, y0, x1, y1],
        [x1, y1, x2, y2],
        [x2, y2, x0, y0],
      ];
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      }
      if (xs.length >= 2) {
        const lo = Math.ceil(Math.min(...xs));
        const hi = Math.floor(Math.max(...xs));
        for (let x = lo; x <= hi; x++) this.set(x, y, c);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 5x7 bitmap font. Each glyph is 7 rows of 5 cells ("#" = ink). Lowercase sits
// on rows 2..6 with descenders reaching row 6. Written from scratch.
// ---------------------------------------------------------------------------

const GLYPHS: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  b: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
  c: ["00000", "00000", "01110", "10001", "10000", "10001", "01110"],
  d: ["00001", "00001", "01111", "10001", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  f: ["00110", "01001", "01000", "11110", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "11110", "10001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  m: ["00000", "00000", "11010", "10101", "10101", "10101", "10101"],
  n: ["00000", "00000", "11110", "10001", "10001", "10001", "10001"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  p: ["00000", "00000", "11110", "10001", "10001", "11110", "10000"],
  q: ["00000", "00000", "01111", "10001", "10001", "01111", "00001"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  t: ["01000", "01000", "11110", "01000", "01000", "01000", "00110"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "00000", "10001", "10001", "10001", "01010", "00100"],
  w: ["00000", "00000", "10001", "10101", "10101", "10101", "01010"],
  x: ["00000", "00000", "10001", "01010", "00100", "01010", "10001"],
  y: ["00000", "00000", "10001", "10001", "01111", "00001", "01110"],
  z: ["00000", "00000", "11111", "00010", "00100", "01000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "\\": ["10000", "01000", "01000", "00100", "00010", "00010", "00001"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "+": ["00000", "00100", "00100", "01110", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  '"': ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  "*": ["00000", "10101", "01110", "11111", "01110", "10101", "00000"],
  _: ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "#": ["01010", "01010", "11111", "01010", "11111", "01010", "01010"],
  $: ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "@": ["01110", "10001", "10111", "10101", "10110", "10000", "01110"],
  "<": ["00010", "00100", "01000", "10000", "01000", "00100", "00010"],
  ">": ["01000", "00100", "00010", "00001", "00010", "00100", "01000"],
  "~": ["00000", "00000", "01001", "10110", "00000", "00000", "00000"],
  "^": ["00100", "01010", "10001", "00000", "00000", "00000", "00000"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  "[": ["01110", "01000", "01000", "01000", "01000", "01000", "01110"],
  "]": ["01110", "00010", "00010", "00010", "00010", "00010", "01110"],
  "•": ["00000", "00000", "01110", "01110", "01110", "00000", "00000"],
  "—": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "’": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "“": ["01010", "01010", "00100", "00000", "00000", "00000", "00000"],
  "”": ["01010", "01010", "00100", "00000", "00000", "00000", "00000"],
};

function textWidth(s: string, scale: number): number {
  if (s.length === 0) return 0;
  return s.length * 6 * scale - scale;
}

function drawText(cv: Canvas, s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = GLYPHS[ch] ?? GLYPHS["?"];
    if (g) {
      for (let row = 0; row < 7; row++) {
        const bits = g[row];
        for (let col = 0; col < 5; col++) {
          if (bits[col] === "1") cv.fillRect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(cv: Canvas, s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(cv, s, Math.round(cx - textWidth(s, scale) / 2), y, scale, c);
}

/** Greedy word wrap: returns lines that fit maxWidth px at the given scale. */
function wrapText(s: string, maxWidth: number, scale: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? cur + " " + w : w;
    if (textWidth(trial, scale) <= maxWidth || cur === "") {
      cur = trial;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------------------
// Palette — a newspaper: warm paper, near-black ink, one red, one deep blue
// ---------------------------------------------------------------------------

const PAPER: RGB = [247, 243, 232];
const INK: RGB = [26, 26, 26];
const RED: RGB = [163, 30, 34];
const BLUE: RGB = [31, 58, 95];
const GREY: RGB = [110, 106, 96];
const LIGHT: RGB = [232, 226, 210];
const SKY: RGB = [196, 216, 232];
const SAND: RGB = [224, 196, 138];
const SEA: RGB = [64, 110, 150];
const GOLD: RGB = [212, 160, 44];
const GREEN: RGB = [46, 110, 62];

const W = 1024;
const H = 1024;
const M = 28; // outer margin

// ---------------------------------------------------------------------------
// Small drawn scenes — one per story. All geometry, no images.
// ---------------------------------------------------------------------------

/** Knesset-style parliament building with dome and flag. */
function drawParliament(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, SKY);
  cv.fillRect(x, y + h - 14, w, 14, [120, 140, 120]); // lawn
  const bw = Math.floor(w * 0.62);
  const bx = x + Math.floor((w - bw) / 2);
  const by = y + h - 14 - Math.floor(h * 0.42);
  cv.fillRect(bx, by, bw, Math.floor(h * 0.42), [238, 232, 214]); // facade
  cv.fillRect(bx - 6, by - 6, bw + 12, 6, INK); // roofline
  cv.fillDome(bx + Math.floor(bw / 2), by - 4, Math.floor(bw * 0.22), BLUE); // dome
  cv.fillCircle(bx + Math.floor(bw / 2), by - 4 - Math.floor(bw * 0.22), 3, GOLD); // finial
  // Columns.
  const cols = 5;
  for (let i = 0; i < cols; i++) {
    const cx0 = bx + 8 + Math.floor((i * (bw - 16)) / (cols - 1));
    cv.fillRect(cx0, by + 8, 5, Math.floor(h * 0.42) - 16, INK);
  }
  // Flag on a pole.
  const fx = x + w - 26;
  cv.fillRect(fx, y + 8, 3, Math.floor(h * 0.55), INK);
  cv.fillRect(fx + 3, y + 8, 30, 20, [255, 255, 255]);
  cv.fillRect(fx + 3, y + 8, 30, 4, BLUE);
  cv.fillRect(fx + 3, y + 24, 30, 4, BLUE);
  // Star of David: two triangles.
  const sx = fx + 18;
  const sy = y + 18;
  cv.fillTriangle(sx - 6, sy + 5, sx, sy - 6, sx + 6, sy + 5, BLUE);
  cv.fillTriangle(sx - 6, sy - 5, sx, sy + 6, sx + 6, sy - 5, BLUE);
}

/** Ballot box with a paper ballot and a big check mark. */
function drawBallot(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, [214, 228, 214]);
  // Ballot paper sliding in.
  cv.fillRect(x + Math.floor(w * 0.42), y + 8, 26, 34, [255, 255, 255]);
  cv.rect(x + Math.floor(w * 0.42), y + 8, 26, 34, INK, 2);
  cv.hline(x + Math.floor(w * 0.42) + 5, y + 18, 16, INK, 2);
  cv.hline(x + Math.floor(w * 0.42) + 5, y + 26, 16, INK, 2);
  // Box.
  const bx = x + Math.floor(w * 0.2);
  const by = y + Math.floor(h * 0.45);
  const bw = Math.floor(w * 0.6);
  const bh = Math.floor(h * 0.42);
  cv.fillRect(bx, by, bw, bh, [178, 52, 44]);
  cv.fillRect(bx, by, bw, 6, [120, 30, 26]);
  // Slot.
  cv.fillRect(bx + Math.floor(bw / 2) - 12, by - 2, 24, 6, INK);
  // Check mark, kept small and inside the box.
  cv.line(
    bx + Math.floor(bw * 0.55),
    by + Math.floor(bh * 0.35),
    bx + Math.floor(bw * 0.68),
    by + Math.floor(bh * 0.8),
    [255, 255, 255],
    5,
  );
  cv.line(
    bx + Math.floor(bw * 0.68),
    by + Math.floor(bh * 0.8),
    bx + Math.floor(bw * 0.9),
    by + Math.floor(bh * 0.15),
    [255, 255, 255],
    5,
  );
  // "39%" tag.
  drawText(cv, "39%", x + 10, y + h - 26, 2, INK);
}

/** US Capitol dome. Geometry scales with the box so it works at any height. */
function drawCapitol(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, SKY);
  cv.fillRect(x, y + h - 10, w, 10, [120, 140, 120]);
  const cx = x + Math.floor(w / 2);
  const baseY = y + h - 10;
  const blockH = Math.max(10, Math.floor(h * 0.32));
  const domeR = Math.min(Math.floor(w * 0.15), Math.floor(h * 0.42));
  // Wings.
  cv.fillRect(x + 8, baseY - Math.floor(blockH * 0.8), Math.floor(w * 0.18), Math.floor(blockH * 0.8), [238, 232, 214]);
  cv.fillRect(x + w - 8 - Math.floor(w * 0.18), baseY - Math.floor(blockH * 0.8), Math.floor(w * 0.18), Math.floor(blockH * 0.8), [238, 232, 214]);
  // Central block and dome (dome in deep blue so it reads against the sky).
  cv.fillRect(cx - Math.floor(w * 0.16), baseY - blockH, Math.floor(w * 0.32), blockH, [238, 232, 214]);
  cv.fillDome(cx, baseY - blockH, domeR, BLUE);
  cv.fillCircle(cx, baseY - blockH - domeR, 3, GOLD);
  // Columns on the central block.
  for (let i = 0; i < 5; i++) {
    const colX = cx - Math.floor(w * 0.13) + Math.floor((i * w * 0.26) / 4);
    cv.fillRect(colX, baseY - blockH + 4, 4, blockH - 6, INK);
  }
  // Small flag.
  cv.fillRect(x + w - 22, y + 6, 2, 18, INK);
  cv.fillRect(x + w - 20, y + 6, 16, 10, RED);
}

/** Two flags (France, Italy) over Roman arches. Geometry scales with the box. */
function drawFlags(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, [232, 222, 200]);
  // Arches (Colosseum hint), sized to the box.
  const ah = Math.min(18, Math.floor(h * 0.36));
  const ay = y + h - 4;
  for (let i = 0; i < 3; i++) {
    const ax = x + 10 + i * Math.floor((w - 20) / 3);
    const aw = Math.floor((w - 20) / 3) - 8;
    cv.fillRect(ax, ay - ah, aw, ah, [190, 170, 140]);
    cv.fillRect(ax + 3, ay - ah + 3, aw - 6, ah - 3, [232, 222, 200]);
  }
  // Flag poles and flags, sized to the box.
  const flagH = Math.min(22, Math.floor(h * 0.44));
  const poleH = Math.min(38, h - 6);
  const flag = (fx: number, stripes: RGB[]) => {
    cv.fillRect(fx, y + 6, 3, poleH, INK);
    for (let s = 0; s < 3; s++) {
      cv.fillRect(fx + 3 + s * 14, y + 6, 14, flagH, stripes[s]);
    }
    cv.rect(fx + 3, y + 6, 42, flagH, INK, 1);
  };
  flag(x + 14, [BLUE, [255, 255, 255], RED]); // France
  flag(x + w - 14 - 45, [GREEN, [255, 255, 255], RED]); // Italy
}

/** Bondi beach: sun, sea, sand and candles. */
function drawBeach(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, [252, 214, 140]); // sky glow
  cv.fillCircle(x + Math.floor(w * 0.8), y + 16, 12, GOLD); // low sun
  // Sea.
  cv.fillRect(x, y + Math.floor(h * 0.42), w, Math.floor(h * 0.3), SEA);
  cv.hline(x + 6, y + Math.floor(h * 0.5), Math.floor(w * 0.4), [255, 255, 255], 2);
  cv.hline(x + Math.floor(w * 0.55), y + Math.floor(h * 0.58), Math.floor(w * 0.35), [255, 255, 255], 2);
  cv.hline(x + Math.floor(w * 0.2), y + Math.floor(h * 0.64), Math.floor(w * 0.5), [200, 225, 240], 2);
  // Sand.
  cv.fillRect(x, y + Math.floor(h * 0.72), w, Math.floor(h * 0.28), SAND);
  // Candles with flames.
  for (let i = 0; i < 5; i++) {
    const cx0 = x + 14 + i * Math.floor((w - 28) / 5);
    cv.fillRect(cx0, y + h - 16, 5, 12, [255, 255, 255]);
    cv.fillCircle(cx0 + 2, y + h - 20, 3, GOLD);
  }
}

/** Formula 1 car and a chequered flag. Geometry scales with the box. */
function drawRaceCar(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.fillRect(x, y, w, h, [226, 232, 238]);
  // Track.
  cv.fillRect(x, y + h - 8, w, 8, [60, 60, 60]);
  // Chequered flag.
  const fx = x + w - 40;
  const fh = Math.min(21, Math.floor(h * 0.42));
  cv.fillRect(fx, y + 6, 2, fh + 4, INK);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      if ((r + c) % 2 === 0) cv.fillRect(fx + 2 + c * 7, y + 6 + r * 7, 7, 7, INK);
    }
  }
  // Car body, anchored to the track so it can never spill above the box.
  const by = y + h - 20;
  cv.fillRect(x + 12, by, Math.floor(w * 0.6), 10, RED); // main body
  cv.fillTriangle(x + 12, by + 10, x + 12, by, x + 28, by + 10, RED); // nose
  cv.fillRect(x + Math.floor(w * 0.4), by - 9, 24, 9, RED); // cockpit
  cv.fillRect(x + Math.floor(w * 0.4) + 5, by - 13, 13, 5, INK); // helmet
  cv.fillRect(x + Math.floor(w * 0.6) - 4, by - 5, 5, 15, RED); // rear wing
  cv.fillRect(x + Math.floor(w * 0.6) - 8, by - 12, 4, 7, INK);
  // Wheels.
  cv.fillCircle(x + 32, by + 11, 7, INK);
  cv.fillCircle(x + 32, by + 11, 3, [220, 220, 220]);
  cv.fillCircle(x + Math.floor(w * 0.54), by + 11, 7, INK);
  cv.fillCircle(x + Math.floor(w * 0.54), by + 11, 3, [220, 220, 220]);
}

// ---------------------------------------------------------------------------
// Front-page layout (1024x1024)
//   masthead ............ y   18..141
//   lead story .......... y  152..372
//   middle row (2 cards)  y  388..638
//   bottom row (3 cards)  y  654..904
//   in brief ............ y  920..994
//   footer .............. y  998..1011
// ---------------------------------------------------------------------------

interface Story {
  kicker: string;
  headline: string[]; // pre-wrapped headline lines (scale 3)
  body: string;
  source: string;
  draw: (cv: Canvas, x: number, y: number, w: number, h: number) => void;
}

function drawMasthead(cv: Canvas): void {
  cv.hline(M, 18, W - 2 * M, INK, 3);
  drawTextCentered(cv, "THE WORLD TODAY", W / 2, 30, 9, INK);
  cv.hline(M, 108, W - 2 * M, INK, 2);
  drawText(cv, "VOL. I — No. 1", M, 118, 2, GREY);
  drawTextCentered(cv, "MONDAY 7 DECEMBER 2026", W / 2, 118, 2, RED);
  drawText(cv, "ONE DAY • ONE PAGE", W - M - textWidth("ONE DAY • ONE PAGE", 2), 118, 2, GREY);
  cv.hline(M, 138, W - 2 * M, INK, 3);
}

/** Lead story: full-width block, big headline left, illustration right. */
function drawLead(cv: Canvas, y: number, h: number): void {
  const x = M;
  const w = W - 2 * M;
  const textW = 600;
  const imgX = x + textW + 16;
  const imgW = x + w - imgX;
  drawText(cv, "LEAD — MIDDLE EAST", x, y, 2, RED);
  drawText(cv, "ISRAEL: EISENKOT", x, y + 22, 4, INK);
  drawText(cv, "TO REPLACE NETANYAHU", x, y + 58, 4, INK);
  const body =
    "Opposition leader Gadi Eisenkot told President Isaac Herzog late on Sunday he has formed Israel's 38th government. His minority coalition holds 47 of the Knesset's 120 seats, and a confidence vote is due in the coming days.";
  const lines = wrapText(body, textW, 2);
  let ly = y + 100;
  for (const ln of lines) {
    drawText(cv, ln, x, ly, 2, INK);
    ly += 18;
  }
  drawText(cv, "Source: Associated Press — 7 Dec 2026", x, y + h - 24, 2, GREY);
  cv.rect(imgX, y + 4, imgW, h - 34, INK, 2);
  drawParliament(cv, imgX + 2, y + 6, imgW - 4, h - 38);
  drawTextCentered(cv, "The Knesset, Jerusalem", imgX + imgW / 2, y + h - 24, 2, GREY);
  cv.hline(x, y + h + 6, w, INK, 2);
}

/** A story card: kicker, headline, body, illustration, source. Layout is
 *  computed from the wrapped text so nothing can overlap or spill. */
function drawCard(cv: Canvas, x: number, y: number, w: number, h: number, s: Story): void {
  cv.rect(x, y, w, h, INK, 2);
  const pad = 12;
  const inner = w - 2 * pad;
  let cy = y + pad;
  drawText(cv, s.kicker, x + pad, cy, 2, RED);
  cy += 24;
  for (const ln of s.headline) {
    drawText(cv, ln, x + pad, cy, 3, INK);
    cy += 27;
  }
  cy += 4;
  const bodyLines = wrapText(s.body, inner, 2);
  for (const ln of bodyLines) {
    drawText(cv, ln, x + pad, cy, 2, INK);
    cy += 18;
  }
  // Illustration fills the remaining space above the source line.
  const imgY = cy + 8;
  const imgH = y + h - 30 - imgY;
  if (imgH >= 30) {
    cv.rect(x + pad, imgY, inner, imgH, INK, 1);
    s.draw(cv, x + pad + 1, imgY + 1, inner - 2, imgH - 2);
  }
  drawText(cv, s.source, x + pad, y + h - 24, 2, GREY);
}

function buildPage(): Canvas {
  const cv = new Canvas(W, H, PAPER);
  drawMasthead(cv);

  // ---- Lead story ----
  drawLead(cv, 152, 220);

  // ---- Middle row: two cards ----
  const midY = 388;
  const midH = 250;
  const midW = Math.floor((W - 2 * M - 16) / 2);
  const gambia: Story = {
    kicker: "AFRICA — ELECTION",
    headline: ["BARROW WINS", "THIRD TERM"],
    body: "President Adama Barrow was re-elected with about 39% of the vote, ahead of Ousainou Darboe on 34.5%. He will serve until 2032.",
    source: "Reuters — 7 Dec 2026",
    draw: drawBallot,
  };
  const shutdown: Story = {
    kicker: "UNITED STATES — CONGRESS",
    headline: ["SHUTDOWN CLOCK", "TICKS IN CONGRESS"],
    body: "Federal funding runs out on Friday 11 December. Senators say a deal is close, but its text must appear before Monday.",
    source: "Reuters — 7 Dec 2026",
    draw: drawCapitol,
  };
  drawCard(cv, M, midY, midW, midH, gambia);
  drawCard(cv, M + midW + 16, midY, midW, midH, shutdown);
  cv.hline(M, midY + midH + 6, W - 2 * M, INK, 2);

  // ---- Bottom row: three cards ----
  const botY = 654;
  const botH = 250;
  const botW = Math.floor((W - 2 * M - 32) / 3);
  const europe: Story = {
    kicker: "EUROPE — ROME",
    headline: ["LE PEN MEETS", "MELONI IN ROME"],
    body: "Le Pen met Meloni in Rome on Sunday, their first meeting in a decade.",
    source: "Reuters — 7 Dec 2026",
    draw: drawFlags,
  };
  const bondi: Story = {
    kicker: "AUSTRALIA — SYDNEY",
    headline: ["BONDI BEACH", "REMEMBERS"],
    body: "About 15,000 gathered at Bondi Beach, a year after the attack that killed 15 at Hanukkah.",
    source: "Reuters — 7 Dec 2026",
    draw: drawBeach,
  };
  const f1: Story = {
    kicker: "SPORT — FORMULA 1",
    headline: ["VERSTAPPEN WINS", "IN ABU DHABI"],
    body: "Max Verstappen pipped Oscar Piastri with a penultimate-lap overtake to win in Abu Dhabi.",
    source: "AP — 7 Dec 2026",
    draw: drawRaceCar,
  };
  drawCard(cv, M, botY, botW, botH, europe);
  drawCard(cv, M + botW + 16, botY, botW, botH, bondi);
  drawCard(cv, M + 2 * (botW + 16), botY, botW, botH, f1);
  cv.hline(M, botY + botH + 6, W - 2 * M, INK, 2);

  // ---- In brief ----
  const briefY = 920;
  drawText(cv, "IN BRIEF", M, briefY, 2, RED);
  const briefs = [
    "JAPAN — Bank of Japan may raise rates to 1.5% at its 17-18 Dec meeting.",
    "HEALTH — A NSW traveller from DR Congo is being tested for Ebola.",
    "MARKETS — US Treasury sells $58bn of 3-year notes today.",
  ];
  let by = briefY + 24;
  for (const b of briefs) {
    drawText(cv, "•", M, by, 2, RED);
    drawText(cv, b, M + 20, by, 2, INK);
    by += 18;
  }

  // ---- Footer ----
  cv.hline(M, 998, W - 2 * M, INK, 2);
  drawTextCentered(
    cv,
    "All stories dated Monday 7 December 2026 • Sources named on each story • Drawn and typeset by code",
    W / 2,
    1006,
    1,
    GREY,
  );
  return cv;
}

// ---------------------------------------------------------------------------
// Main: build the page, write entry.png, then verify it.
// ---------------------------------------------------------------------------

function fail(msg: string): never {
  console.error(`VERIFY FAILED: ${msg}`);
  process.exit(1);
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "output";
  const outPath = path.join(outDir, "entry.png");
  fs.mkdirSync(outDir, { recursive: true });

  const page = buildPage();
  const png = encodePNG(W, H, page.buf);
  fs.writeFileSync(outPath, png);

  // ---- Verification stage ----
  if (!fs.existsSync(outPath)) fail(`${outPath} was not created`);
  const stat = fs.statSync(outPath);
  if (stat.size === 0) fail(`${outPath} is empty`);
  if (stat.size > 1048576) fail(`${outPath} is ${stat.size} bytes, over the 1 MiB cap`);
  const bytes = fs.readFileSync(outPath);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (bytes[i] !== sig[i]) fail(`${outPath} has a bad PNG signature`);
  }
  if (bytes.length < 33) fail(`${outPath} is too short to hold an IHDR`);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width > 1024 || height > 1024) {
    fail(`${outPath} is ${width}x${height}, over the 1024x1024 cap`);
  }
  if (width !== W || height !== H) fail(`${outPath} is ${width}x${height}, expected ${W}x${H}`);
  // --- Parent revision: the file must end with a complete IEND chunk and
  // hold enough bytes to be a real drawn page, not a blank canvas. ---
  if (stat.size < 10000) fail(`${outPath} is only ${stat.size} bytes, too small for a drawn front page`);
  const iend = bytes.subarray(bytes.length - 12);
  if (iend.readUInt32BE(0) !== 0 || iend.toString("ascii", 4, 8) !== "IEND") {
    fail(`${outPath} does not end with a complete IEND chunk`);
  }
  console.log(`OK: ${outPath} — ${width}x${height}, ${stat.size} bytes, valid PNG`);
}

main();
