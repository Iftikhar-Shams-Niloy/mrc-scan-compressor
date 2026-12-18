/**
 * Parity with the Python CLI, the reference implementation. tools/reference.py
 * ran the CLI on every fixture with every option set and wrote expected.json;
 * here the TypeScript core does the same work and must land within tolerance.
 */
import { describe, expect, it } from 'vitest';
import { mozjpegSettings, patchJpeg, readJpegInfo } from '../src/core/jpegq';
import type { Pixels } from '../src/core/palette';
import {
  compressPixels,
  flattenOnWhite,
  hasTransparency,
  readMeta,
  scaleDpi,
  scalePixels,
} from '../src/core/pipeline';
import { encodeRgbaPng, readPngInfo, withChunks } from '../src/core/png';
import { EXPECTED, cliOptions, decodeFixture, mozjpeg, optimisePng } from './helpers';

const OXIPNG_LEVEL = 4; // what the web app uses on desktop

const decoded = new Map<string, Promise<{ px: Pixels; bytes: Uint8Array }>>();
async function fixture(name: string) {
  if (!decoded.has(name)) decoded.set(name, decodeFixture(name));
  const { px, bytes } = await decoded.get(name)!;
  return { bytes, px: { ...px, data: px.data.slice() } }; // a fresh copy: flattening is in place
}

/** Output size must be within 10% of the CLI's (a few dozen bytes of slack for tiny files). */
function expectSizeClose(actual: number, expected: number, tolerance = 0.1) {
  const slack = Math.max(expected * tolerance, 64);
  expect(Math.abs(actual - expected), `${actual} B vs CLI ${expected} B`).toBeLessThanOrEqual(
    slack,
  );
}

for (const [name, fx] of Object.entries(EXPECTED.fixtures)) {
  describe(name, () => {
    for (const optText of EXPECTED.option_sets) {
      const want = fx.results[optText];
      const opts = cliOptions(optText);

      it(`${optText}: matches the CLI`, async () => {
        const { px, bytes } = await fixture(name);
        const meta = readMeta(bytes);
        expect([px.width, px.height]).toEqual([fx.input.width, fx.input.height]); // EXIF applied

        if (opts.action === 'compress') {
          flattenOnWhite(px);
          const out = compressPixels(px, opts, meta.dpi);
          const s = out.quantised.stats;
          expect([s.width, s.height]).toEqual([want.width, want.height]);
          expect(s.paletteSize).toBe(want.palette_size);
          expect(Math.abs(s.inkFraction - want.ink_fraction!) * 100).toBeLessThanOrEqual(0.5);
          expect(Math.abs(s.colouredFraction - want.coloured_fraction!) * 100).toBeLessThanOrEqual(
            1,
          );
          let png = await optimisePng(out.png, OXIPNG_LEVEL);
          if (out.dpi) png = withChunks(png, { dpi: out.dpi });
          expectSizeClose(png.length, want.output_bytes);
          if (fx.input.dpi) {
            const dpi = readPngInfo(png)!.dpi!;
            expect(dpi[0]).toBeCloseTo((fx.input.dpi[0] * opts.scale) / 100, 0);
          }
          return;
        }

        // Resize only: same format, same size as the CLI, same JPEG quality.
        const alpha = meta.format === 'png' && hasTransparency(px);
        const small = scalePixels(px, opts.scale, alpha);
        expect([small.width, small.height]).toEqual([want.width, want.height]);
        const dpi = scaleDpi(meta.dpi, opts.scale);
        if (meta.format === 'jpeg') {
          const settings = mozjpegSettings(meta.jpeg!);
          expect(settings.quality).toBe(fx.input.jpeg_quality);
          const jpg = patchJpeg(await mozjpeg(small, settings), { dpi, icc: meta.jpeg!.icc });
          const info = readJpegInfo(jpg)!;
          expect([info.width, info.height]).toEqual([want.width, want.height]);
          expect(info.dpi).toEqual([60, 60]);
          // MozJPEG (progressive, trellis) vs libjpeg with the original tables: allow 25%.
          expectSizeClose(jpg.length, want.output_bytes, 0.25);
        } else {
          let png = encodeRgbaPng(small, alpha, { dpi, iccp: meta.png?.iccp });
          png = withChunks(await optimisePng(png, OXIPNG_LEVEL), { dpi, iccp: meta.png?.iccp });
          // Pillow's optimize=True is plain zlib; oxipng does better, never worse.
          expect(png.length).toBeLessThanOrEqual(want.output_bytes * 1.05);
        }
      });
    }
  });
}

describe('the core promise', () => {
  it('keeps the blue signature blue', async () => {
    const { px } = await fixture('deed_white.jpg');
    const { quantised: q } = compressPixels(px, { colors: 16, mode: 'color', scale: 100 });
    // Where tools/make_fixtures.py draws the signature: x 600..900, y 650..760.
    let inked = 0;
    let blue = 0;
    for (let y = 650; y < 760; y++) {
      for (let x = 600; x < 900; x++) {
        const k = q.indices[y * q.width + x] * 3;
        const [r, g, b] = [q.palette[k], q.palette[k + 1], q.palette[k + 2]];
        if (r + g + b >= 600) continue;
        inked++;
        if (b > r + 40 && b > g + 30) blue++;
      }
    }
    expect(inked).toBeGreaterThan(500);
    expect(blue / inked).toBeGreaterThan(0.6);
  });

  it('keeps the red seal red and the purple stamp purple', async () => {
    const { px } = await fixture('deed_white.jpg');
    const { quantised: q } = compressPixels(px, { colors: 16, mode: 'color', scale: 100 });
    const hue = (x: number, y: number) => {
      const k = q.indices[y * q.width + x] * 3;
      return [q.palette[k], q.palette[k + 1], q.palette[k + 2]];
    };
    const [r, g, b] = hue(770, 885); // seal disc, off the centre star
    expect(r).toBeGreaterThan(g + 60);
    expect(r).toBeGreaterThan(b + 60);
    let purple = 0;
    for (let x = 135; x < 330; x++) {
      const [pr, pg, pb] = hue(x, 735);
      if (pr + pg + pb < 600 && pb > pg + 25 && pr > pg + 10) purple++;
    }
    expect(purple).toBeGreaterThan(4);
  });
});
