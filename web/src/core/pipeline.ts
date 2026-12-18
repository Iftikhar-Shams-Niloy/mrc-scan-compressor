/**
 * The processing steps that need no browser APIs: format sniffing, metadata,
 * alpha flattening, resizing and the palette compression itself. The worker
 * adds decoding and the WebAssembly encoders around these; the tests call them
 * directly in Node.
 */
import { readBmpDpi } from './bmp';
import { readJpegInfo, type JpegInfo } from './jpegq';
import { quantise, type Mode, type Pixels, type Quantised } from './palette';
import { encodeIndexedPng, readPngInfo, type PngInfo } from './png';
import { resize, scaledSize } from './resize';

export type Format = 'jpeg' | 'png' | 'webp' | 'bmp' | 'gif' | 'tiff' | 'heic' | 'avif' | 'unknown';

export interface ProcessOptions {
  /** compress: palette PNG. resize: same format, smaller, nothing else changed. */
  action: 'compress' | 'resize';
  /** Palette size including the white paper. */
  colors: number;
  mode: Mode;
  /** Resolution in percent, 10..100. */
  scale: number;
}

export interface SourceMeta {
  format: Format;
  dpi?: [number, number];
  jpeg?: JpegInfo | null;
  png?: PngInfo | null;
}

export function sniffFormat(b: Uint8Array): Format {
  const s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length < 12) return 'unknown';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
  if (s(0, 2) === 'BM') return 'bmp';
  if (s(0, 4) === 'GIF8') return 'gif';
  if (s(0, 4) === 'II*\0' || s(0, 4) === 'MM\0*') return 'tiff';
  if (s(4, 4) === 'ftyp') {
    const brand = s(8, 4);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return 'unknown';
}

export function readMeta(bytes: Uint8Array): SourceMeta {
  const format = sniffFormat(bytes);
  const meta: SourceMeta = { format };
  if (format === 'jpeg') {
    meta.jpeg = readJpegInfo(bytes);
    meta.dpi = meta.jpeg?.dpi;
  } else if (format === 'png') {
    meta.png = readPngInfo(bytes);
    meta.dpi = meta.png?.dpi;
  } else if (format === 'bmp') {
    meta.dpi = readBmpDpi(bytes);
  }
  return meta;
}

/** Put transparent areas on white paper, in place (like the CLI's paste onto white). */
export function flattenOnWhite(px: Pixels): void {
  const d = px.data;
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a === 255) continue;
    const k = 255 - a;
    d[i - 3] = Math.round((d[i - 3] * a + 255 * k) / 255);
    d[i - 2] = Math.round((d[i - 2] * a + 255 * k) / 255);
    d[i - 1] = Math.round((d[i - 1] * a + 255 * k) / 255);
    d[i] = 255;
  }
}

export function hasTransparency(px: Pixels): boolean {
  const d = px.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

export function scaleDpi(dpi: [number, number] | undefined, percent: number) {
  return dpi && ([dpi[0] * (percent / 100), dpi[1] * (percent / 100)] as [number, number]);
}

/** Resize to `percent` (Lanczos, like the CLI). Returns the input when percent is 100. */
export function scalePixels(px: Pixels, percent: number, alpha = false): Pixels {
  if (percent >= 100) return px;
  const [w, h] = scaledSize(px.width, px.height, percent);
  return resize(px, w, h, alpha);
}

export interface Compressed {
  quantised: Quantised;
  /** Indexed PNG, before oxipng. */
  png: Uint8Array;
  dpi?: [number, number];
}

/**
 * Palette compression of decoded pixels (alpha already flattened): optional
 * resize, then the algorithm, then an indexed PNG.
 */
export function compressPixels(
  px: Pixels,
  opts: Pick<ProcessOptions, 'colors' | 'mode' | 'scale'>,
  dpi?: [number, number],
  onStage?: (stage: 'analyse' | 'encode') => void,
): Compressed {
  const img = scalePixels(px, opts.scale);
  onStage?.('analyse');
  const quantised = quantise(img, opts);
  onStage?.('encode');
  const outDpi = scaleDpi(dpi, opts.scale);
  const png = encodeIndexedPng(quantised.indices, img.width, img.height, quantised.palette, {
    dpi: outDpi,
  });
  return { quantised, png, dpi: outDpi };
}
