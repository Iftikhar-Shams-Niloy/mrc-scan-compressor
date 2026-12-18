/**
 * Turning a decoded image into RGBA pixels through a 2D canvas, in horizontal
 * strips when the image is bigger than the smallest canvas limit we support
 * (older iOS: 4096 x 4096 = 16,777,216 px). Used by the worker (OffscreenCanvas)
 * and, as a fallback, by the page (<img> + <canvas>).
 */
import type { Pixels } from './core/palette';

export const MAX_CANVAS_AREA = 16_777_216;

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/**
 * Draw `src` (already upright) and read its pixels. With `flatten`, transparent
 * areas are drawn on white, as the compressor wants.
 */
export function drawToPixels(
  src: CanvasImageSource,
  width: number,
  height: number,
  flatten: boolean,
  makeCanvas: (w: number, h: number) => AnyCanvas,
): Pixels {
  const stripH = Math.max(1, Math.min(height, Math.floor(MAX_CANVAS_AREA / width)));
  const canvas = makeCanvas(width, stripH);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx | null;
  if (!ctx) throw new Error('no 2d canvas');
  try {
    if (stripH === height)
      return { width, height, data: drawStrip(ctx, src, 0, width, height, flatten) };
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += stripH) {
      const h = Math.min(stripH, height - y);
      data.set(drawStrip(ctx, src, y, width, h, flatten), y * width * 4);
    }
    return { width, height, data };
  } finally {
    canvas.width = 0; // release the canvas memory now (matters on phones)
    canvas.height = 0;
  }
}

function drawStrip(
  ctx: Ctx,
  src: CanvasImageSource,
  y: number,
  w: number,
  h: number,
  flatten: boolean,
): Uint8ClampedArray {
  ctx.clearRect(0, 0, w, h);
  if (flatten) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(src, 0, y, w, h, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** Page-side decoding with an <img>, for browsers whose workers can't decode. */
export async function decodeOnPage(file: Blob, flatten: boolean): Promise<Pixels> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return drawToPixels(img, img.naturalWidth, img.naturalHeight, flatten, (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
