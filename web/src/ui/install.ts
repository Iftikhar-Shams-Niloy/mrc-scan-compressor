/**
 * Installing: the browser's install prompt where there is one (Chrome, Edge,
 * Samsung Internet), a one-time tip on iPhone/iPad (Safari has no prompt), and
 * the service worker that makes the app work offline and keeps it updated.
 */
import { registerSW } from 'virtual:pwa-register';
import { t, type Key } from './i18n';
import { leave } from './motion';
import { isIOS, isStandalone } from '../save';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const IOS_TIP_KEY = 'mrc-scan-compressor.ios-tip-seen';

type Message = Key | readonly [Key, Record<string, string | number>];

/** A dismissable message in the notices area. Returns a function that removes it. */
export function notice(
  message: Message,
  action?: { key: Key; run: () => void },
  options: { dismiss?: boolean; id?: string } = {},
): () => void {
  const [key, params] = typeof message === 'string' ? [message, undefined] : message;
  const area = document.getElementById('notices')!;
  if (options.id) area.querySelector(`[data-notice="${options.id}"]`)?.remove();
  const box = document.createElement('div');
  box.className = 'notice';
  if (options.id) box.dataset.notice = options.id;
  const text = document.createElement('p');
  if (!params) text.dataset.i18n = key; // re-translated on a language switch
  text.textContent = t(key, params);
  box.append(text);
  const remove = () => leave([box]);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'button small primary';
    b.dataset.i18n = action.key;
    b.textContent = t(action.key);
    b.addEventListener('click', () => {
      remove();
      action.run();
    });
    box.append(b);
  }
  if (options.dismiss !== false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'button small quiet';
    b.dataset.i18n = 'ok';
    b.textContent = t('ok');
    b.addEventListener('click', remove);
    box.append(b);
  }
  area.append(box);
  return remove;
}

export function setupInstall(button: HTMLButtonElement): void {
  let deferred: BeforeInstallPromptEvent | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    button.hidden = true;
  });
  button.addEventListener('click', async () => {
    if (!deferred) return;
    const prompt = deferred;
    deferred = null;
    button.hidden = true;
    await prompt.prompt();
    await prompt.userChoice.catch(() => undefined);
  });

  // iPhone/iPad: no install prompt exists, so say how, once.
  if (isIOS() && !isStandalone()) {
    let seen = false;
    try {
      seen = localStorage.getItem(IOS_TIP_KEY) === '1';
      localStorage.setItem(IOS_TIP_KEY, '1');
    } catch {
      // can't remember it: show it anyway, it is dismissable
    }
    if (!seen) notice('ios_tip', undefined, { id: 'ios-tip' });
  }
}

/**
 * Register the service worker. A new version takes over at once (autoUpdate),
 * but the page only reloads when that loses nothing: `canReload` says whether
 * results are on screen or a file is being processed.
 */
export function setupServiceWorker(canReload: () => boolean): { reloadIfPending: () => void } {
  let pending = false;
  const reload = () => window.location.reload();
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onNeedReload() {
        if (canReload()) return reload();
        pending = true;
        notice('update_ready', { key: 'reload', run: reload }, { id: 'update' });
      },
      onOfflineReady() {
        const remove = notice('offline_ready', undefined, { id: 'offline' });
        setTimeout(remove, 10_000);
      },
    });
  }
  return {
    reloadIfPending() {
      if (pending && canReload()) reload();
    },
  };
}
