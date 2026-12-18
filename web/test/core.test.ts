import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { encodeBmp, readBmpDpi } from '../src/core/bmp';
import { SATURATION, labToRgb8, rgbToLab } from '../src/core/color';
import {
  estimateQuality,
  ijgLumaTable,
  mozjpegSettings,
  patchJpeg,
  readJpegInfo,
} from '../src/core/jpegq';
import { Reservoir, kmeans, mulberry32 } from '../src/core/kmeans';
import { quantise, roundHalfEven, type Pixels } from '../src/core/palette';
import { flattenOnWhite, sniffFormat } from '../src/core/pipeline';
import { encodeIndexedPng, encodeRgbaPng, readPngInfo, withChunks } from '../src/core/png';
import { resize, scaledSize, thumbnail, thumbnailIndexed } from '../src/core/resize';
import { fixtureBytes } from './helpers';

function solid(w: number, h: number, rgba: number[]): Pixels {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width: w, height: h, data };
}

describe('color', () => {
  it('converts sRGB to CIELAB like rgb_to_lab', () => {
    const lab = new Float64Array(3);
    rgbToLab(255, 255, 255, lab);
    expect(lab[0]).toBeCloseTo(100, 2);
    expect(Math.abs(lab[1]) + Math.abs(lab[2])).toBeLessThan(0.02);
    rgbToLab(255, 0, 0, lab);
    expect([...lab].map((v) => +v.toFixed(1))).toEqual([53.2, 80.1, 67.2]);
    rgbToLab(0, 0, 255, lab);
    expect([...lab].map((v) => +v.toFixed(1))).toEqual([32.3, 79.2, -107.9]);
  });

  it('converts back to sRGB within one level', () => {
    const lab = new Float64Array(3);
    for (const rgb of [
      [0, 0, 0],
      [255, 255, 255],
      [35, 60, 175],
      [110, 48, 150],
      [190, 32, 42],
    ]) {
      rgbToLab(rgb[0], rgb[1], rgb[2], lab);
      const back = labToRgb8(lab[0], lab[1], lab[2]);
      back.forEach((v, i) => expect(Math.abs(v - rgb[i])).toBeLessThanOrEqual(1));
    }
  });

  it('quantises HSV saturation exactly like Pillow (truncation, not rounding)', () => {
    const s = (mx: number, mn: number) => SATURATION[(mx << 8) | mn];
    expect(s(255, 0)).toBe(255);
    expect(s(200, 200)).toBe(0);
    expect(s(200, 100)).toBe(127);
    expect(s(7, 3)).toBe(145); // 145.71..., Pillow truncates
    expect(s(10, 8)).toBe(51);
  });
});

describe('kmeans', () => {
  it('is deterministic and finds separated clusters', () => {
    const rng = mulberry32(42);
    const pts = new Float32Array(3000);
    for (let i = 0; i < pts.length; i++) pts[i] = [10, 50, 90][i % 3] + (rng() - 0.5) * 4;
    const a = kmeans(pts, 1, 3);
    const b = kmeans(pts, 1, 3);
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y).map(Math.round)).toEqual([10, 50, 90]);
  });

  it('caps k at the number of distinct points', () => {
    expect(kmeans(Float32Array.of(5, 5, 5, 7), 1, 4)).toHaveLength(2);
    expect(kmeans(Float32Array.of(1, 2, 3, 1, 2, 3), 3, 8)).toHaveLength(3);
  });

  it('reservoir keeps everything until full, then a fixed-size sample', () => {
    const r = new Reservoir(5, 1, 1);
    for (let i = 0; i < 3; i++) r.add(i);
    expect([...r.points()]).toEqual([0, 1, 2]);
    for (let i = 3; i < 1000; i++) r.add(i);
    expect(r.length).toBe(5);
    expect(new Set(r.points()).size).toBe(5);
  });
});

