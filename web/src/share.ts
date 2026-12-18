/**
 * Web Share Target (installed app on Android): the service worker receives
 * shared images at SHARE_PATH, keeps them in SHARE_CACHE and opens the page
 * with ?shared=1, which picks them up. Shared by sw.ts and the page.
 */
export const SHARE_PATH = 'share-target';
export const SHARE_CACHE = 'mrc-scan-compressor-shared';
export const SHARE_FIELD = 'images';
export const NAME_HEADER = 'x-file-name';
export const MODIFIED_HEADER = 'x-file-modified';
