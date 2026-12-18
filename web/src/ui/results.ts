/** One row of the results list: a file waiting, being worked on, done or failed. */
import type { ErrorCode, JobOptions, JobResult, Note, Stage } from '../messages';
import { bytes, num, percentSaved, t, type Key } from './i18n';
import { countUp, motionOK, swapText } from './motion';

export type State = 'queued' | 'working' | 'done' | 'error';

export interface Entry {
  id: number;
  file: File;
  options: JobOptions;
  state: State;
  stage?: Stage;
  result?: JobResult;
  /** The file to save (the original itself when it could not be made smaller). */
  out?: File;
  error?: ErrorCode;
  /** Results of "Choose folder" are written straight into its "compressed" folder. */
  folder?: FileSystemDirectoryHandle;
  /** Writing into that folder failed: the result can still be saved by hand. */
  folderFailed?: boolean;
  saved: boolean;
  thumbUrl?: string;
  el: HTMLLIElement;
}

const STAGE_PROGRESS: Record<Stage, number> = { decode: 10, analyse: 35, encode: 60, optimise: 75 };

const ERROR_KEYS: Record<ErrorCode, Key> = {
  unsupported: 'err_unsupported',
  tiff: 'err_tiff',
  decode: 'err_decode',
  memory: 'err_memory',
  internal: 'err_internal',
};

const NOTE_KEYS: Record<Note, Key> = {
  'not-optimised': 'note_not_optimised',
  'webp-as-png': 'note_webp_as_png',
  'converted-to-jpeg': 'note_converted_to_jpeg',
  'jpeg-fallback': 'note_jpeg_fallback',
};

export interface RowActions {
  compare(entry: Entry): void;
  save(entry: Entry): void;
  retry(entry: Entry): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** The parts of a row that stay in place, so their changes can animate. */
interface Parts {
  thumb: HTMLDivElement;
  name: HTMLParagraphElement;
  progress: HTMLDivElement;
  bar: HTMLDivElement;
  fill: HTMLSpanElement;
  stage: HTMLSpanElement;
  info: HTMLDivElement;
  actions: HTMLDivElement;
}

const PARTS = new WeakMap<HTMLLIElement, Parts>();

function partsOf(li: HTMLLIElement): Parts {
  const known = PARTS.get(li);
  if (known) return known;
  const thumb = el('div', 'thumb');
  const body = el('div', 'entry-body');
  const name = el('p', 'name');
  const progress = el('div', 'progress-row');
  const bar = el('div', 'bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const fill = el('span', 'fill');
  bar.append(fill);
  const stage = el('span', 'stage');
  progress.append(bar, stage);
  const info = el('div', 'info');
  body.append(name, progress, info);
  const actions = el('div', 'entry-actions');
  li.replaceChildren(thumb, body, actions);
  const parts = { thumb, name, progress, bar, fill, stage, info, actions };
  PARTS.set(li, parts);
  return parts;
}

/** Placeholder lines that shimmer while the file is worked on. */
function skeleton(): HTMLElement[] {
  return [el('span', 'sk-line'), el('span', 'sk-line short')];
}

/** Redraw one row from its entry. Cheap enough to call on every stage change. */
export function renderEntry(entry: Entry, actions: RowActions): void {
  const li = entry.el;
  const changed = li.dataset.state !== entry.state;
  li.className = changed ? 'entry changed' : 'entry';
  li.dataset.state = entry.state;
  const p = partsOf(li);
  const busy = entry.state === 'queued' || entry.state === 'working';

  // Thumbnail: shimmers until the result's preview is ready, then fades in.
  p.thumb.classList.toggle('shimmer', busy);
  if (entry.thumbUrl) {
    let img = p.thumb.querySelector('img');
    if (!img || img.src !== entry.thumbUrl) {
      img = el('img');
      img.alt = '';
      img.decoding = 'async';
      const shown = img;
      if (motionOK()) shown.addEventListener('load', () => shown.classList.add('loaded'));
      else shown.classList.add('loaded');
      img.src = entry.thumbUrl;
      p.thumb.replaceChildren(img);
    }
  } else {
    p.thumb.replaceChildren();
  }

  p.name.replaceChildren(el('span', 'in-name', entry.file.name));
  if (entry.out && entry.out.name !== entry.file.name) {
    p.name.append(el('span', 'arrow', ' → '), el('span', 'out-name', entry.out.name));
  }

  // Progress: a bar that fills smoothly; a moving stripe while waiting.
  p.progress.hidden = !busy;
  if (busy) {
    const label = t(entry.stage ? (`stage_${entry.stage}` as Key) : 'stage_queued');
    const working = entry.state === 'working';
    const value = working ? STAGE_PROGRESS[entry.stage ?? 'decode'] : 0;
    p.bar.classList.toggle('indeterminate', !working);
    p.fill.style.setProperty('--p', `${value}%`);
    if (working) p.bar.setAttribute('aria-valuenow', String(value));
    else p.bar.removeAttribute('aria-valuenow');
    p.bar.setAttribute('aria-label', `${entry.file.name}: ${label}`);
    swapText(p.stage, label);
  } else {
    p.fill.style.setProperty('--p', '100%');
  }

  const r = entry.result;
  const info: HTMLElement[] = [];
  if (entry.state === 'done' && r) {
    const sizes = el('p', 'sizes');
    sizes.append(`${bytes(r.inBytes)} → ${bytes(r.outBytes)}`);
    if (!r.unchanged) {
      const saved = el('strong', 'saved');
      const pct = percentSaved(r.inBytes, r.outBytes);
      const format = (n: number) => t('smaller', { p: n });
      if (changed) countUp(saved, pct, format);
      else saved.textContent = format(pct);
      sizes.append(' · ', saved);
    }
    info.push(sizes);
    const facts: string[] = [`${num(r.width)} × ${num(r.height)}`];
    if (r.paletteSize && entry.options.action === 'compress') {
      facts.unshift(
        t(entry.options.mode === 'gray' ? 'summary_shades' : 'summary_colors', {
          n: r.paletteSize,
        }),
      );
    }
    info.push(el('p', 'facts', facts.join(' · ')));
    if (r.unchanged) info.push(el('p', 'note', t('unchanged')));
    for (const n of r.notes) info.push(el('p', 'note', t(NOTE_KEYS[n])));
    if (entry.folder && entry.saved) info.push(el('p', 'note ok', `✓ ${t('in_folder')}`));
    if (entry.folderFailed) info.push(el('p', 'error', t('folder_error')));
  } else if (entry.state === 'error') {
    const msg = el('p', 'error', t(ERROR_KEYS[entry.error ?? 'internal']));
    msg.setAttribute('role', 'alert');
    info.push(msg);
  } else if (changed) {
    info.push(...skeleton());
  }
  if (info.length || !busy) p.info.replaceChildren(...info);

  const buttons: HTMLElement[] = [];
  if (entry.state === 'done' && entry.out) {
    const compare = button(t('compare'), 'button small', () => actions.compare(entry));
    compare.setAttribute('aria-label', `${t('compare')}: ${entry.file.name}`);
    buttons.push(compare);
    if (!entry.folder || entry.folderFailed) {
      const save = button(t('save'), 'button small primary', () => actions.save(entry));
      save.setAttribute('aria-label', `${t('save')}: ${entry.out.name}`);
      buttons.push(save);
    }
  } else if (entry.state === 'error' && (entry.error === 'memory' || entry.error === 'internal')) {
    buttons.push(button(t('retry'), 'button small', () => actions.retry(entry)));
  }
  p.actions.replaceChildren(...buttons);
}
