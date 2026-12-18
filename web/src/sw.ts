/// <reference lib="webworker" />
/**
 * Service worker: keeps every file of the app (including the WebAssembly
 * encoders) for offline use, takes over as soon as a new version is installed,
 * and receives images shared to the installed app on Android.
 */
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { MODIFIED_HEADER, NAME_HEADER, SHARE_CACHE, SHARE_FIELD, SHARE_PATH } from './share';

declare const self: ServiceWorkerGlobalScope;

// Any query string (e.g. ?shared=1) still gets the cached page.
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/.*/] });
cleanupOutdatedCaches();

// autoUpdate: no waiting for old tabs to close; the page decides when to reload.
void self.skipWaiting();
clientsClaim();

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'POST') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.endsWith(`/${SHARE_PATH}`)) {
    event.respondWith(receiveShare(req));
  }
});

async function receiveShare(req: Request): Promise<Response> {
  const page = new URL('./?shared=1', self.registration.scope).href;
  try {
    const form = await req.formData();
    const files = form.getAll(SHARE_FIELD).filter((f): f is File => f instanceof File);
    const cache = await caches.open(SHARE_CACHE);
    for (const old of await cache.keys()) await cache.delete(old);
    const stamp = Date.now();
    await Promise.all(
      files.map((file, i) =>
        cache.put(
          new URL(`shared/${stamp}-${String(i).padStart(4, '0')}`, self.registration.scope).href,
          new Response(file, {
            headers: {
              'content-type': file.type || 'application/octet-stream',
              [NAME_HEADER]: encodeURIComponent(file.name),
              [MODIFIED_HEADER]: String(file.lastModified),
            },
          }),
        ),
      ),
    );
  } catch {
    // Open the app anyway; it shows nothing was received.
  }
  return Response.redirect(page, 303);
}
