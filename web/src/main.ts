/**
 * The page: take files in (picker, folder, drag and drop, paste, Android share),
 * queue them for the worker, show progress and results, and get the results
 * out again (download, ZIP, share sheet, or straight into a folder).
 */
import type { JobOptions, JobResult } from './messages';
import { JobFailed, Processor, oxipngLevel } from './processor';
import {
  IMAGE_EXT,
  Names,
  canPickFolder,
  canShareFiles,
  download,
  isIOS,
  pickFolder,
  preferShare,
  shareFiles,
  writeToFolder,
  zip,
} from './save';
import { MODIFIED_HEADER, NAME_HEADER, SHARE_CACHE } from './share';
import { CompareDialog } from './ui/compare';
import { bytes, currentLang, percentSaved, setLang, t, translatePage } from './ui/i18n';
import { notice, setupInstall, setupServiceWorker } from './ui/install';
import {
  animateDetails,
  leave,
  motionOK,
  pageTransition,
  pulse,
  swapText,
  themeTransition,
} from './ui/motion';
import { renderEntry, type Entry, type RowActions } from './ui/results';
import { SettingsPanel, processOptions, sameOptions } from './ui/settings';
import { currentTheme, setTheme, watchSystemTheme } from './ui/theme';

declare const __APP_VERSION__: string;

/** iOS shares this many files per tap (each share needs its own tap). */
const SHARE_BATCH = 10;

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const processor = new Processor();
const level = oxipngLevel();
const compare = new CompareDialog();
const list = $<HTMLUListElement>('list');
const resultsSection = $('results');
const totalEl = $('total');
const saveAllBtn = $<HTMLButtonElement>('save-all');
const redoBtn = $<HTMLButtonElement>('redo');

let entries: Entry[] = [];
let nextId = 1;
/** Output names for downloads; each chosen folder gets its own. */
let names = new Names();
const folderNames = new WeakMap<FileSystemDirectoryHandle, Names>();
/** Next file to share on iOS, when there are more than SHARE_BATCH. */
let shareCursor = 0;

const settings = new SettingsPanel(() => updateHead());
const sw = setupServiceWorker(() => entries.length === 0 && !processor.busy);
setupInstall($<HTMLButtonElement>('install'));

const rowActions: RowActions = {
  compare(entry) {
    const r = entry.result!;
    compare.open({
      title: entry.out!.name,
      original: entry.file,
      result: entry.out!,
      width: r.inWidth,
      height: r.inHeight,
    });
  },
  save: (entry) => void saveOne(entry),
  retry(entry) {
    reset(entry, entry.options);
    void run(entry);
    updateHead();
  },
};

function render(entry: Entry): void {
  renderEntry(entry, rowActions);
}

// ------------------------------------------------------------------ the queue
function jobOptions(): JobOptions {
  return { ...processOptions(settings.value), oxipngLevel: level };
}

function addFiles(files: File[], folder?: FileSystemDirectoryHandle): void {
  if (!files.length) return;
  if (location.hash === '#how') location.hash = '';
  const options = jobOptions();
  files.forEach((file, i) => {
    const entry: Entry = {
      id: nextId++,
      file,
      options,
      state: 'queued',
      folder,
      saved: false,
      el: document.createElement('li'),
    };
    entries.push(entry);
    // Rows slide in one after another (see .entry in styles.css).
    entry.el.style.setProperty('--stagger', String(Math.min(i, 12)));
    list.append(entry.el);
    render(entry);
    void run(entry);
  });
  pulse(drop);
  shareCursor = 0;
  resultsSection.hidden = false;
  updateTotal();
  updateHead();
  void keepAwake();
}

function reset(entry: Entry, options: JobOptions): void {
  if (entry.thumbUrl) URL.revokeObjectURL(entry.thumbUrl);
  Object.assign(entry, {
    options,
    state: 'queued',
    stage: undefined,
    result: undefined,
    out: undefined,
    error: undefined,
    folderFailed: undefined,
    saved: false,
    thumbUrl: undefined,
  } satisfies Partial<Entry>);
  render(entry);
}

