/**
 * Getting results out: download links, a ZIP of everything, the share sheet
 * (the reliable way on iPhone), and writing into a "compressed" folder where the
 * File System Access API exists (Chrome/Edge on the desktop).
 */
import { zipSync } from 'fflate';

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: {
      id?: string;
      mode?: 'read' | 'readwrite';
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

export const OUT_DIR = 'compressed';
/** Images to pick up from a folder. TIFF is included so its row can explain why it fails. */
export const IMAGE_EXT = /\.(jpe?g|png|webp|bmp|heic|heif|avif|tiff?)$/i;

/** iPhone/iPad, including iPadOS that pretends to be a Mac. */
export function isIOS(): boolean {
  return (
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

/** Downloads are unreliable in iOS (WebKit bugs 275288, 290847): share instead. */
export function preferShare(files: File[]): boolean {
  return isIOS() && canShareFiles(files);
}

export function canShareFiles(files: File[]): boolean {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files });
  } catch {
    return false;
  }
}

/** Open the share sheet. Resolves false if the user cancelled. */
export async function shareFiles(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files });
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return false;
    throw err;
  }
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Store-only ZIP: the files are already compressed, deflating again wastes time. */
export async function zip(files: File[]): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) entries[f.name] = new Uint8Array(await f.arrayBuffer());
  const bytes = zipSync(entries, { level: 0 });
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

export function canPickFolder(): boolean {
  return typeof window.showDirectoryPicker === 'function' && window.isSecureContext;
}

export interface FolderJob {
  file: File;
  /** Where results go: the "compressed" subfolder. */
  out: FileSystemDirectoryHandle;
}

/**
 * Ask for a folder, like running the CLI inside it. Returns its images, minus
 * those that already have a result in "compressed" (as the CLI skips them).
 */
export async function pickFolder(): Promise<{
  name: string;
  jobs: FolderJob[];
  skipped: number;
} | null> {
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await window.showDirectoryPicker!({ id: 'scans', mode: 'readwrite' });
  } catch {
    return null; // cancelled
  }
  const out = await dir.getDirectoryHandle(OUT_DIR, { create: true });
  const done = new Set<string>();
  for await (const [name, handle] of out.entries())
    if (handle.kind === 'file') done.add(name.toLowerCase());
  const jobs: FolderJob[] = [];
  let skipped = 0;
  const files: File[] = [];
  for await (const handle of dir.values()) {
    if (handle.kind === 'file' && IMAGE_EXT.test(handle.name)) {
      files.push(await (handle as FileSystemFileHandle).getFile());
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  for (const file of files) {
    const stem = file.name.replace(/\.[^.]+$/, '').toLowerCase();
    if (done.has(file.name.toLowerCase()) || done.has(`${stem}.png`)) skipped++;
    else jobs.push({ file, out });
  }
  return { name: dir.name, jobs, skipped };
}

export async function writeToFolder(dir: FileSystemDirectoryHandle, file: File): Promise<void> {
  const handle = await dir.getFileHandle(file.name, { create: true });
  const w = await handle.createWritable();
  try {
    await w.write(file);
  } finally {
    await w.close();
  }
}

/**
 * Output names like the CLI: "<name>.png" for compressed files, with
 * "<name>_<ext>.png" when scan.jpg and scan.png sit side by side.
 */
export class Names {
  private used = new Set<string>();

  take(original: string, ext: string | null): string {
    const dot = original.lastIndexOf('.');
    const stem = dot > 0 ? original.slice(0, dot) : original;
    const srcExt = dot > 0 ? original.slice(dot + 1).toLowerCase() : '';
    let name = ext === null ? original : `${stem}.${ext}`;
    if (this.used.has(name.toLowerCase()) && ext !== null) name = `${stem}_${srcExt}.${ext}`;
    for (let n = 2; this.used.has(name.toLowerCase()); n++) {
      name = ext === null ? `${stem} (${n}).${srcExt}` : `${stem} (${n}).${ext}`;
    }
    this.used.add(name.toLowerCase());
    return name;
  }

  clear(): void {
    this.used.clear();
  }
}
