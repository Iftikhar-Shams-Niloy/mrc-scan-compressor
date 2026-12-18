/**
 * The settings panel: look (colour / grayscale / black & white), number of
 * colours, resolution and "only reduce resolution". Remembered in localStorage
 * when the browser allows it.
 */
import type { Mode } from '../core/palette';
import type { ProcessOptions } from '../core/pipeline';
import { num, t } from './i18n';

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
const SCALES = [100, 90, 80, 70, 60, 50];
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
  private readonly scale = $<HTMLSelectElement>('scale');
  private readonly customWrap = $<HTMLElement>('custom-wrap');
  private readonly custom = $<HTMLInputElement>('scale-custom');
  private readonly warning = $<HTMLElement>('scale-warning');
  private readonly resizeOnly = $<HTMLInputElement>('resize-only');
  private readonly resizeHelp = $<HTMLElement>('resize-only-help');
  private readonly summaryEl = $<HTMLElement>('settings-summary');
  /** The custom field stays open once chosen, even if it holds e.g. 70. */
  private customChosen = !SCALES.includes(this.s.scale);

  constructor(private readonly onChange: (s: Settings) => void) {
    this.form.addEventListener('submit', (e) => e.preventDefault());
    this.form.addEventListener('change', (e) => this.read(e.target));
    this.colors.addEventListener('input', () => this.read(this.colors));
    this.custom.addEventListener('input', () => {
      if (this.custom.value !== '' && this.custom.validity.valid) this.read(this.custom);
    });
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.addEventListener('click', () => {
        this.setColors(Number(b.dataset.preset));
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
      if (this.scale.value === 'custom') {
        this.customChosen = true;
        this.render();
        this.custom.focus();
        return;
      }
      this.customChosen = false;
      this.s.scale = Number(this.scale.value);
    } else if (el === this.custom) {
      const n = clampInt(Number(this.custom.value), 10, 100, this.s.scale);
      this.s.scale = n;
      if (el.type === 'number' && document.activeElement !== this.custom)
        this.custom.value = String(n);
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
    this.colorsOut.value = num(n);
    this.colorsLabel.textContent = t(s.mode === 'gray' ? 'shades' : 'colors');
    for (const b of this.form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.textContent = num(Number(b.dataset.preset));
      b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === n));
      b.disabled = resize;
    }

    // Resolution choices, with digits in the current language.
    const options = [
      ...SCALES.map((v) => [String(v), v === 100 ? t('res_full') : `${num(v)}%`]),
      ['custom', t('res_custom')],
    ];
    this.scale.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    const custom = this.customChosen || !SCALES.includes(s.scale);
    this.scale.value = custom ? 'custom' : String(s.scale);
    this.customWrap.hidden = !custom;
    if (document.activeElement !== this.custom) this.custom.value = String(s.scale);
    this.warning.hidden = s.scale >= 50;

    // Remembered while at 100%, but shown off: it only means something below 100%.
    this.resizeOnly.checked = resize;
    this.resizeOnly.disabled = s.scale >= 100;
    this.resizeHelp.textContent = t(s.scale >= 100 ? 'resize_only_needs' : 'resize_only_help');
    this.summaryEl.textContent = summary(s);
  }
}