describe('palette', () => {
  const doc = (): Pixels => {
    const px = solid(40, 40, [245, 244, 240, 255]);
    for (let y = 5; y < 15; y++)
      for (let x = 5; x < 35; x++) px.data.set([20, 20, 25, 255], (y * 40 + x) * 4);
    for (let y = 20; y < 30; y++)
      for (let x = 5; x < 35; x++) px.data.set([35, 60, 175, 255], (y * 40 + x) * 4);
    return px;
  };

  it('turns paper white and keeps ink colours', () => {
    const q = quantise(doc(), { colors: 16, mode: 'color' });
    expect(q.indices[0]).toBe(0);
    expect([...q.palette.subarray(0, 3)]).toEqual([255, 255, 255]);
    const blue = q.indices[25 * 40 + 20] * 3;
    expect(q.palette[blue + 2]).toBeGreaterThan(q.palette[blue] + 80);
    expect(q.stats.inkFraction).toBeCloseTo(600 / 1600, 5);
    expect(q.stats.colouredFraction).toBeCloseTo(0.5, 5);
  });

  it('bw gives a two-entry palette', () => {
    const q = quantise(doc(), { colors: 16, mode: 'bw' });
    expect([...q.palette]).toEqual([255, 255, 255, 0, 0, 0]);
    expect(q.indices[10 * 40 + 10]).toBe(1);
    expect(q.indices[0]).toBe(0);
  });

  it('gray has no colour and colors=2 still works', () => {
    const g = quantise(doc(), { colors: 8, mode: 'gray' });
    for (let i = 0; i < g.palette.length; i += 3) {
      expect(g.palette[i]).toBe(g.palette[i + 1]);
      expect(g.palette[i + 1]).toBe(g.palette[i + 2]);
    }
    expect(quantise(doc(), { colors: 2, mode: 'color' }).stats.paletteSize).toBe(2);
  });

  it('survives pure-white paper and blank pages', () => {
    const white = solid(20, 20, [255, 255, 255, 255]);
    const q = quantise(white, { colors: 16, mode: 'color' });
    expect(q.stats.inkFraction).toBe(0);
    expect(q.stats.paletteSize).toBe(2);
    const page = solid(20, 20, [255, 255, 255, 255]);
    page.data.set([0, 0, 0, 255], 4 * 50);
    expect(quantise(page, { colors: 16, mode: 'color' }).indices[50]).toBe(1);
  });

  it('rounds like Python', () => {
    expect([0.5, 1.5, 2.5, 6.5, 7.000001].map(roundHalfEven)).toEqual([0, 2, 2, 6, 7]);
  });
});

describe('png', () => {
  it('writes indexed PNGs at 1, 2, 4 and 8 bits that decode to the same pixels', () => {
    const rng = mulberry32(7);
    for (const n of [2, 3, 16, 40]) {
      const w = 13;
      const h = 7;
      const palette = Uint8Array.from({ length: n * 3 }, () => Math.floor(rng() * 256));
      const idx = Uint8Array.from({ length: w * h }, () => Math.floor(rng() * n));
      const bytes = encodeIndexedPng(idx, w, h, palette, { dpi: [300, 300] });
      expect(bytes[24]).toBe(n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8);
      const png = PNG.sync.read(Buffer.from(bytes));
      for (let i = 0; i < w * h; i++) {
        expect([...png.data.subarray(i * 4, i * 4 + 3)]).toEqual([
          ...palette.subarray(idx[i] * 3, idx[i] * 3 + 3),
        ]);
      }
      expect(readPngInfo(bytes)!.dpi![0]).toBeCloseTo(300, 1);
    }
  });

  it('writes truecolour PNGs with and without alpha', () => {
    const rng = mulberry32(3);
    const px: Pixels = {
      width: 9,
      height: 5,
      data: Uint8Array.from({ length: 180 }, () => Math.floor(rng() * 256)),
    };
    const rgba = PNG.sync.read(Buffer.from(encodeRgbaPng(px, true)));
    expect([...rgba.data]).toEqual([...px.data]);
    const rgb = PNG.sync.read(Buffer.from(encodeRgbaPng(px, false)));
    for (let i = 0; i < 45; i++) expect(rgb.data[i * 4 + 1]).toBe(px.data[i * 4 + 1]);
  });

  it('puts pHYs back after an optimiser removed it', () => {
    const bytes = encodeIndexedPng(new Uint8Array(4), 2, 2, Uint8Array.of(1, 2, 3), {});
    expect(readPngInfo(bytes)!.dpi).toBeUndefined();
    const fixed = withChunks(bytes, { dpi: [72, 72] });
    expect(readPngInfo(fixed)!.dpi![1]).toBeCloseTo(72, 1);
    expect(PNG.sync.read(Buffer.from(fixed)).width).toBe(2);
  });
});

