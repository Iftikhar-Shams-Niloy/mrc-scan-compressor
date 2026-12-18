/**
 * JPEG metadata: quantisation tables -> estimated IJG quality (so a resize-only
 * re-encode keeps the original quality), chroma subsampling, DPI, EXIF
 * orientation and the ICC profile.
 */

/** IJG (libjpeg) standard tables, natural (row-major) order. */
const STD_LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
  92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];

/** Zigzag position -> natural position (DQT tables are stored in zigzag order). */
const NATURAL_ORDER = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** The luminance table libjpeg's jpeg_set_quality(q, force_baseline=TRUE) produces, zigzag order. */
export function ijgLumaTable(quality: number): Uint16Array {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const out = new Uint16Array(64);
  for (let i = 0; i < 64; i++) {
    const v = Math.floor((STD_LUMA[NATURAL_ORDER[i]] * scale + 50) / 100);
    out[i] = Math.min(255, Math.max(1, v));
  }
  return out;
}

/**
 * Estimate the IJG quality (1..100) of a luminance quantisation table (zigzag
 * order): the quality whose standard table is closest. Exact for libjpeg files.
 */
export function estimateQuality(table: ArrayLike<number>): number {
  let best = 75;
  let bestErr = Infinity;
  for (let q = 1; q <= 100; q++) {
    const t = ijgLumaTable(q);
    let err = 0;
    for (let i = 0; i < 64; i++) err += Math.abs(t[i] - table[i]);
    if (err < bestErr) {
      bestErr = err;
      best = q;
    }
  }
  return best;
}

export interface JpegInfo {
  width: number;
  height: number;
  components: number;
  /** Sampling factors of the first (luma) component, e.g. [2, 2] for 4:2:0. */
  lumaSampling: [number, number];
  progressive: boolean;
  /** Quantisation tables by id, zigzag order. */
  qtables: Map<number, Uint16Array>;
  /** Table id used by the first component. */
  lumaTable: number;
  dpi?: [number, number];
  /** EXIF orientation, 1..8 (1 = upright). */
  orientation: number;
  /** Complete APP2 ICC_PROFILE segments (marker included), in order. */
  icc: Uint8Array[];
}

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];

function ascii(b: Uint8Array, o: number, n: number): string {
  return String.fromCharCode(...b.subarray(o, o + n));
}

export function isJpeg(b: Uint8Array): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

interface Segment {
  marker: number;
  /** Offset of the 0xFF of the marker. */
  start: number;
  /** Offset just past the segment. */
  end: number;
  /** Payload (after the 2 length bytes). */
  data: Uint8Array;
}

/** Marker segments up to the start of scan. */
function segments(b: Uint8Array): Segment[] {
  const out: Segment[] = [];
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) break;
    while (b[o + 1] === 0xff) o++; // fill bytes
    const marker = b[o + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      o += 2;
      continue;
    }
    const len = u16(b, o + 2);
    const seg = { marker, start: o, end: o + 2 + len, data: b.subarray(o + 4, o + 2 + len) };
    out.push(seg);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    o = seg.end;
  }
  return out;
}

function parseExif(d: Uint8Array, info: JpegInfo): void {
  // d starts with "Exif\0\0", then a TIFF header.
  const t = d.subarray(6);
  if (t.length < 8) return;
  const le = t[0] === 0x49;
  const r16 = (o: number) => (le ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1]);
  const r32 = (o: number) =>
    (le
      ? t[o] | (t[o + 1] << 8) | (t[o + 2] << 16) | (t[o + 3] << 24)
      : (t[o] << 24) | (t[o + 1] << 16) | (t[o + 2] << 8) | t[o + 3]) >>> 0;
  const ifd = r32(4);
  if (ifd + 2 > t.length) return;
  const n = r16(ifd);
  let xres = 0;
  let yres = 0;
  let unit = 2;
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) break;
    const tag = r16(e);
    const rational = () => {
      const off = r32(e + 8);
      return off + 8 <= t.length && r32(off + 4) ? r32(off) / r32(off + 4) : 0;
    };
    if (tag === 0x0112) info.orientation = r16(e + 8) || 1;
    else if (tag === 0x011a) xres = rational();
    else if (tag === 0x011b) yres = rational();
    else if (tag === 0x0128) unit = r16(e + 8);
  }
  if (!info.dpi && xres && yres && (unit === 2 || unit === 3)) {
    const k = unit === 3 ? 2.54 : 1;
    info.dpi = [xres * k, yres * k];
  }
}

