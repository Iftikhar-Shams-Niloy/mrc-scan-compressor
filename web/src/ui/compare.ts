/**
 * Compare a result with its original: both drawn at the original's size, at
 * 100% (one image pixel per CSS pixel) or fitted to the screen. Tapping the
 * image, or Space, switches between them in place.
 */
import { t } from './i18n';
import { swapText } from './motion';

function $<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export interface CompareItem {
  title: string;
  original: Blob;
  result: Blob;
  /** Size of the original, upright. */
  width: number;
  height: number;
}

export class CompareDialog {
  private readonly dialog = $<HTMLDialogElement>('compare');
  private readonly titleEl = $<HTMLElement>('compare-title');
  private readonly view = $<HTMLElement>('cmp-view');
  private readonly stage = $<HTMLElement>('cmp-stage');
  private readonly imgOriginal = $<HTMLImageElement>('cmp-img-original');
  private readonly imgResult = $<HTMLImageElement>('cmp-img-result');
  private readonly badge = $<HTMLElement>('cmp-badge');
  private readonly message = $<HTMLElement>('cmp-message');
  private readonly btnResult = $<HTMLButtonElement>('cmp-result');
  private readonly btnOriginal = $<HTMLButtonElement>('cmp-original');
  private readonly btnFull = $<HTMLButtonElement>('cmp-full');
  private readonly btnFit = $<HTMLButtonElement>('cmp-fit');
  private urls: string[] = [];
  private showingOriginal = false;
  private fit = false;
  private item: CompareItem | null = null;

  constructor() {
    $<HTMLButtonElement>('cmp-close').addEventListener('click', () => this.dialog.close());
    // A click outside the panel lands on the dialog itself (its backdrop):
    // close, but only when the press started there too, so a drag that ends
    // outside the image does not.
    let downOnBackdrop = false;
    this.dialog.addEventListener('pointerdown', (e) => {
      downOnBackdrop = e.target === this.dialog;
    });
    this.dialog.addEventListener('click', (e) => {
      if (downOnBackdrop && e.target === this.dialog) this.dialog.close();
      downOnBackdrop = false;
    });
    // Let the closing fade finish before the images go (unless it was reopened).
    this.dialog.addEventListener('close', () =>
      setTimeout(() => {
        if (!this.dialog.open) this.release();
      }, 300),
    );
    this.btnResult.addEventListener('click', () => this.show(false));
    this.btnOriginal.addEventListener('click', () => this.show(true));
    this.btnFull.addEventListener('click', () => this.zoom(false));
    this.btnFit.addEventListener('click', () => this.zoom(true));
    this.view.addEventListener('click', () => this.toggle());
    this.view.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.toggle();
      }
    });
    this.imgOriginal.addEventListener('error', () => {
      if (!this.imgOriginal.getAttribute('src')) return;
      this.btnOriginal.disabled = true;
      this.show(false);
      this.message.textContent = t('original_unavailable');
    });
  }

  open(item: CompareItem): void {
    this.release();
    this.item = item;
    const original = URL.createObjectURL(item.original);
    const result = item.result === item.original ? original : URL.createObjectURL(item.result);
    this.urls = [...new Set([original, result])];
    this.titleEl.textContent = item.title;
    this.message.textContent = '';
    this.btnOriginal.disabled = false;
    this.imgOriginal.src = original;
    this.imgResult.src = result;
    this.imgOriginal.alt = `${t('show_original')}: ${item.title}`;
    this.imgResult.alt = `${t('show_result')}: ${item.title}`;
    this.show(false);
    this.zoom(this.fit);
    this.dialog.showModal();
    this.view.scrollTo(0, 0);
    this.view.focus();
  }

  private toggle(): void {
    if (!this.btnOriginal.disabled) this.show(!this.showingOriginal);
  }

  private show(original: boolean): void {
    this.showingOriginal = original;
    // The result stays underneath, so the switch never flashes blank.
    this.imgOriginal.hidden = !original;
    this.btnOriginal.setAttribute('aria-pressed', String(original));
    this.btnResult.setAttribute('aria-pressed', String(!original));
    swapText(this.badge, t(original ? 'show_original' : 'show_result'));
  }

  private zoom(fit: boolean): void {
    this.fit = fit;
    this.view.classList.toggle('fit', fit);
    this.view.classList.toggle('full', !fit);
    this.btnFit.setAttribute('aria-pressed', String(fit));
    this.btnFull.setAttribute('aria-pressed', String(!fit));
    if (fit || !this.item) {
      this.stage.style.removeProperty('width');
      this.stage.style.removeProperty('height');
    } else {
      this.stage.style.width = `${this.item.width}px`;
      this.stage.style.height = `${this.item.height}px`;
    }
  }

  /** Re-label after a language change. */
  relabel(): void {
    this.show(this.showingOriginal);
  }

  private release(): void {
    this.imgOriginal.removeAttribute('src');
    this.imgResult.removeAttribute('src');
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    this.item = null;
  }
}