describe('jpegq', () => {
  it('recovers the quality of libjpeg tables', () => {
    for (let q = 1; q <= 100; q++) {
      const t = ijgLumaTable(q);
      expect(ijgLumaTable(estimateQuality(t))).toEqual(t);
    }
  });

  it('reads the fixtures: quality, subsampling, DPI, orientation', () => {
    const cases: [string, number, number][] = [
      ['deed_white.jpg', 88, 1],
      ['certificate_cream.jpg', 85, 1],
      ['stamp_paper.jpg', 90, 1],
      ['sideways_exif.jpg', 88, 6],
    ];
    for (const [name, quality, orientation] of cases) {
      const info = readJpegInfo(fixtureBytes(name))!;
      expect(mozjpegSettings(info).quality).toBe(quality);
      expect(info.orientation).toBe(orientation);
      expect(info.dpi).toEqual([120, 120]);
      expect(info.lumaSampling).toEqual([2, 2]);
    }
  });

  it('writes DPI and copies the ICC profile into a new JPEG', () => {
    const icc = Uint8Array.of(
      0xff,
      0xe2,
      0,
      16,
      ...[...'ICC_PROFILE\0'].map((c) => c.charCodeAt(0)),
      1,
      1,
    );
    const fake = Uint8Array.of(
      0xff,
      0xd8,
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
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0xff,
      0xc0,
      0,
      11,
      8,
      0,
      4,
      0,
      6,
      1,
      1,
      0x11,
      0,
      0xff,
      0xda,
      0,
      2,
      0xff,
      0xd9,
    );
    const out = patchJpeg(fake, { dpi: [149.5, 60], icc: [icc] });
    const info = readJpegInfo(out)!;
    expect(info.dpi).toEqual([150, 60]); // Python rounds half to even
    expect(info.icc).toHaveLength(1);
    expect([info.width, info.height]).toEqual([6, 4]);
  });
});

describe('resize', () => {
  it('sizes like the CLI', () => {
    expect(scaledSize(1000, 1414, 50)).toEqual([500, 707]);
    expect(scaledSize(5, 3, 50)).toEqual([2, 2]); // 2.5 -> 2, 1.5 -> 2
    expect(scaledSize(10, 10, 1)).toEqual([1, 1]);
  });

  it('keeps flat colour flat and premultiplies alpha', () => {
    const out = resize(solid(30, 20, [200, 100, 50, 255]), 11, 7);
    expect([out.width, out.height]).toEqual([11, 7]);
    for (let i = 0; i < out.data.length; i += 4)
      expect([...out.data.subarray(i, i + 4)]).toEqual([200, 100, 50, 255]);
    const half = solid(20, 20, [0, 0, 0, 0]);
    for (let i = 0; i < 200; i++) half.data.set([255, 0, 0, 255], i * 4);
    const r = resize(half, 10, 10, true);
    for (let i = 0; i < r.data.length; i += 4)
      if (r.data[i + 3] > 8) expect(r.data[i]).toBeGreaterThan(240);
  });

  it('makes thumbnails', () => {
    expect(thumbnail(solid(1000, 500, [9, 9, 9, 255]), 100).width).toBe(100);
    const t = thumbnailIndexed(new Uint8Array(400), Uint8Array.of(255, 255, 255), 20, 20, 8);
    expect([t.width, t.height, t.data[0]]).toEqual([8, 8, 255]);
  });
});

describe('pipeline', () => {
  it('sniffs formats by content, not by name', () => {
    expect(sniffFormat(fixtureBytes('deed_white.jpg'))).toBe('jpeg');
    expect(sniffFormat(fixtureBytes('tiny.png'))).toBe('png');
    const ascii = (s: string) =>
      Uint8Array.from([...s.padEnd(16, '\0')].map((c) => c.charCodeAt(0)));
    expect(sniffFormat(ascii('II*\0'))).toBe('tiff');
    expect(sniffFormat(ascii('MM\0*'))).toBe('tiff');
    expect(sniffFormat(ascii('GIF89a'))).toBe('gif');
    expect(sniffFormat(ascii('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(sniffFormat(ascii('\0\0\0\x18ftypheic'))).toBe('heic');
    expect(sniffFormat(ascii('hello world'))).toBe('unknown');
    expect(sniffFormat(encodeBmp(solid(2, 2, [0, 0, 0, 255])))).toBe('bmp');
  });

  it('flattens transparency onto white', () => {
    const px = solid(2, 1, [0, 0, 0, 0]);
    px.data.set([0, 0, 0, 128], 4);
    flattenOnWhite(px);
    expect([...px.data]).toEqual([255, 255, 255, 255, 127, 127, 127, 255]);
  });

  it('writes BMPs with DPI', () => {
    const bmp = encodeBmp(solid(3, 2, [10, 20, 30, 255]), [200, 200]);
    expect(bmp.length).toBe(54 + 12 * 2);
    expect(readBmpDpi(bmp)![0]).toBeCloseTo(200, 0);
    expect([...bmp.subarray(54, 57)]).toEqual([30, 20, 10]); // BGR
  });
});
