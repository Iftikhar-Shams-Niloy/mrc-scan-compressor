/**
 * The processing worker: decode -> compress or resize -> encode -> optimise,
 * off the main thread so the page never freezes. One job at a time; the page
 * queues them.
 */
import { encodeBmp } from './core/bmp';
import { mozjpegSettings, patchJpeg } from './core/jpegq';
import type { Pixels } from './core/palette';
import {
  compressPixels,
  flattenOnWhite,
  hasTransparency,
  readMeta,
  scaleDpi,
  scalePixels,
  type SourceMeta,
} from './core/pipeline';
import { encodeRgbaPng, readPngInfo, withChunks, type PngMeta } from './core/png';
import { thumbnail, thumbnailIndexed } from './core/resize';
import { MAX_CANVAS_AREA, drawToPixels } from './decode';
import type { ErrorCode, FromWorker, JobOptions, JobResult, Note, ToWorker } from './messages';

const THUMB = 160;

class JobError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

function post(msg: FromWorker, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer });
}

const waitingForPixels = new Map<number, (px: Pixels | null) => void>();

self.addEventListener('message', (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'job') void run(m.id, m.file, m.options);
  else if (m.type === 'pixels')
    waitingForPixels.get(m.id)?.({
      width: m.width,
      height: m.height,
      data: new Uint8ClampedArray(m.data),
    });
  else waitingForPixels.get(m.id)?.(null);
});

// ------------------------------------------------------------------ decoding
async function decode(id: number, file: Blob, flatten: boolean): Promise<Pixels> {
  if (typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        return drawToPixels(
          bmp,
          bmp.width,
          bmp.height,
          flatten,
          (w, h) => new OffscreenCanvas(w, h),
        );
      } finally {
        bmp.close();
      }
    } catch (err) {
      if (isMemoryError(err)) throw err;
      // Some browsers can't decode this format in a worker: let the page try.
    }
  }
  const px = await new Promise<Pixels | null>((resolve) => {
    waitingForPixels.set(id, resolve);
    post({ type: 'need-pixels', id, flatten });
  });
  waitingForPixels.delete(id);
  if (!px) throw new JobError('decode');
  return px;
}

// ------------------------------------------------------------------ encoders (loaded on first use)
/*
 * oxipng, single-threaded. jSquash's default entry also bundles a multi-threaded
 * build, but that needs SharedArrayBuffer, i.e. COOP/COEP headers, which GitHub
 * Pages cannot send: it would only be dead weight in the download and cache.
 */
type Oxipng = typeof import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js');
let oxipng: Promise<Oxipng> | undefined;
let mozjpeg: Promise<typeof import('@jsquash/jpeg/encode')> | undefined;

/** Lossless PNG optimisation; null when WebAssembly is unavailable. */
async function optimisePng(png: Uint8Array, level: number): Promise<Uint8Array | null> {
  try {
    oxipng ??= import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js').then(async (m) => {
      await m.default();
      return m;
    });
    const { optimise } = await oxipng;
    return optimise(png, level, false, false);
  } catch (err) {
    if (isMemoryError(err)) throw err;
    return null;
  }
}

function imageData(px: Pixels): ImageData {
  const d = px.data;
  const clamped =
    d instanceof Uint8ClampedArray ? d : new Uint8ClampedArray(d.buffer, d.byteOffset, d.length);
  return new ImageData(clamped as Uint8ClampedArray<ArrayBuffer>, px.width, px.height);
}

async function encodeMozJpeg(px: Pixels, settings: object): Promise<Uint8Array | null> {
  try {
    mozjpeg ??= import('@jsquash/jpeg/encode');
    const { default: encode } = await mozjpeg;
    return new Uint8Array(await encode(imageData(px), settings));
  } catch (err) {
    if (isMemoryError(err)) throw err;
    return null;
  }
}

