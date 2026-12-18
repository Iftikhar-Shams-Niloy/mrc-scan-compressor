/**
 * Small animation helpers. Every one of them does nothing (and changes happen
 * at once) when the system asks for reduced motion.
 */
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function motionOK(): boolean {
  return !reduced.matches;
}

const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Set an element's text; if it changed, fade the new text in. */
export function swapText(el: HTMLElement, text: string): void {
  if (el.textContent === text) return;
  el.textContent = text;
  if (!motionOK()) return;
  el.animate(
    [
      { opacity: 0, transform: 'translateY(-3px)' },
      { opacity: 1, transform: 'none' },
    ],
    {
      duration: 220,
      easing: EASE_OUT,
    },
  );
}

/** Set a number's text; if it changed, give it a little bump. */
export function bumpText(el: HTMLElement, text: string): void {
  if (el.textContent === text) return;
  el.textContent = text;
  if (!motionOK()) return;
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], {
    duration: 240,
    easing: 'ease-out',
  });
}

/** A short pulse, e.g. the drop zone taking in files. */
export function pulse(el: HTMLElement, scale = 1.02): void {
  if (!motionOK()) return;
  el.animate(
    [{ transform: 'scale(1)' }, { transform: `scale(${scale})` }, { transform: 'scale(1)' }],
    { duration: 380, easing: EASE_OUT },
  );
}

/** Count a number up to its value, writing it with `format` on every frame. */
export function countUp(el: HTMLElement, to: number, format: (n: number) => string): void {
  el.textContent = format(to);
  if (!motionOK() || to <= 0) return;
  const start = performance.now();
  const duration = 750;
  const frame = (now: number) => {
    const k = Math.min(1, (now - start) / duration);
    el.textContent = format(Math.round(to * (1 - (1 - k) ** 3)));
    if (k < 1 && el.isConnected) requestAnimationFrame(frame);
  };
  el.textContent = format(0);
  requestAnimationFrame(frame);
}

/** Fade and slide elements out, then remove them. */
export function leave(els: Element[], onDone?: () => void): void {
  if (!motionOK() || !els.length) {
    for (const e of els) e.remove();
    onDone?.();
    return;
  }
  const runs = els.map((e, i) => {
    const a = e.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateX(-18px) scale(0.98)' },
      ],
      { duration: 220, delay: Math.min(i, 8) * 35, easing: 'ease-in', fill: 'forwards' },
    );
    return a.finished.catch(() => undefined).then(() => e.remove());
  });
  void Promise.all(runs).then(() => onDone?.());
}

/**
 * Run a change of the whole page (language, page switch) as a view transition
 * where the browser has them; `kind` picks the animation in styles.css.
 */
export function pageTransition(kind: string, update: () => void): void {
  if (!motionOK() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.vt = kind;
  const vt = document.startViewTransition(update);
  void vt.finished
    .catch(() => undefined)
    .then(() => {
      if (root.dataset.vt === kind) delete root.dataset.vt;
    });
}

/** Switch theme with the new colours growing in a circle from `from`. */
export function themeTransition(from: HTMLElement, update: () => void): void {
  if (!motionOK() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.dataset.vt = 'theme';
  const vt = document.startViewTransition(update);
  void vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        {
          duration: 600,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      ),
    )
    .catch(() => undefined);
  void vt.finished
    .catch(() => undefined)
    .then(() => {
      if (root.dataset.vt === 'theme') delete root.dataset.vt;
    });
}

/** Open and close a <details> by sliding its content, instead of jumping. */
export function animateDetails(details: HTMLDetailsElement, content: HTMLElement): void {
  const summary = details.querySelector('summary');
  if (!summary) return;
  let running: Animation | null = null;
  summary.addEventListener('click', (e) => {
    if (!motionOK()) return;
    e.preventDefault();
    const opening = !details.open || details.classList.contains('closing');
    const from = details.open ? content.getBoundingClientRect().height : 0;
    running?.cancel();
    if (opening) {
      details.classList.remove('closing');
      details.open = true;
    } else {
      details.classList.add('closing');
    }
    const to = opening ? content.getBoundingClientRect().height : 0;
    content.style.overflow = 'hidden';
    const anim = content.animate(
      [
        { height: `${from}px`, opacity: opening ? 0 : 1 },
        { height: `${to}px`, opacity: opening ? 1 : 0 },
      ],
      { duration: opening ? 320 : 240, easing: EASE_OUT },
    );
    running = anim;
    anim.onfinish = () => {
      if (running !== anim) return;
      running = null;
      content.style.removeProperty('overflow');
      if (!opening) {
        details.open = false;
        details.classList.remove('closing');
      }
    };
  });
}
