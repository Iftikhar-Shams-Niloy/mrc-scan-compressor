import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { SHARE_FIELD, SHARE_PATH } from './src/share';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const THEME = '#213159';
const PAPER = '#f6f5f1';

/**
 * GitHub Pages serves a project site from /<repository>/. In the Pages workflow
 * GITHUB_REPOSITORY gives that name; BASE_PATH overrides it (e.g. "/" for a
 * custom domain); locally the app lives at "/".
 */
function basePath(): string {
  const explicit = process.env.BASE_PATH;
  if (explicit) return `/${explicit.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
  if (repo && !repo.endsWith('.github.io')) return `/${repo}/`;
  return '/';
}

/**
 * Nothing but the app's own files may run or load: no third-party scripts,
 * fonts or connections. 'wasm-unsafe-eval' lets the WebAssembly encoders
 * compile; blob: and data: are images the app makes itself. Added to the built
 * page only: the dev server needs inline scripts for hot reload.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "img-src 'self' blob: data:",
  "style-src 'self'",
  "font-src 'self'",
  "media-src 'self' blob: data:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  const charset = '<meta charset="utf-8" />';
  return {
    name: 'mrc-scan-compressor:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes(charset))
          throw new Error('index.html: <meta charset> not found for the CSP');
        // Right after the charset, before anything that loads.
        const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
        return html.replace(charset, `${charset}\n    ${meta}`);
      },
    },
  };
}

export default defineConfig({
  base: basePath(),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // The jSquash codecs find their .wasm next to their own JS; pre-bundling breaks that.
  optimizeDeps: {
    exclude: ['@jsquash/oxipng', '@jsquash/jpeg'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  plugins: [
    contentSecurityPolicy(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      // globPatterns below already precaches the icons.
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'MRC Scanned Document Image Compressor',
        short_name: 'MRC Scan',
        description:
          'Make scanned documents much smaller while keeping text, signatures and stamps readable. Works offline; your images never leave your device.',
        lang: 'en',
        dir: 'ltr',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        theme_color: THEME,
        background_color: PAPER,
        categories: ['utilities', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        // Android: "Share" from the gallery straight into the installed app.
        share_target: {
          action: SHARE_PATH,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: SHARE_FIELD,
                accept: ['image/*', '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.heic', '.heif'],
              },
            ],
          },
        },
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wasm}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
