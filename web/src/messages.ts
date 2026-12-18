/** Messages between the page and the processing worker. */
import type { ProcessOptions } from './core/pipeline';

export interface JobOptions extends ProcessOptions {
  /** oxipng effort, 1..6. */
  oxipngLevel: number;
}

export type Stage = 'decode' | 'analyse' | 'encode' | 'optimise';

export type ErrorCode =
  | 'unsupported' // not an image format the browser can open here
  | 'tiff' // TIFF: browsers can't decode it, the CLI can
  | 'decode' // the browser failed to decode it
  | 'memory' // ran out of memory
  | 'internal';

/** Things worth telling the user about a result. */
export type Note =
  | 'not-optimised' // WebAssembly unavailable: plain (still small) PNG
  | 'webp-as-png' // browser can't write WEBP: saved as PNG
  | 'converted-to-jpeg' // HEIC/AVIF can't be written: saved as JPEG
  | 'jpeg-fallback'; // MozJPEG unavailable: the browser's own JPEG encoder

export interface JobResult {
  /** Output file. Empty when `unchanged`: then the original is the result. */
  data: ArrayBuffer;
  mime: string;
  ext: string;
  /** Output would not have been smaller: keep the original as it is. */
  unchanged: boolean;
  inBytes: number;
  outBytes: number;
  inWidth: number;
  inHeight: number;
  width: number;
  height: number;
  paletteSize?: number;
  notes: Note[];
  /** Small PNG preview of the result. */
  thumb: ArrayBuffer;
  ms: number;
}

export type ToWorker =
  | { type: 'job'; id: number; file: Blob; options: JobOptions }
  | { type: 'pixels'; id: number; width: number; height: number; data: ArrayBuffer }
  | { type: 'pixels-failed'; id: number };

export type FromWorker =
  | { type: 'progress'; id: number; stage: Stage }
  | { type: 'need-pixels'; id: number; flatten: boolean }
  | { type: 'done'; id: number; result: JobResult }
  | { type: 'error'; id: number; code: ErrorCode; detail?: string };