async function run(entry: Entry): Promise<void> {
  try {
    const result = await processor.process(entry.file, entry.options, (stage) => {
      if (!entries.includes(entry)) return;
      entry.state = 'working';
      entry.stage = stage;
      render(entry);
      updateTotal();
    });
    if (!entries.includes(entry)) return afterJob(); // cleared meanwhile
    entry.result = result;
    entry.out = outputFile(entry, result);
    entry.thumbUrl = URL.createObjectURL(new Blob([result.thumb], { type: 'image/png' }));
    entry.state = 'done';
    if (entry.folder) {
      try {
        await writeToFolder(entry.folder, entry.out);
        entry.saved = true;
      } catch {
        entry.folderFailed = true;
      }
    }
  } catch (err) {
    if (!entries.includes(entry)) return afterJob();
    entry.state = 'error';
    entry.error = err instanceof JobFailed ? err.code : 'internal';
  }
  render(entry);
  updateTotal();
  afterJob();
}

function afterJob(): void {
  updateHead();
  if (!processor.busy) {
    releaseWakeLock();
    sw.reloadIfPending();
  }
}

function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return ext === 'jpeg' ? 'jpg' : ext;
}

/** The file to save, named like the CLI names its results. */
function outputFile(entry: Entry, r: JobResult): File {
  let pool = names;
  if (entry.folder) {
    pool = folderNames.get(entry.folder) ?? new Names();
    folderNames.set(entry.folder, pool);
  }
  const src = entry.file;
  // Same name when the file kept its format (resize only), or could not be made smaller.
  const keepName =
    r.unchanged || (entry.options.action === 'resize' && extension(src.name) === r.ext);
  const name = pool.take(src.name, keepName ? null : r.ext);
  if (r.unchanged) {
    return name === src.name
      ? src
      : new File([src], name, { type: src.type, lastModified: src.lastModified });
  }
  return new File([r.data], name, { type: r.mime, lastModified: Date.now() });
}

// ------------------------------------------------------------------ status line and buttons
let lastTotal = '';

function updateTotal(): void {
  const n = entries.length;
  const finished = entries.filter((e) => e.state === 'done' || e.state === 'error');
  let text: string;
  if (finished.length < n) {
    text = t('total_working', { i: finished.length + 1, n });
  } else {
    const done = entries.filter((e) => e.state === 'done' && e.result);
    const before = done.reduce((s, e) => s + e.result!.inBytes, 0);
    const after = done.reduce((s, e) => s + e.result!.outBytes, 0);
    const failed = n - done.length;
    const parts: string[] = [];
    if (done.length) {
      parts.push(
        t('total_done', {
          n: done.length,
          a: bytes(before),
          b: bytes(after),
          p: percentSaved(before, after),
        }),
      );
    }
    if (failed) parts.push(t('total_failed', { n: failed }));
    text = parts.join(' ');
  }
  // Only touch the live region when the words change, so it isn't re-announced.
  if (text !== lastTotal) swapText(totalEl, (lastTotal = text));
}

/** Results that still need saving by hand (not those already written into a folder). */
function savable(): Entry[] {
  return entries.filter((e) => e.state === 'done' && e.out && (!e.folder || e.folderFailed));
}

function shareMode(items: Entry[]): boolean {
  return isIOS() && canShareFiles(items.slice(0, 1).map((e) => e.out!));
}

function updateHead(): void {
  const items = savable();
  saveAllBtn.hidden = items.length === 0;
  if (items.length > SHARE_BATCH && shareMode(items)) {
    const from = Math.min(shareCursor, items.length - 1);
    saveAllBtn.textContent = t('share_batch', {
      from: from + 1,
      to: Math.min(from + SHARE_BATCH, items.length),
      n: items.length,
    });
  } else if (shareMode(items)) {
    saveAllBtn.textContent = t(items.length === 1 ? 'save' : 'share_all');
  } else {
    saveAllBtn.textContent = t(items.length === 1 ? 'save' : 'save_zip');
  }

  // "Redo" when the settings changed since these files were done.
  const current = processOptions(settings.value);
  redoBtn.hidden =
    processor.busy ||
    !entries.some((e) => !e.folder && e.state !== 'queued' && !sameOptions(e.options, current));
}

// ------------------------------------------------------------------ saving
async function saveOne(entry: Entry): Promise<void> {
  const file = entry.out!;
  if (preferShare([file])) {
    try {
      if (await shareFiles([file])) entry.saved = true;
    } catch {
      notice('share_failed');
    }
    return;
  }
  download(file, file.name);
  entry.saved = true;
}

