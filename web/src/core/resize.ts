/**
 * High-quality downscaling: Lanczos-3, computed the way Pillow's
 * Image.resize(size, Image.LANCZOS) does it (same coefficients, same 22-bit
 * fixed-point maths, horizontal pass first), so results match the CLI.
 */
import { roundHalfEven, type Pixels } from './palette';

const PRECISION_BITS = 22;
const ONE = 1 << PRECISION_BITS;
const HALF = 1 << (PRECISION_BITS - 1);

function sinc(x: number): number {
  if (x === 0) return 1;
  x *= Math.PI;
  return Math.sin(x) / x;
}

function lanczos(x: number): number {
  return x >= -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0;
}

interface Coeffs {
  ksize: number;
  /** Per output pixel: first input pixel and number of taps. */
  bounds: Int32Array;
  /** Fixed-point weights, ksize per output pixel. */
  weights: Int32Array;
}

function coefficients(inSize: number, outSize: number): Coeffs {
  const scale = inSize / outSize;
  const filterscale = Math.max(scale, 1);
  const support = 3 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1;
  const bounds = new Int32Array(outSize * 2);
  const weights = new Int32Array(outSize * ksize);
  const tmp = new Float64Array(ksize);
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    const ss = 1 / filterscale;
    const xmin = Math.max(Math.trunc(center - support + 0.5), 0);
    const xmax = Math.min(Math.trunc(center + support + 0.5), inSize) - xmin;
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const w = lanczos((x + xmin - center + 0.5) * ss);
      tmp[x] = w;
      ww += w;
    }
    for (let x = 0; x < xmax; x++) {
      const w = ww !== 0 ? tmp[x] / ww : tmp[x];
      weights[xx * ksize + x] = w < 0 ? Math.trunc(-0.5 + w * ONE) : Math.trunc(0.5 + w * ONE);
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = xmax;
  }
  return { ksize, bounds, weights };
}

function clip8(v: number): number {
  if (v <= 0) return 0;
  const r = Math.floor(v / ONE);
  return r > 255 ? 255 : r;
}

/** Target size for a percentage, rounded like the CLI (Python's round()). */
export function scaledSize(width: number, height: number, percent: number): [number, number] {
  const s = percent / 100;
  return [Math.max(1, roundHalfEven(width * s)), Math.max(1, roundHalfEven(height * s))];
}

/**
 * Resize RGBA pixels. With alpha, colour is premultiplied while filtering (as
 * Pillow does for RGBA) so transparent areas don't bleed dark fringes.
 */
export function resize(src: Pixels, outW: number, outH: number, alpha = false): Pixels {
  const { width: w, height: h } = src;
  if (outW === w && outH === h) return { width: w, height: h, data: src.data.slice() };
  let data = src.data;
  if (alpha) data = premultiply(data);
  const channels = alpha ? 4 : 3;

  // Horizontal pass, w x h -> outW x h.
  let mid: Uint8Array | Uint8ClampedArray = data;
  if (outW !== w) {
    const { ksize, bounds, weights } = coefficients(w, outW);
    mid = new Uint8Array(outW * h * 4);
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      const orow = y * outW * 4;
      for (let xx = 0; xx < outW; xx++) {
        const xmin = bounds[xx * 2];
        const xmax = bounds[xx * 2 + 1];
        const k = xx * ksize;
        for (let c = 0; c < channels; c++) {
          let ss = HALF;
          for (let x = 0; x < xmax; x++) ss += data[row + (xmin + x) * 4 + c] * weights[k + x];
          mid[orow + xx * 4 + c] = clip8(ss);
        }
        if (!alpha) mid[orow + xx * 4 + 3] = 255;
      }
    }
  }

  // Vertical pass, outW x h -> outW x outH.
  if (outH === h) return { width: outW, height: outH, data: alpha ? unpremultiply(mid) : mid };
  const { ksize, bounds, weights } = coefficients(h, outH);
  const out = new Uint8Array(outW * outH * 4);
  const stride = outW * 4;
  for (let yy = 0; yy < outH; yy++) {
    const ymin = bounds[yy * 2];
    const ymax = bounds[yy * 2 + 1];
    const k = yy * ksize;
    const orow = yy * stride;
    for (let x = 0; x < outW; x++) {
      for (let c = 0; c < channels; c++) {
        let ss = HALF;
        let p = ymin * stride + x * 4 + c;
        for (let y = 0; y < ymax; y++, p += stride) ss += mid[p] * weights[k + y];
        out[orow + x * 4 + c] = clip8(ss);
      }
      if (!alpha) out[orow + x * 4 + 3] = 255;
    }
  }
  return { width: outW, height: outH, data: alpha ? unpremultiply(out) : out };
}

function premultiply(data: Uint8Array | Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    out[i] = Math.round((data[i] * a) / 255);
    out[i + 1] = Math.round((data[i + 1] * a) / 255);
    out[i + 2] = Math.round((data[i + 2] * a) / 255);
    out[i + 3] = a;
  }
  return out;
}

function unpremultiply(data: Uint8Array | Uint8ClampedArray): Uint8Array {
  const out = data instanceof Uint8Array ? data : new Uint8Array(data);
  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3];
    if (a && a < 255) {
      out[i] = Math.min(255, Math.round((out[i] * 255) / a));
      out[i + 1] = Math.min(255, Math.round((out[i + 1] * 255) / a));
      out[i + 2] = Math.min(255, Math.round((out[i + 2] * 255) / a));
    }
  }
  return out;
}

/** Small preview (box filter) of an RGBA image; the longest side becomes `max`. */
export function thumbnail(src: Pixels, max: number): Pixels {
  return boxThumb(src.width, src.height, max, (i, acc) => {
    const p = i * 4;
    const a = src.data[p + 3] / 255;
    acc[0] += src.data[p] * a + 255 * (1 - a);
    acc[1] += src.data[p + 1] * a + 255 * (1 - a);
    acc[2] += src.data[p + 2] * a + 255 * (1 - a);
  });
}

/** Small preview of a palette image, without expanding it to full-size RGBA first. */
export function thumbnailIndexed(
  indices: Uint8Array,
  palette: Uint8Array,
  width: number,
  height: number,
  max: number,
): Pixels {
  return boxThumb(width, height, max, (i, acc) => {
    const p = indices[i] * 3;
    acc[0] += palette[p];
    acc[1] += palette[p + 1];
    acc[2] += palette[p + 2];
  });
}

function boxThumb(
  w: number,
  h: number,
  max: number,
  add: (i: number, acc: Float64Array) => void,
): Pixels {
  const s = Math.min(1, max / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * s));
  const th = Math.max(1, Math.round(h * s));
  const out = new Uint8Array(tw * th * 4);
  const acc = new Float64Array(3);
  // Sample at most ~4x4 source pixels per thumbnail pixel: fast even for huge scans.
  for (let ty = 0; ty < th; ty++) {
    const y0 = Math.floor((ty * h) / th);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * h) / th));
    const ystep = Math.max(1, Math.floor((y1 - y0) / 4));
    for (let tx = 0; tx < tw; tx++) {
      const x0 = Math.floor((tx * w) / tw);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * w) / tw));
      const xstep = Math.max(1, Math.floor((x1 - x0) / 4));
      acc.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y += ystep) {
        for (let x = x0; x < x1; x += xstep) {
          add(y * w + x, acc);
          count++;
        }
      }
      const o = (ty * tw + tx) * 4;
      out[o] = acc[0] / count;
      out[o + 1] = acc[1] / count;
      out[o + 2] = acc[2] / count;
      out[o + 3] = 255;
    }
  }
  return { width: tw, height: th, data: out };
}
