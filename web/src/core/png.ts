/**
 * Minimal PNG writer (indexed and truecolour) and chunk reader. Output is
 * valid on its own; oxipng then shrinks it further when WebAssembly is available.
 */
import { zlibSync } from 'fflate';

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array, crc = 0xffffffff): number {
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return crc;
}

function u32(v: number): number[] {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
}

function readU32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

/** One PNG chunk: length, type, data, CRC. */
export function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  out.set(u32((crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0), 8 + data.length);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function ihdr(w: number, h: number, depth: number, colourType: number): Uint8Array {
  return chunk('IHDR', Uint8Array.from([...u32(w), ...u32(h), depth, colourType, 0, 0, 0]));
}

/** pHYs chunk from dots per inch (stored as pixels per metre, rounded like Pillow). */
export function phys(dpi: [number, number]): Uint8Array {
  const ppm = (d: number) => Math.floor(d / 0.0254 + 0.5);
  return chunk('pHYs', Uint8Array.from([...u32(ppm(dpi[0])), ...u32(ppm(dpi[1])), 1]));
}

export interface PngMeta {
  dpi?: [number, number];
  /** Raw iCCP chunk data, copied from the source image. */
  iccp?: Uint8Array;
}

function ancillary(meta: PngMeta): Uint8Array[] {
  const out: Uint8Array[] = [];
  if (meta.iccp) out.push(chunk('iCCP', meta.iccp));
  if (meta.dpi) out.push(phys(meta.dpi));
  return out;
}

/** Bit depth for a palette of n entries. */
export function bitDepthFor(n: number): number {
  return n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
}

/** Indexed (colour type 3) PNG, packed to 1/2/4/8 bits, filter 0 on every row. */
export function encodeIndexedPng(
  indices: Uint8Array,
  width: number,
  height: number,
  palette: Uint8Array,
  meta: PngMeta = {},
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6,
): Uint8Array {
  const n = palette.length / 3;
  const depth = bitDepthFor(n);
  const perByte = 8 / depth;
  const rowBytes = Math.ceil(width / perByte);
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const o = y * (rowBytes + 1) + 1; // raw[o - 1] = 0: filter type None
    const src = y * width;
    if (depth === 8) {
      raw.set(indices.subarray(src, src + width), o);
    } else {
      for (let x = 0; x < width; x++) {
        const shift = 8 - depth * ((x % perByte) + 1);
        raw[o + Math.floor(x / perByte)] |= indices[src + x] << shift;
      }
    }
  }
  return concat([
    SIGNATURE,
    ihdr(width, height, depth, 3),
    ...ancillary(meta),
    chunk('PLTE', palette),
    chunk('IDAT', zlibSync(raw, { level })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Truecolour PNG (RGB, or RGBA when `alpha`), choosing the filter for each row
 * by the minimum-sum-of-absolute-differences heuristic, like libpng.
 */
export function encodeRgbaPng(
  px: { width: number; height: number; data: Uint8Array | Uint8ClampedArray },
  alpha: boolean,
  meta: PngMeta = {},
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6,
): Uint8Array {
  const { width, height, data } = px;
  const bpp = alpha ? 4 : 3;
  const rowBytes = width * bpp;
  const raw = new Uint8Array(height * (rowBytes + 1));
  let prev = new Uint8Array(rowBytes);
  let cur = new Uint8Array(rowBytes);
  const cand = new Uint8Array(rowBytes);
  const best = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y++) {
    for (let x = 0, s = y * width * 4, d = 0; x < width; x++, s += 4, d += bpp) {
      cur[d] = data[s];
      cur[d + 1] = data[s + 1];
      cur[d + 2] = data[s + 2];
      if (alpha) cur[d + 3] = data[s + 3];
    }
    let bestType = 0;
    let bestSum = Infinity;
    for (let type = 0; type < 5; type++) {
      let sum = 0;
      for (let i = 0; i < rowBytes; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        const pred =
          type === 0
            ? 0
            : type === 1
              ? a
              : type === 2
                ? b
                : type === 3
                  ? (a + b) >> 1
                  : paeth(a, b, c);
        const v = (cur[i] - pred) & 255;
        cand[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        bestType = type;
        best.set(cand);
      }
    }
    const o = y * (rowBytes + 1);
    raw[o] = bestType;
    raw.set(best, o + 1);
    [prev, cur] = [cur, prev];
  }
  return concat([
    SIGNATURE,
    ihdr(width, height, 8, alpha ? 6 : 2),
    ...ancillary(meta),
    chunk('IDAT', zlibSync(raw, { level })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

export interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  colourType: number;
  dpi?: [number, number];
  iccp?: Uint8Array;
  /** Colour type with alpha, or a tRNS chunk. */
  mayHaveAlpha: boolean;
}

export function isPng(b: Uint8Array): boolean {
  return b.length > 8 && SIGNATURE.every((v, i) => b[i] === v);
}

/** Read the header and the ancillary chunks we keep (pHYs, iCCP). */
export function readPngInfo(b: Uint8Array): PngInfo | null {
  if (!isPng(b) || b.length < 33) return null;
  const info: PngInfo = {
    width: readU32(b, 16),
    height: readU32(b, 20),
    bitDepth: b[24],
    colourType: b[25],
    mayHaveAlpha: b[25] === 4 || b[25] === 6,
  };
  let o = 8;
  while (o + 8 <= b.length) {
    const len = readU32(b, o);
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    const data = b.subarray(o + 8, o + 8 + len);
    if (type === 'pHYs' && len === 9 && data[8] === 1) {
      info.dpi = [readU32(data, 0) * 0.0254, readU32(data, 4) * 0.0254];
    } else if (type === 'iCCP') {
      info.iccp = data.slice();
    } else if (type === 'tRNS') {
      info.mayHaveAlpha = true;
    } else if (type === 'IDAT' || type === 'IEND') {
      break;
    }
    o += 12 + len;
  }
  return info;
}

/** Insert or replace ancillary chunks just after IHDR (e.g. when an optimiser dropped them). */
export function withChunks(png: Uint8Array, meta: PngMeta): Uint8Array {
  const add = ancillary(meta);
  if (!add.length || !isPng(png)) return png;
  const drop = new Set<string>();
  if (meta.dpi) drop.add('pHYs');
  if (meta.iccp) drop.add('iCCP');
  const parts: Uint8Array[] = [SIGNATURE];
  let o = 8;
  while (o + 8 <= png.length) {
    const len = readU32(png, o);
    const type = String.fromCharCode(png[o + 4], png[o + 5], png[o + 6], png[o + 7]);
    if (!drop.has(type)) parts.push(png.subarray(o, o + 12 + len));
    if (type === 'IHDR') parts.push(...add);
    o += 12 + len;
  }
  return concat(parts);
}