async function saveAll(): Promise<void> {
  const items = savable();
  if (!items.length) return;
  if (items.length === 1) return saveOne(items[0]);
  if (shareMode(items)) {
    // iPhone/iPad: downloads are unreliable there, the share sheet is not.
    if (shareCursor >= items.length) shareCursor = 0;
    const batch = items.slice(shareCursor, shareCursor + SHARE_BATCH);
    const files = batch.map((e) => e.out!);
    if (canShareFiles(files)) {
      try {
        if (await shareFiles(files)) {
          for (const e of batch) e.saved = true;
          shareCursor += batch.length;
          if (shareCursor >= items.length) shareCursor = 0;
        }
      } catch {
        notice('share_failed');
      }
      updateHead();
      return;
    }
  }
  saveAllBtn.disabled = true;
  try {
    const blob = await zip(items.map((e) => e.out!));
    download(blob, `${t('zip_name')}.zip`);
    for (const e of items) e.saved = true;
  } finally {
    saveAllBtn.disabled = false;
  }
}

function clearAll(): void {
  processor.cancelQueued();
  for (const e of entries) if (e.thumbUrl) URL.revokeObjectURL(e.thumbUrl);
  entries = [];
  names = new Names();
  shareCursor = 0;
  // Sweep the rows out, then hide the (by then empty) results.
  leave(Array.from(list.children), () => {
    if (!entries.length) resultsSection.hidden = true;
  });
  lastTotal = '';
  totalEl.textContent = '';
  afterJob();
  $('choose-images').focus();
}

function redo(): void {
  const options = jobOptions();
  names = new Names();
  shareCursor = 0;
  for (const e of entries) {
    if (e.folder) continue;
    reset(e, options);
    void run(e);
  }
  updateTotal();
  updateHead();
  void keepAwake();
}

saveAllBtn.addEventListener('click', () => void saveAll());
$('clear').addEventListener('click', clearAll);
redoBtn.addEventListener('click', redo);

// Leaving with work in progress or unsaved results loses them: ask first.
window.addEventListener('beforeunload', (e) => {
  if (processor.busy || savable().some((x) => !x.saved)) e.preventDefault();
});

// ------------------------------------------------------------------ keep the screen on while working
let wakeLock: WakeLockSentinel | null = null;

async function keepAwake(): Promise<void> {
  if (wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!processor.busy) {
      void lock.release();
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch {
    // not allowed (battery saver, iframe): processing still works
  }
}

function releaseWakeLock(): void {
  void wakeLock?.release();
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && processor.busy) void keepAwake();
});

// ------------------------------------------------------------------ getting files in
const drop = $('drop');
const fileInput = $<HTMLInputElement>('pick-files');
$('choose-images').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  addFiles(Array.from(fileInput.files ?? []));
  fileInput.value = '';
});

const folderBtn = $<HTMLButtonElement>('pick-folder');
if (canPickFolder()) {
  folderBtn.hidden = false;
  $('folder-hint').hidden = false;
}
folderBtn.addEventListener('click', async () => {
  let picked: Awaited<ReturnType<typeof pickFolder>>;
  try {
    picked = await pickFolder();
  } catch {
    notice('folder_error');
    return;
  }
  if (!picked) return;
  const { name, jobs, skipped } = picked;
  if (!jobs.length) {
    notice(['folder_nothing', { name }]);
    return;
  }
  notice(['folder_status', { name, n: jobs.length, s: skipped }], undefined, { id: 'folder' });
  addFiles(
    jobs.map((j) => j.file),
    jobs[0].out,
  );
});

// Drag and drop anywhere on the page, files or whole folders.
let dragDepth = 0;

function carriesFiles(e: DragEvent): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
}

function endDrag(): void {
  dragDepth = 0;
  drop.classList.remove('dragging');
}

window.addEventListener('dragenter', (e) => {
  if (!carriesFiles(e)) return;
  dragDepth++;
  drop.classList.add('dragging');
});
window.addEventListener('dragleave', (e) => {
  if (carriesFiles(e) && --dragDepth <= 0) endDrag();
});
window.addEventListener('dragover', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  e.dataTransfer!.dropEffect = 'copy';
});
window.addEventListener('drop', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  endDrag();
  void filesFromDrop(e.dataTransfer!).then((files) => addFiles(files));
});

