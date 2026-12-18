/**
 * The settings panel: resolution, "only reduce resolution", look (colour /
 * grayscale / black & white) and number of colours. Remembered in localStorage
 * when the browser allows it.
 */
import type { Mode } from '../core/palette';
import type { ProcessOptions } from '../core/pipeline';
import { num, t } from './i18n';
import { bumpText, swapText } from './motion';

export interface Settings {
  mode: Mode;
  /** Colours in colour mode (the CLI's default is 16). */
  colors: number;
  /** Shades in grayscale mode (the CLI's default is 8). */
  shades: number;
  /** Resolution in percent, 10..100. */
  scale: number;
  resizeOnly: boolean;
}

export const DEFAULTS: Readonly<Settings> = {
  mode: 'color',
  colors: 16,
  shades: 8,
  scale: 100,
  resizeOnly: false,
};

const STORE_KEY = 'mrc-scan-compressor.settings.v1';
const MIN_COLORS = 2;
const MAX_COLORS = 64;

function clampInt(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

function sanitise(v: Partial<Settings> | null): Settings {
  const mode: Mode = v?.mode === 'gray' || v?.mode === 'bw' ? v.mode : 'color';
  return {
    mode,
    colors: clampInt(v?.colors, MIN_COLORS, MAX_COLORS, DEFAULTS.colors),
    shades: clampInt(v?.shades, MIN_COLORS, MAX_COLORS, DEFAULTS.shades),
    scale: clampInt(v?.scale, 10, 100, DEFAULTS.scale),
    resizeOnly: v?.resizeOnly === true,
  };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return sanitise(JSON.parse(raw) as Partial<Settings>);
  } catch {
    // private mode or corrupt value: defaults
  }
  return { ...DEFAULTS };
}

function storeSettings(s: Settings): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    // not remembered; still used for this visit
  }
}

/** What the processor is asked to do, as the CLI would read these options. */
export function processOptions(s: Settings): ProcessOptions {
  const resize = s.resizeOnly && s.scale < 100;
  return {
    action: resize ? 'resize' : 'compress',
    mode: s.mode,
    colors: s.mode === 'gray' ? s.shades : s.mode === 'bw' ? 2 : s.colors,
    scale: s.scale,
  };
}

export function sameOptions(a: ProcessOptions, b: ProcessOptions): boolean {
  if (a.action !== b.action || a.scale !== b.scale) return false;
  if (a.action === 'resize') return true;
  return a.mode === b.mode && (a.mode === 'bw' || a.colors === b.colors);
}

export function summary(s: Settings): string {
  const o = processOptions(s);
  if (o.action === 'resize') return t('summary_resize', { scale: o.scale });
  const mode = t(o.mode === 'color' ? 'mode_color' : o.mode === 'gray' ? 'mode_gray' : 'mode_bw');
  if (o.mode === 'bw') return `${mode} · ${num(o.scale)}%`;
  const colors = t(o.mode === 'gray' ? 'summary_shades' : 'summary_colors', { n: o.colors });
  return t('summary_compress', { mode, colors, scale: o.scale });
}

function $<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Wire up the form. `onChange` runs after every change, with the new settings. */
export class SettingsPanel {
  private s: Settings = loadSettings();
  private readonly form = $<HTMLFormElement>('settings-form');
  private readonly colors = $<HTMLInputElement>('colors');
  private readonly colorsOut = $<HTMLOutputElement>('colors-out');
  private readonly colorsLabel = $<HTMLLabelElement>('colors-label');
  private readonly colorsField = $<HTMLElement>('colors-field');
  private readonly look = $<HTMLFieldSetElement>('look');
  private readonly scale = $<HTMLInputElement>('scale');
  private readonly scaleOut = $<HTMLOutputElement>('scale-out');
  private readonly warning = $<HTMLElement>('scale-warning');
  private readonly resizeOnly = $<HTMLInputElement>('resize-only');
  private readonly resizeHelp = $<HTMLElement>('resize-only-help');
  private readonly summaryEl = $<HTMLElement>('settings-summary');

  constructor(private readonly onChange: (s: Settings) => void) {
    this.form.addEventListener('submit', (e) => e.preventDefault());
    this.form.addEventListener('change', (e) => this.read(e.target));
    this.colors.addEventListener('input', () => this.read(this.colors));
    this.scale.addEventListener('input', () => this.read(this.scale));
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.addEventListener('click', () => {
        this.setColors(Number(b.dataset.preset));
        this.commit();
      });
    }
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-scale]')) {
      b.addEventListener('click', () => {
        this.s.scale = Number(b.dataset.scale);
        this.commit();
      });
    }
    this.render();
  }

  get value(): Settings {
    return { ...this.s };
  }

  private setColors(n: number): void {
    if (this.s.mode === 'gray') this.s.shades = n;
    else this.s.colors = n;
  }

  private read(target: EventTarget | null): void {
    const el = target as HTMLInputElement | HTMLSelectElement | null;
    if (!el) return;
    if (el.name === 'mode') {
      this.s.mode = el.value as Mode;
    } else if (el === this.colors) {
      this.setColors(Number(this.colors.value));
    } else if (el === this.scale) {
      this.s.scale = clampInt(Number(this.scale.value), 10, 100, this.s.scale);
    } else if (el === this.resizeOnly) {
      this.s.resizeOnly = this.resizeOnly.checked;
    } else {
      return;
    }
    this.commit();
  }

  private commit(): void {
    storeSettings(this.s);
    this.render();
    this.onChange(this.value);
  }

  /** Redraw everything from the settings (also after a language change). */
  render(): void {
    const s = this.s;
    for (const r of this.form.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
      r.checked = r.value === s.mode;
    }
    const resize = s.resizeOnly && s.scale < 100;
    this.look.disabled = resize;
    this.colorsField.hidden = s.mode === 'bw';
    this.colors.disabled = resize;
    const n = s.mode === 'gray' ? s.shades : s.colors;
    this.colors.value = String(n);
    bumpText(this.colorsOut, num(n));
    swapText(this.colorsLabel, t(s.mode === 'gray' ? 'shades' : 'colors'));
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.textContent = num(Number(b.dataset.preset));
      b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === n));
      b.disabled = resize;
    }

    // Resolution, with digits in the current language.
    const percent = `${num(s.scale)}%`;
    this.scale.value = String(s.scale);
    this.scale.setAttribute('aria-valuetext', percent);
    bumpText(this.scaleOut, percent);
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-scale]')) {
      b.textContent = `${num(Number(b.dataset.scale))}%`;
      b.setAttribute('aria-pressed', String(Number(b.dataset.scale) === s.scale));
    }
    this.warning.hidden = s.scale >= 35;

    // Remembered while at 100%, but shown off: it only means something below 100%.
    this.resizeOnly.checked = resize;
    this.resizeOnly.disabled = s.scale >= 100;
    swapText(this.resizeHelp, t(s.scale >= 100 ? 'resize_only_needs' : 'resize_only_help'));
    swapText(this.summaryEl, summary(s));
  }
}
