/**
 * The compression algorithm, a port of quantise() in cli/scan_shrink.py:
 *
 *  1. Find the paper: pixels whose HSV value is at least the median value.
 *  2. Ink is anything clearly darker, or clearly more saturated, than the paper.
 *  3. Split the ink into neutral and coloured by CIELAB chroma.
 *  4. Give each group its own k-means palette, so a small blue signature is not
 *     swallowed by thousands of black text pixels.
 *  5. Map every pixel to a palette index; index 0 is pure white paper.
 *
 * Works on RGBA pixels whose alpha has already been flattened onto white.
 */
import { SATURATION, labToRgb8, rgbToLab } from './color';
import { Reservoir, centreNorms, kmeans, nearest } from './kmeans';

export type Mode = 'color' | 'gray' | 'bw';

export interface QuantiseOptions {
  /** Palette size including the white paper, 2..256. */
  colors: number;
  mode: Mode;
}

export interface QuantiseStats {
  width: number;
  height: number;
  paletteSize: number;
  /** Share of all pixels that are ink. */
  inkFraction: number;
  /** Share of the ink pixels that are coloured (chroma >= 14). */
  colouredFraction: number;
}

export interface Quantised {
  width: number;
  height: number;
  /** One palette index per pixel. */
  indices: Uint8Array;
  /** RGB triplets; entry 0 is white. In bw mode: [white, black]. */
  palette: Uint8Array;
  stats: QuantiseStats;
}

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

const SAMPLE = 60_000;
const INK_DARKER = 82; // (paperV - V) / 255 > 0.16  <=>  2*paperV - 2*V >= 82 (V in 0..255 levels)
const INK_SATURATED = 113; // (S - paperS) / 255 > 0.22  <=>  2*S - 2*paperS >= 113
const CHROMA2 = 14 * 14; // coloured ink: CIELAB chroma hypot(a, b) >= 14
const CACHE_SIZE = 1 << 16;

/** Value at rank `r` (0-based) of the data summarised by a 256-bin histogram. */
function rankValue(hist: Float64Array | Uint32Array, r: number): number {
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc > r) return v;
  }
  return 255;
}

/** numpy.median, doubled so it stays an integer: returns 2 * median. */
function median2(hist: Float64Array, n: number): number {
  return rankValue(hist, Math.floor((n - 1) / 2)) + rankValue(hist, Math.ceil((n - 1) / 2));
}

/** numpy.percentile(values, 50) with linear interpolation. */
function percentile50(hist: Float64Array, n: number): number {
  const pos = 0.5 * (n - 1);
  const lo = Math.floor(pos);
  const a = rankValue(hist, lo);
  const b = rankValue(hist, Math.ceil(pos));
  return a + (pos - lo) * (b - a);
}

/**
 * Decide which (max, min) channel pairs are ink. HSV value is max and saturation
 * depends only on (max, min), so the whole ink test is a 64 K-entry lookup table.
 */
export function inkTable(px: Pixels): { table: Uint8Array; inkFraction: number } {
  const { data } = px;
  const n = px.width * px.height;
  const pairs = new Uint32Array(65536);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    pairs[(mx << 8) | mn]++;
  }
  const histV = new Float64Array(256);
  for (let key = 0; key < 65536; key++) if (pairs[key]) histV[key >> 8] += pairs[key];
  const threshold = percentile50(histV, n);

  const paperV = new Float64Array(256);
  const paperS = new Float64Array(256);
  let paperN = 0;
  for (let key = 0; key < 65536; key++) {
    const c = pairs[key];
    if (c && key >> 8 >= threshold) {
      paperV[key >> 8] += c;
      paperS[SATURATION[key]] += c;
      paperN += c;
    }
  }
  const pv2 = median2(paperV, paperN);
  const ps2 = median2(paperS, paperN);

  const table = new Uint8Array(65536);
  let ink = 0;
  for (let mx = 0; mx < 256; mx++) {
    for (let mn = 0; mn <= mx; mn++) {
      const key = (mx << 8) | mn;
      if (pv2 - 2 * mx >= INK_DARKER || 2 * SATURATION[key] - ps2 >= INK_SATURATED) {
        table[key] = 1;
        ink += pairs[key];
      }
    }
  }
  return { table, inkFraction: ink / n };
}

function isInk(table: Uint8Array, r: number, g: number, b: number): boolean {
  const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
  const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
  return table[(mx << 8) | mn] === 1;
}