/** The browser's own encoder (WEBP, or JPEG as a fallback); null if it can't. */
async function canvasEncode(px: Pixels, type: string, quality: number): Promise<Uint8Array | null> {
  if (typeof OffscreenCanvas === 'undefined' || px.width * px.height > MAX_CANVAS_AREA) return null;
  const canvas = new OffscreenCanvas(px.width, px.height);
  try {
    canvas.getContext('2d')!.putImageData(imageData(px), 0, 0);
    const blob = await canvas.convertToBlob({ type, quality });
    return blob.type === type ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** An ArrayBuffer holding exactly these bytes (for transfer or WASM input). */
function exact(b: Uint8Array): ArrayBuffer {
  return b.byteOffset === 0 &&
    b.byteLength === b.buffer.byteLength &&
    b.buffer instanceof ArrayBuffer
    ? b.buffer
    : (b.slice().buffer as ArrayBuffer);
}

function isMemoryError(err: unknown): boolean {
  return err instanceof RangeError || /memory|allocation/i.test(String(err));
}

// ------------------------------------------------------------------ the job
interface Output {
  data: Uint8Array;
  mime: string;
  ext: string;
  notes: Note[];
}

async function savePng(
  id: number,
  px: Pixels,
  alpha: boolean,
  meta: PngMeta,
  level: number,
  notes: Note[],
): Promise<Output> {
  const raw = encodeRgbaPng(px, alpha, meta);
  post({ type: 'progress', id, stage: 'optimise' });
  let png = await optimisePng(raw, level);
  if (!png) {
    png = raw;
    notes.push('not-optimised');
  } else if ((meta.dpi && !readPngInfo(png)?.dpi) || (meta.iccp && !readPngInfo(png)?.iccp)) {
    png = withChunks(png, meta);
  }
  return { data: png, mime: 'image/png', ext: 'png', notes };
}

async function resizeOnly(
  id: number,
  small: Pixels,
  alpha: boolean,
  meta: SourceMeta,
  o: JobOptions,
): Promise<Output> {
  const dpi = scaleDpi(meta.dpi, o.scale);
  post({ type: 'progress', id, stage: 'encode' });
  const notes: Note[] = [];

  if (meta.format === 'png')
    return savePng(id, small, alpha, { dpi, iccp: meta.png?.iccp }, o.oxipngLevel, notes);
  if (meta.format === 'bmp')
    return { data: encodeBmp(small, dpi), mime: 'image/bmp', ext: 'bmp', notes };
  if (meta.format === 'webp') {
    const webp = await canvasEncode(small, 'image/webp', 0.85);
    if (webp) return { data: webp, mime: 'image/webp', ext: 'webp', notes };
    return savePng(id, small, alpha, { dpi }, o.oxipngLevel, ['webp-as-png']);
  }
  // JPEG keeps its quality; HEIC/AVIF can't be written by browsers, so they become JPEG.
  if (meta.format !== 'jpeg') notes.push('converted-to-jpeg');
  if (alpha) flattenOnWhite(small);
  const settings = mozjpegSettings(meta.jpeg ?? null);
  let jpg = await encodeMozJpeg(small, settings);
  if (!jpg) {
    jpg = await canvasEncode(small, 'image/jpeg', settings.quality / 100);
    if (!jpg) return savePng(id, small, false, { dpi }, o.oxipngLevel, notes);
    notes.push('jpeg-fallback');
  }
  return {
    data: patchJpeg(jpg, { dpi, icc: meta.jpeg?.icc }),
    mime: 'image/jpeg',
    ext: 'jpg',
    notes,
  };
}

async function run(id: number, file: Blob, o: JobOptions): Promise<void> {
  const t0 = performance.now();
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const meta = readMeta(bytes);
    if (meta.format === 'tiff') throw new JobError('tiff');
    if (meta.format === 'gif' || meta.format === 'unknown') throw new JobError('unsupported');

    post({ type: 'progress', id, stage: 'decode' });
    const compress = o.action === 'compress';
    const px = await decode(id, file, compress);
    const inWidth = px.width;
    const inHeight = px.height;

    let out: Output;
    let width: number;
    let height: number;
    let paletteSize: number | undefined;
    let thumbPx: Pixels;
    if (compress) {
      flattenOnWhite(px);
      const c = compressPixels(px, o, meta.dpi, (stage) => post({ type: 'progress', id, stage }));
      const q = c.quantised;
      ({ width, height } = q);
      paletteSize = q.stats.paletteSize;
      thumbPx = thumbnailIndexed(q.indices, q.palette, width, height, THUMB);
      post({ type: 'progress', id, stage: 'optimise' });
      const notes: Note[] = [];
      let png = await optimisePng(c.png, o.oxipngLevel);
      if (!png) {
        png = c.png;
        notes.push('not-optimised');
      } else if (c.dpi && !readPngInfo(png)?.dpi) {
        png = withChunks(png, { dpi: c.dpi });
      }
      out = { data: png, mime: 'image/png', ext: 'png', notes };
    } else {
      const alpha = meta.format !== 'jpeg' && hasTransparency(px);
      post({ type: 'progress', id, stage: 'analyse' });
      const small = scalePixels(px, o.scale, alpha);
      ({ width, height } = small);
      thumbPx = thumbnail(small, THUMB);
      out = await resizeOnly(id, small, alpha, meta, o);
    }

    const thumb = encodeRgbaPng(thumbPx, false);
    const unchanged = out.data.length >= bytes.length;
    const data = unchanged ? new ArrayBuffer(0) : exact(out.data);
    const result: JobResult = {
      data,
      mime: out.mime,
      ext: out.ext,
      unchanged,
      inBytes: bytes.length,
      outBytes: unchanged ? bytes.length : out.data.length,
      inWidth,
      inHeight,
      width: unchanged ? inWidth : width,
      height: unchanged ? inHeight : height,
      paletteSize,
      notes: unchanged ? [] : out.notes,
      thumb: exact(thumb),
      ms: Math.round(performance.now() - t0),
    };
    post({ type: 'done', id, result }, [result.data, result.thumb]);
  } catch (err) {
    const code: ErrorCode =
      err instanceof JobError ? err.code : isMemoryError(err) ? 'memory' : 'internal';
    post({ type: 'error', id, code, detail: String(err) });
  }
}
