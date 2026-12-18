/** 24-bit BMP writer, so "resize only" keeps a BMP a BMP (as the CLI does). */
import type { Pixels } from './palette';

export function encodeBmp(px: Pixels, dpi?: [number, number]): Uint8Array {
  const { width, height, data } = px;
  const rowBytes = (width * 3 + 3) & ~3;
  const size = 54 + rowBytes * height;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out[0] = 0x42; // "BM"
  out[1] = 0x4d;
  v.setUint32(2, size, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true); // BITMAPINFOHEADER
  v.setInt32(18, width, true);
  v.setInt32(22, height, true); // positive: bottom-up rows
  v.setUint16(26, 1, true);
  v.setUint16(28, 24, true);
  v.setUint32(34, rowBytes * height, true);
  const ppm = (d: number) => Math.round(d / 0.0254);
  v.setInt32(38, dpi ? ppm(dpi[0]) : 2835, true);
  v.setInt32(42, dpi ? ppm(dpi[1]) : 2835, true);
  for (let y = 0; y < height; y++) {
    let o = 54 + (height - 1 - y) * rowBytes;
    for (let x = 0, s = y * width * 4; x < width; x++, s += 4) {
      out[o++] = data[s + 2];
      out[o++] = data[s + 1];
      out[o++] = data[s];
    }
  }
  return out;
}

export function readBmpDpi(b: Uint8Array): [number, number] | undefined {
  if (b.length < 54 || b[0] !== 0x42 || b[1] !== 0x4d) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const x = v.getInt32(38, true);
  const y = v.getInt32(42, true);
  return x > 0 && y > 0 ? [x * 0.0254, y * 0.0254] : undefined;
}