export function quantise(px: Pixels, opts: QuantiseOptions): Quantised {
  const { width, height, data } = px;
  const n = width * height;
  const colors = Math.max(2, Math.min(256, Math.round(opts.colors)));
  const { table, inkFraction } = inkTable(px);
  const indices = new Uint8Array(n);

  if (opts.mode === 'bw') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      indices[i] = isInk(table, data[p], data[p + 1], data[p + 2]) ? 1 : 0;
    }
    return {
      width,
      height,
      indices,
      palette: Uint8Array.of(255, 255, 255, 0, 0, 0),
      stats: { width, height, paletteSize: 2, inkFraction, colouredFraction: 0 },
    };
  }

  // Pass 2: sample the ink, split by chroma. Ink pixels are marked in `indices`
  // (any non-zero value) so pass 3 doesn't have to test them again.
  const lab = new Float64Array(3);
  const greyL = new Reservoir(SAMPLE, 1, 1);
  const allL = new Reservoir(SAMPLE, 1, 2);
  const colourLab = new Reservoir(SAMPLE, 3, 3);
  const colourMode = opts.mode === 'color';
  let inkCount = 0;
  let colouredCount = 0;
  const visit = (i: number) => {
    const p = i * 4;
    rgbToLab(data[p], data[p + 1], data[p + 2], lab);
    indices[i] = 255;
    inkCount++;
    allL.add(lab[0]);
    if (colourMode && lab[1] * lab[1] + lab[2] * lab[2] >= CHROMA2) {
      colouredCount++;
      colourLab.add(lab[0], lab[1], lab[2]);
    } else {
      greyL.add(lab[0]);
    }
  };
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (isInk(table, data[p], data[p + 1], data[p + 2])) visit(i);
  }
  if (inkCount === 0) visit(0); // blank page: pixel 0 becomes the only ink, keeps the maths happy

  // Palette budget: entry 0 is the paper.
  const nInk = colors - 1;
  let nGrey: number;
  let nCol: number;
  let split = colouredCount > 0;
  if (colouredCount === 0) {
    [nGrey, nCol] = [nInk, 0];
  } else if (colouredCount === inkCount) {
    [nGrey, nCol] = [0, nInk];
  } else {
    nGrey = Math.max(1, roundHalfEven((nInk * 7) / 15));
    nCol = Math.max(1, nInk - nGrey);
    if (nGrey + nCol > nInk) {
      [nGrey, nCol, split] = [nInk, 0, false]; // colors=2: everything goes to grey
    }
  }

  const palette: number[] = [255, 255, 255];
  let greyCentres: Float32Array = new Float32Array(0);
  let colourCentres: Float32Array = new Float32Array(0);
  if (nGrey) {
    greyCentres = kmeans((split ? greyL : allL).points(), 1, nGrey);
    for (const L of greyCentres) palette.push(...labToRgb8(L, 0, 0));
  }
  if (nCol) {
    colourCentres = kmeans(colourLab.points(), 3, nCol);
    for (let j = 0; j < colourCentres.length; j += 3) {
      palette.push(...labToRgb8(colourCentres[j], colourCentres[j + 1], colourCentres[j + 2]));
    }
  }
  const greyNorms = centreNorms(greyCentres, 1);
  const colourNorms = centreNorms(colourCentres, 3);
  const colourBase = 1 + greyNorms.length;

  // Pass 3: every ink pixel to its nearest centre in its own group. The answer
  // depends only on the colour, and scans repeat colours a lot, so remember
  // recent answers in a small direct-mapped cache.
  const cacheKey = new Int32Array(CACHE_SIZE).fill(-1);
  const cacheVal = new Uint8Array(CACHE_SIZE);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (!indices[i]) continue;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const rgb = (r << 16) | (g << 8) | b;
    const slot = (rgb ^ (rgb >>> 11) ^ (rgb >>> 19)) & (CACHE_SIZE - 1);
    if (cacheKey[slot] === rgb) {
      indices[i] = cacheVal[slot];
      continue;
    }
    rgbToLab(r, g, b, lab);
    const idx =
      nCol && (!nGrey || (split && lab[1] * lab[1] + lab[2] * lab[2] >= CHROMA2))
        ? colourBase + nearest(colourCentres, colourNorms, 3, lab[0], lab[1], lab[2])
        : 1 + nearest(greyCentres, greyNorms, 1, lab[0]);
    indices[i] = idx;
    cacheKey[slot] = rgb;
    cacheVal[slot] = idx;
  }

  return {
    width,
    height,
    indices,
    palette: Uint8Array.from(palette),
    stats: {
      width,
      height,
      paletteSize: palette.length / 3,
      inkFraction,
      colouredFraction: colouredCount / inkCount,
    },
  };
}

/** Python's round(): halves go to the even neighbour. */
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
