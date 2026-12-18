// Sets the light or dark theme before the page is drawn, so it never flashes.
// A plain script (not a module) so it runs first; main.ts handles the button.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem('mrc-scan-compressor.theme');
  } catch {
    // storage blocked: follow the system
  }
  var dark =
    saved === 'dark' ||
    (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
