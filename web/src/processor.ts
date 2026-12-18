/**
 * Page side of the worker: a queue that processes one file at a time (memory-
 * safe on phones), reports progress, and keeps going when a file fails.
 */
import { decodeOnPage } from './decode';
import type { ErrorCode, FromWorker, JobOptions, JobResult, Stage, ToWorker } from './messages';

export class JobFailed extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
  ) {
    super(code);
  }
}

interface Item {
  id: number;
  file: Blob;
  options: JobOptions;
  onStage: (stage: Stage) => void;
  resolve: (r: JobResult) => void;
  reject: (e: JobFailed) => void;
}

export class Processor {
  private worker: Worker | null = null;
  private queue: Item[] = [];
  private current: Item | null = null;
  private nextId = 1;

  /** Queue a file; resolves when it is done, rejects with JobFailed. */
  process(file: Blob, options: JobOptions, onStage: (s: Stage) => void): Promise<JobResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, file, options, onStage, resolve, reject });
      this.pump();
    });
  }

  /** Forget queued (not yet started) jobs. */
  cancelQueued(): void {
    for (const item of this.queue.splice(0)) item.reject(new JobFailed('internal', 'cancelled'));
  }

  get busy(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  private spawn(): Worker {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (e: MessageEvent<FromWorker>) => this.onMessage(e.data));
    // A crashed worker (usually out of memory on a phone): fail this file, start afresh.
    w.addEventListener('error', (e) => {
      e.preventDefault();
      this.fail(new JobFailed('memory', e.message));
      w.terminate();
      if (this.worker === w) this.worker = null;
      this.pump();
    });
    return w;
  }

  private send(msg: ToWorker, transfer: Transferable[] = []): void {
    this.worker ??= this.spawn();
    this.worker.postMessage(msg, transfer);
  }

  private pump(): void {
    if (this.current || !this.queue.length) return;
    this.current = this.queue.shift()!;
    const { id, file, options } = this.current;
    this.send({ type: 'job', id, file, options });
  }

  private finish(): void {
    this.current = null;
    // Let the page breathe (repaint, GC) between files.
    setTimeout(() => this.pump(), 0);
  }

  private fail(err: JobFailed): void {
    if (!this.current) return;
    this.current.reject(err);
    this.finish();
  }

  private async onMessage(m: FromWorker): Promise<void> {
    const item = this.current;
    if (!item || m.id !== item.id) return;
    switch (m.type) {
      case 'progress':
        item.onStage(m.stage);
        break;
      case 'need-pixels':
        try {
          const px = await decodeOnPage(item.file, m.flatten);
          const data = px.data.buffer as ArrayBuffer;
          this.send({ type: 'pixels', id: m.id, width: px.width, height: px.height, data }, [data]);
        } catch {
          this.send({ type: 'pixels-failed', id: m.id });
        }
        break;
      case 'done':
        item.resolve(m.result);
        this.finish();
        break;
      case 'error':
        this.fail(new JobFailed(m.code, m.detail));
        break;
    }
  }
}

/**
 * oxipng effort. Level 2 is as small as 3 and within 0.5% of 4, at a third of the
 * time; level 1 is ~1% larger again but faster still, for phones and small CPUs.
 */
export function oxipngLevel(): number {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    userAgentData?: { mobile: boolean };
  };
  const mobile =
    nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  const cores = nav.hardwareConcurrency || 2;
  const memory = nav.deviceMemory ?? 4;
  return mobile || cores <= 4 || memory <= 2 ? 1 : 2;
}