async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  // Read the items now: the DataTransfer is emptied once this event is over.
  const loose: File[] = [];
  const dirs: FileSystemDirectoryEntry[] = [];
  for (const item of Array.from(dt.items)) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) dirs.push(entry as FileSystemDirectoryEntry);
    else {
      const f = item.getAsFile();
      if (f) loose.push(f);
    }
  }
  if (!loose.length && !dirs.length) loose.push(...Array.from(dt.files));
  const files = [...loose];
  for (const dir of dirs) files.push(...(await readDirectory(dir).catch(() => [])));
  return files;
}

/** The images directly inside a dropped folder, by name (like the CLI). */
async function readDirectory(dir: FileSystemDirectoryEntry): Promise<File[]> {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    all.push(...batch);
  }
  const files = await Promise.all(
    all
      .filter((e): e is FileSystemFileEntry => e.isFile && IMAGE_EXT.test(e.name))
      .map((e) => new Promise<File>((res, rej) => e.file(res, rej))),
  );
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

// Paste an image (a screenshot, or a copied file).
document.addEventListener('paste', (e) => {
  const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  e.preventDefault();
  addFiles(files);
});

/** Images shared to the installed app (Android), parked by the service worker. */
async function receiveShared(): Promise<void> {
  const url = new URL(location.href);
  if (!url.searchParams.has('shared')) return;
  url.searchParams.delete('shared');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const requests = [...(await cache.keys())].sort((a, b) => a.url.localeCompare(b.url));
    const files: File[] = [];
    for (const req of requests) {
      const res = await cache.match(req);
      await cache.delete(req);
      if (!res) continue;
      const blob = await res.blob();
      const name = decodeURIComponent(res.headers.get(NAME_HEADER) ?? '') || 'shared-image';
      const modified = Number(res.headers.get(MODIFIED_HEADER)) || Date.now();
      files.push(new File([blob], name, { type: blob.type, lastModified: modified }));
    }
    addFiles(files);
  } catch {
    // nothing usable was shared
  }
}

// ------------------------------------------------------------------ pages and language
function route(focus: boolean): void {
  const how = location.hash === '#how';
  $('app').hidden = how;
  $('how').hidden = !how;
  const link = $('how-link');
  if (how) link.setAttribute('aria-current', 'page');
  else link.removeAttribute('aria-current');
  if (!focus) return;
  window.scrollTo(0, 0);
  if (how) $(`how-title-${currentLang()}`).focus();
  else $('main').focus();
}

window.addEventListener('hashchange', () =>
  pageTransition(location.hash === '#how' ? 'to-how' : 'to-app', () => route(true)),
);

function applyLanguage(): void {
  translatePage();
  document.title = `MRC Scanned Document Image Compressor: ${t('title')}`;
  $('lang').lang = currentLang() === 'en' ? 'bn' : 'en';
  settings.render();
  compare.relabel();
  for (const e of entries) render(e);
  lastTotal = '';
  updateTotal();
  updateHead();
  labelThemeButton();
}

const themeButton = $('theme');

function labelThemeButton(): void {
  const label = t(currentTheme() === 'dark' ? 'theme_to_light' : 'theme_to_dark');
  themeButton.setAttribute('aria-label', label);
  themeButton.title = label;
}

themeButton.addEventListener('click', () => {
  themeTransition(themeButton, () => {
    setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    labelThemeButton();
  });
});
watchSystemTheme(labelThemeButton);
labelThemeButton();

$('lang').addEventListener('click', () => {
  pageTransition('lang', () => {
    setLang(currentLang() === 'en' ? 'bn' : 'en');
    applyLanguage();
  });
});

animateDetails($<HTMLDetailsElement>('settings'), $('settings-form'));

$('version').textContent = `v${__APP_VERSION__}`;
applyLanguage();
route(false);
void receiveShared();
finishBoot();

/**
 * The page starts as a shimmering skeleton (class "booting" on <html>, see
 * styles.css) until the app is ready, then the real content fades in. The
 * skeleton stays at least briefly, so it reads as a deliberate step, not a flicker.
 */
function finishBoot(): void {
  const root = document.documentElement;
  const wait = motionOK() ? Math.max(0, 500 - performance.now()) : 0;
  setTimeout(() => {
    root.classList.replace('booting', 'ready');
  }, wait);
}
