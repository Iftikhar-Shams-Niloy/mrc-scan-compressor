/**
 * Light or dark. public/theme.js picks the theme before the page is drawn;
 * this module keeps it in step with the header button and the system setting.
 */
export type Theme = 'light' | 'dark';

const STORE_KEY = 'mrc-scan-compressor.theme';
const system = window.matchMedia('(prefers-color-scheme: dark)');

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

/** Remember the user's choice and show it. */
export function setTheme(theme: Theme): void {
  apply(theme);
  try {
    localStorage.setItem(STORE_KEY, theme);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
}

/** Follow the system setting until the user picks a theme. */
export function watchSystemTheme(onChange: () => void): void {
  if (!document.documentElement.dataset.theme) apply(system.matches ? 'dark' : 'light');
  system.addEventListener('change', () => {
    if (saved()) return;
    apply(system.matches ? 'dark' : 'light');
    onChange();
  });
}
