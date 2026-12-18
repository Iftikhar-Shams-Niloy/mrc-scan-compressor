/** Test-only helpers: decode fixtures in Node, run WebAssembly codecs, CLI option parsing. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import decodeJpeg, { init as initJpegDecode } from '@jsquash/jpeg/decode';
import encodeJpeg, { init as initJpegEncode } from '@jsquash/jpeg/encode';
import { init as initOxipng } from '@jsquash/oxipng/optimise';
import { readJpegInfo } from '../src/core/jpegq';
import type { Pixels } from '../src/core/palette';
import type { ProcessOptions } from '../src/core/pipeline';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const FIXTURES = resolve(here, '../../tests/fixtures');

export interface ExpectedResult {
  action: 'compress' | 'resize';
  width: number;
  height: number;
  palette_size?: number;
  ink_fraction?: number;
  coloured_fraction?: number;
  palette?: string[];
  format?: string;
  output_bytes: number;
}
export interface ExpectedFixture {
  input: {
    bytes: number;
    width: number;
    height: number;
    format: string;
    dpi: [number, number] | null;
    jpeg_quality: number | null;
  };
  results: Record<string, ExpectedResult>;
}
export const EXPECTED = JSON.parse(readFileSync(resolve(FIXTURES, 'expected.json'), 'utf8')) as {
  option_sets: string[];
  fixtures: Record<string, ExpectedFixture>;
};

export function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(FIXTURES, name)));
}

function wasm(pkgPath: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(require.resolve(pkgPath)));
}

let jpegReady: Promise<void> | undefined;
function jpegCodecs() {
  jpegReady ??= (async () => {
    await initJpegDecode(new WebAssembly.Module(wasm('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm')));
    await initJpegEncode(new WebAssembly.Module(wasm('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')));
  })();
  return jpegReady;
}

/** Apply an EXIF orientation (1..8) to RGBA pixels, like ImageOps.exif_transpose. */
export function orient(px: Pixels, o: number): Pixels {
  if (o <= 1 || o > 8) return px;
  const { width: w, height: h, data } = px;
  const swap = o >= 5;
  const W = swap ? h : w;
  const H = swap ? w : h;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let X: number;
      let Y: number;
      switch (o) {
        case 2:
          [X, Y] = [w - 1 - x, y];
          break;
        case 3:
          [X, Y] = [w - 1 - x, h - 1 - y];
          break;
        case 4:
          [X, Y] = [x, h - 1 - y];
          break;
        case 5:
          [X, Y] = [y, x];
          break;
        case 6:
          [X, Y] = [h - 1 - y, x];
          break;
        case 7:
          [X, Y] = [h - 1 - y, w - 1 - x];
          break;
        default:
          [X, Y] = [y, w - 1 - x];
          break; // 8
      }
      out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (Y * W + X) * 4);
    }
  }
  return { width: W, height: H, data: out };
}

/** Decode a fixture to upright RGBA, the way a browser hands it to the worker. */
export async function decodeFixture(name: string): Promise<{ px: Pixels; bytes: Uint8Array }> {
  const bytes = fixtureBytes(name);
  if (name.endsWith('.png')) {
    const png = PNG.sync.read(Buffer.from(bytes));
    return { bytes, px: { width: png.width, height: png.height, data: new Uint8Array(png.data) } };
  }
  await jpegCodecs();
  const img = await decodeJpeg(bytes.slice().buffer);
  const px = { width: img.width, height: img.height, data: new Uint8Array(img.data.buffer) };
  return { bytes, px: orient(px, readJpegInfo(bytes)?.orientation ?? 1) };
}

let oxi: ReturnType<typeof initOxipng> | undefined;
export async function optimisePng(png: Uint8Array, level: number): Promise<Uint8Array> {
  oxi ??= initOxipng(wasm('@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'));
  const { optimise } = await oxi;
  return optimise(png, level, false, false);
}

export async function mozjpeg(px: Pixels, settings: object): Promise<Uint8Array> {
  await jpegCodecs();
  const image = { width: px.width, height: px.height, data: new Uint8ClampedArray(px.data) };
  return new Uint8Array(await encodeJpeg(image as unknown as ImageData, settings));
}

/** Parse an option set exactly as the CLI's parse_args does. */
export function cliOptions(text: string): ProcessOptions {
  const opts: ProcessOptions = { action: 'compress', colors: 0, mode: 'color', scale: 100 };
  let pct = false;
  let other = false;
  for (const a of text === 'default' ? [] : text.split(/\s+/)) {
    if (a.endsWith('%')) {
      opts.scale = Number(a.slice(0, -1));
      pct = true;
    } else if (a.startsWith('colors=')) {
      opts.colors = Number(a.slice(7));
      other = true;
    } else if (a === 'gray' || a === 'bw' || a === 'color') {
      opts.mode = a;
      other = true;
    } else {
      throw new Error(`unknown option ${a}`);
    }
  }
  if (!opts.colors) opts.colors = opts.mode === 'gray' ? 8 : 16;
  opts.action = pct && !other ? 'resize' : 'compress';
  return opts;
}
