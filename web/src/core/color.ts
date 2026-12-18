/**
 * Colour maths, matching cli/scan_shrink.py: sRGB (D65) <-> CIELAB with the same
 * matrix and constants as rgb_to_lab / lab_to_rgb8, and HSV value/saturation
 * quantised exactly as Pillow's "HSV" mode does it.
 */

const M = [
  0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.072175, 0.0193339, 0.119192, 0.9503041,
];
const WX = 0.95047;
const WY = 1.0;
const WZ = 1.08883;
const D = 6 / 29;
const D3 = D * D * D;
const K = 3 * D * D;
const F0 = 4 / 29;

function invert3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}
const MI = invert3(M);

/** sRGB 0..255 -> linear light, as numpy computes it on float32 input. */
export const LINEAR = new Float64Array(256);
for (let v = 0; v < 256; v++) {
  const c = Math.fround(v / 255);
  LINEAR[v] = Math.fround(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
}

const f = (t: number) => (t > D3 ? Math.cbrt(t) : t / K + F0);

/** One sRGB pixel (0..255) -> CIELAB, written to out[o..o+2]. */
export function rgbToLab(
  r: number,
  g: number,
  b: number,
  out: Float32Array | Float64Array,
  o = 0,
): void {
  const lr = LINEAR[r];
  const lg = LINEAR[g];
  const lb = LINEAR[b];
  const fx = f((M[0] * lr + M[1] * lg + M[2] * lb) / WX);
  const fy = f((M[3] * lr + M[4] * lg + M[5] * lb) / WY);
  const fz = f((M[6] * lr + M[7] * lg + M[8] * lb) / WZ);
  out[o] = 116 * fy - 16;
  out[o + 1] = 500 * (fx - fy);
  out[o + 2] = 200 * (fy - fz);
}

const finv = (t: number) => (t > D ? t * t * t : K * (t - F0));
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clip01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const to8 = (v: number) => Math.min(255, Math.max(0, Math.floor(v * 255 + 0.5)));

/** CIELAB -> sRGB 0..255 (clipped), like lab_to_rgb8. */
export function labToRgb8(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const X = finv(fy + a / 500) * WX;
  const Y = finv(fy) * WY;
  const Z = finv(fy - b / 200) * WZ;
  const lr = clip01(MI[0] * X + MI[1] * Y + MI[2] * Z);
  const lg = clip01(MI[3] * X + MI[4] * Y + MI[5] * Z);
  const lb = clip01(MI[6] * X + MI[7] * Y + MI[8] * Z);
  return [to8(gamma(lr)), to8(gamma(lg)), to8(gamma(lb))];
}

/**
 * HSV saturation 0..255 as Pillow computes it, indexed by (max << 8) | min of a
 * pixel's channels: trunc(float32((max - min) / max) * 255). HSV value is max.
 */
export const SATURATION = new Uint8Array(65536);
for (let mx = 1; mx < 256; mx++) {
  for (let mn = 0; mn < mx; mn++) {
    SATURATION[(mx << 8) | mn] = Math.trunc(Math.fround((mx - mn) / mx) * 255);
  }
}
