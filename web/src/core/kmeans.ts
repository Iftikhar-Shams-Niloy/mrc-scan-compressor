/**
 * Seeded k-means++ with Lloyd iterations, a port of kmeans() in cli/scan_shrink.py.
 * Points are stored flat in a Float32Array, `dim` floats per point (1 or 3).
 */

/** Small, fast, seedable PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform random sample of at most `size` points from a stream (Algorithm R). */
export class Reservoir {
  readonly data: Float32Array;
  seen = 0;
  private readonly rng: () => number;

  constructor(
    readonly size: number,
    readonly dim: number,
    seed: number,
  ) {
    this.data = new Float32Array(size * dim);
    this.rng = mulberry32(seed);
  }

  /** Number of points held. */
  get length(): number {
    return Math.min(this.seen, this.size);
  }

  add(a: number, b = 0, c = 0): void {
    let slot = this.seen++;
    if (slot >= this.size) {
      slot = Math.floor(this.rng() * this.seen);
      if (slot >= this.size) return;
    }
    const o = slot * this.dim;
    this.data[o] = a;
    if (this.dim === 3) {
      this.data[o + 1] = b;
      this.data[o + 2] = c;
    }
  }

  points(): Float32Array {
    return this.data.subarray(0, this.length * this.dim);
  }
}

/** Number of distinct points, counting no further than `limit`. */
export function countUnique(points: Float32Array, dim: number, limit = Infinity): number {
  const seen = new Set<number | string>();
  for (let o = 0; o < points.length && seen.size < limit; o += dim) {
    seen.add(dim === 1 ? points[o] : `${points[o]},${points[o + 1]},${points[o + 2]}`);
  }
  return seen.size;
}

/** Squared norms of the centres, for the ||c||^2 - 2 x.c nearest-centre trick. */
export function centreNorms(centres: Float32Array, dim: number): Float32Array {
  const k = centres.length / dim;
  const cc = new Float32Array(k);
  for (let j = 0; j < k; j++) {
    let s = 0;
    for (let d = 0; d < dim; d++) s += centres[j * dim + d] ** 2;
    cc[j] = s;
  }
  return cc;
}

/** Index of the nearest centre to point (x0, x1, x2); first index wins ties, like argmin. */
export function nearest(
  centres: Float32Array,
  cc: Float32Array,
  dim: number,
  x0: number,
  x1 = 0,
  x2 = 0,
): number {
  const k = cc.length;
  let best = 0;
  let bestD = Infinity;
  if (dim === 1) {
    for (let j = 0; j < k; j++) {
      const d = cc[j] - 2 * x0 * centres[j];
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
  } else {
    for (let j = 0, o = 0; j < k; j++, o += 3) {
      const d = cc[j] - 2 * (x0 * centres[o] + x1 * centres[o + 1] + x2 * centres[o + 2]);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
  }
  return best;
}

/** One Lloyd assignment step for 1-D points: per-centre sums and counts. */
function accumulate1(
  points: Float32Array,
  cents: Float32Array,
  cc: Float32Array,
  sums: Float64Array,
  counts: Uint32Array,
): void {
  const k = cc.length;
  for (let i = 0; i < points.length; i++) {
    const x = points[i];
    let best = 0;
    let bestD = Infinity;
    for (let j = 0; j < k; j++) {
      const d = cc[j] - 2 * x * cents[j];
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    counts[best]++;
    sums[best] += x;
  }
}

/** One Lloyd assignment step for 3-D points. */
function accumulate3(
  points: Float32Array,
  cents: Float32Array,
  cc: Float32Array,
  sums: Float64Array,
  counts: Uint32Array,
): void {
  const k = cc.length;
  for (let o = 0; o < points.length; o += 3) {
    const x0 = points[o];
    const x1 = points[o + 1];
    const x2 = points[o + 2];
    let best = 0;
    let bestD = Infinity;
    for (let j = 0, c = 0; j < k; j++, c += 3) {
      const d = cc[j] - 2 * (x0 * cents[c] + x1 * cents[c + 1] + x2 * cents[c + 2]);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    counts[best]++;
    sums[best * 3] += x0;
    sums[best * 3 + 1] += x1;
    sums[best * 3 + 2] += x2;
  }
}

function sqDist(p: Float32Array, i: number, c: Float32Array, j: number, dim: number): number {
  let s = 0;
  for (let d = 0; d < dim; d++) {
    const v = p[i * dim + d] - c[j * dim + d];
    s += v * v;
  }
  return s;
}

/**
 * k-means++ seeding, then at most `iters` Lloyd iterations, stopping once no
 * centre moves by more than 1e-3 (numpy.allclose with atol=1e-3). k is capped at
 * the number of distinct points. Returns the centres, k * dim floats.
 */
export function kmeans(
  points: Float32Array,
  dim: number,
  k: number,
  seed = 0,
  iters = 30,
): Float32Array {
  const n = points.length / dim;
  if (n === 0) throw new Error('kmeans: no points');
  const rng = mulberry32(seed);
  k = Math.max(1, countUnique(points, dim, k));

  let cents = new Float32Array(k * dim);
  const first = Math.floor(rng() * n);
  for (let d = 0; d < dim; d++) cents[d] = points[first * dim + d];
  const d2 = new Float64Array(n);
  for (let i = 0; i < n; i++) d2[i] = sqDist(points, i, cents, 0, dim);
  for (let j = 1; j < k; j++) {
    let total = 0;
    for (let i = 0; i < n; i++) total += d2[i];
    let pick = n - 1;
    if (total > 0) {
      const r = rng() * total;
      let acc = 0;
      for (let i = 0; i < n; i++) {
        acc += d2[i];
        if (acc > r) {
          pick = i;
          break;
        }
      }
    } else {
      pick = Math.floor(rng() * n);
    }
    for (let d = 0; d < dim; d++) cents[j * dim + d] = points[pick * dim + d];
    for (let i = 0; i < n; i++) d2[i] = Math.min(d2[i], sqDist(points, i, cents, j, dim));
  }

  const sums = new Float64Array(k * dim);
  const counts = new Uint32Array(k);
  for (let it = 0; it < iters; it++) {
    const cc = centreNorms(cents, dim);
    sums.fill(0);
    counts.fill(0);
    if (dim === 1) accumulate1(points, cents, cc, sums, counts);
    else accumulate3(points, cents, cc, sums, counts);
    const next = cents.slice();
    for (let j = 0; j < k; j++) {
      if (counts[j])
        for (let d = 0; d < dim; d++) next[j * dim + d] = sums[j * dim + d] / counts[j];
    }
    let converged = true;
    for (let i = 0; i < next.length; i++) {
      if (Math.abs(next[i] - cents[i]) > 1e-3 + 1e-5 * Math.abs(cents[i])) {
        converged = false;
        break;
      }
    }
    cents = next;
    if (converged) break;
  }
  return cents;
}