export function readJpegInfo(b: Uint8Array): JpegInfo | null {
  if (!isJpeg(b)) return null;
  const info: JpegInfo = {
    width: 0,
    height: 0,
    components: 0,
    lumaSampling: [1, 1],
    progressive: false,
    qtables: new Map(),
    lumaTable: 0,
    orientation: 1,
    icc: [],
  };
  let exif: Uint8Array | null = null;
  for (const s of segments(b)) {
    const d = s.data;
    if (s.marker === 0xdb) {
      for (let i = 0; i < d.length;) {
        const precision = d[i] >> 4;
        const id = d[i] & 15;
        const t = new Uint16Array(64);
        for (let k = 0; k < 64; k++) t[k] = precision ? u16(d, i + 1 + k * 2) : d[i + 1 + k];
        info.qtables.set(id, t);
        i += 1 + 64 * (precision ? 2 : 1);
      }
    } else if (
      s.marker >= 0xc0 &&
      s.marker <= 0xcf &&
      s.marker !== 0xc4 &&
      s.marker !== 0xc8 &&
      s.marker !== 0xcc
    ) {
      info.progressive = s.marker === 0xc2 || s.marker === 0xc6 || s.marker === 0xca;
      info.height = u16(d, 1);
      info.width = u16(d, 3);
      info.components = d[5];
      info.lumaSampling = [d[7] >> 4, d[7] & 15];
      info.lumaTable = d[8];
    } else if (s.marker === 0xe0 && ascii(d, 0, 5) === 'JFIF\0') {
      const unit = d[7];
      const x = u16(d, 8);
      const y = u16(d, 10);
      if (unit === 1) info.dpi = [x, y];
      else if (unit === 2) info.dpi = [x * 2.54, y * 2.54];
    } else if (s.marker === 0xe1 && ascii(d, 0, 6) === 'Exif\0\0') {
      exif = d;
    } else if (s.marker === 0xe2 && ascii(d, 0, 12) === 'ICC_PROFILE\0') {
      info.icc.push(b.slice(s.start, s.end));
    }
  }
  if (exif) parseExif(exif, info);
  return info.width ? info : null;
}

/** Python's round() for the positive numbers used here. */
const round = (x: number) => {
  const r = Math.round(x);
  return x % 1 === 0.5 && r % 2 ? r - 1 : r;
};

/**
 * Put DPI into the JFIF header and copy the original ICC profile into a freshly
 * encoded JPEG (the encoder writes neither).
 */
export function patchJpeg(
  out: Uint8Array,
  opts: { dpi?: [number, number]; icc?: Uint8Array[] },
): Uint8Array {
  if (!isJpeg(out)) return out;
  const segs = segments(out);
  const jfif = segs.find((s) => s.marker === 0xe0 && ascii(s.data, 0, 5) === 'JFIF\0');
  const parts: Uint8Array[] = [out.subarray(0, 2)];
  let rest = 2;
  if (opts.dpi) {
    const x = Math.min(65535, Math.max(1, round(opts.dpi[0])));
    const y = Math.min(65535, Math.max(1, round(opts.dpi[1])));
    const app0 = Uint8Array.of(
      0xff,
      0xe0,
      0,
      16,
      74,
      70,
      73,
      70,
      0,
      1,
      1,
      1,
      x >> 8,
      x & 255,
      y >> 8,
      y & 255,
      0,
      0,
    );
    parts.push(app0);
    if (jfif && jfif.start === 2) rest = jfif.end;
  } else if (jfif && jfif.start === 2) {
    parts.push(out.subarray(2, jfif.end));
    rest = jfif.end;
  }
  for (const seg of opts.icc ?? []) parts.push(seg);
  parts.push(out.subarray(rest));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const res = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    res.set(p, o);
    o += p.length;
  }
  return res;
}

/** MozJPEG settings that reproduce the original's quality and subsampling. */
export function mozjpegSettings(info: JpegInfo | null): {
  quality: number;
  quant_table: number;
  auto_subsample: boolean;
  chroma_subsample: number;
  color_space: number;
} {
  const luma = info?.qtables.get(info.lumaTable);
  const subsampled = !info || info.lumaSampling[0] > 1 || info.lumaSampling[1] > 1;
  return {
    quality: luma ? estimateQuality(luma) : 85,
    quant_table: 0, // the JPEG Annex K tables, the ones the IJG quality scale is defined on
    auto_subsample: false,
    chroma_subsample: subsampled ? 2 : 1,
    color_space: info?.components === 1 ? 1 : 3, // GRAYSCALE : YCbCr
  };
}
