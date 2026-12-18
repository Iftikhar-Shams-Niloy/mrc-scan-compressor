/** One row of the results list: a file waiting, being worked on, done or failed. */
import type { ErrorCode, JobOptions, JobResult, Note, Stage } from '../messages';
import { bytes, num, percentSaved, t, type Key } from './i18n';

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

/** Redraw one row from its entry. Cheap enough to call on every stage change. */
export function renderEntry(entry: Entry, actions: RowActions): void {
  const li = entry.el;
  li.className = 'entry';
  li.dataset.state = entry.state;

  const thumb = el('div', 'thumb');
  if (entry.thumbUrl) {
    const img = el('img');
    img.src = entry.thumbUrl;
    img.alt = '';
    img.decoding = 'async';
    thumb.append(img);
  }

  const body = el('div', 'entry-body');
  const name = el('p', 'name');
  name.append(el('span', 'in-name', entry.file.name));
  if (entry.out && entry.out.name !== entry.file.name) {
    name.append(el('span', 'arrow', ' → '), el('span', 'out-name', entry.out.name));
  }
  body.append(name);

  const r = entry.result;
  if (entry.state === 'done' && r) {
    const sizes = el('p', 'sizes');
    sizes.append(`${bytes(r.inBytes)} → ${bytes(r.outBytes)}`);
    if (!r.unchanged) {
      sizes.append(
        ' · ',
        el('strong', 'saved', t('smaller', { p: percentSaved(r.inBytes, r.outBytes) })),
      );
    }
    body.append(sizes);
    const facts: string[] = [`${num(r.width)} × ${num(r.height)}`];
    if (r.paletteSize && entry.options.action === 'compress') {
      facts.unshift(
        t(entry.options.mode === 'gray' ? 'summary_shades' : 'summary_colors', {
          n: r.paletteSize,
        }),
      );
    }
    body.append(el('p', 'facts', facts.join(' · ')));
    if (r.unchanged) body.append(el('p', 'note', t('unchanged')));
    for (const n of r.notes) body.append(el('p', 'note', t(NOTE_KEYS[n])));
    if (entry.folder && entry.saved) body.append(el('p', 'note ok', `✓ ${t('in_folder')}`));
    if (entry.folderFailed) body.append(el('p', 'error', t('folder_error')));
  } else if (entry.state === 'error') {
    const msg = el('p', 'error', t(ERROR_KEYS[entry.error ?? 'internal']));
    msg.setAttribute('role', 'alert');
    body.append(msg);
  } else {
    const label = t(entry.stage ? (`stage_${entry.stage}` as Key) : 'stage_queued');
    const bar = el('progress');
    bar.max = 100;
    if (entry.state === 'working') bar.value = STAGE_PROGRESS[entry.stage ?? 'decode'];
    else bar.removeAttribute('value');
    bar.setAttribute('aria-label', `${entry.file.name}: ${label}`);
    const row = el('div', 'progress-row');
    row.append(bar, el('span', 'stage', label));
    body.append(row);
  }

  const buttons = el('div', 'entry-actions');
  if (entry.state === 'done' && entry.out) {
    const compare = button(t('compare'), 'button small', () => actions.compare(entry));
    compare.setAttribute('aria-label', `${t('compare')}: ${entry.file.name}`);
    buttons.append(compare);
    if (!entry.folder || entry.folderFailed) {
      const save = button(t('save'), 'button small primary', () => actions.save(entry));
      save.setAttribute('aria-label', `${t('save')}: ${entry.out.name}`);
      buttons.append(save);
    }
  } else if (entry.state === 'error' && (entry.error === 'memory' || entry.error === 'internal')) {
    buttons.append(button(t('retry'), 'button small', () => actions.retry(entry)));
  }

  li.replaceChildren(thumb, body, buttons);
}
