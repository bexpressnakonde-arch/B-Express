import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    // Use relative asset paths so builds work on custom domains (bexpressnakonde.com),
    // GitHub Pages project subpaths, third-party iframes, and converted mobile WebView apps.
    base: './',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'maplibre-gl-worker.js',
        ],
        manifest: {
          id: './',
          name: 'B-Express Nakonde',
          short_name: 'B-Express',
          description:
            'Nakonde-only ride-hailing platform connecting riders, subscribed drivers, and dispatch admins across Nakonde Town and the Zambia-Tanzania border.',
          theme_color: '#1d4ed8',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: './',
          scope: './',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Strips the raw-root fallback script from compiled HTML and mirrors the full
      // GitHub Pages static bundle (including PWA manifest, icons, sw.js, 404.html, .nojekyll, CNAME) into docs/.
      {
        name: 'github-pages-static-output',
        apply: 'build',
        transformIndexHtml(html: string): string {
          return html.replace(
            /\s*<script[^>]*data-gh-pages-root-fallback[^>]*>[\s\S]*?<\/script>\s*/g,
            '\n',
          );
        },
        closeBundle: {
          order: 'post',
          sequential: true,
          handler(error?: Error): void {
            if (error) {
              return;
            }
            const distDir = path.resolve(rootDir, 'dist');
            if (!fs.existsSync(distDir)) {
              return;
            }

            // Prevent GitHub Pages Jekyll from ignoring built asset files
            fs.writeFileSync(path.resolve(distDir, '.nojekyll'), '');

            // Preserve custom domain CNAME in dist/ and docs/ when present at repo root
            const rootCname = path.resolve(rootDir, 'CNAME');
            if (fs.existsSync(rootCname)) {
              fs.copyFileSync(rootCname, path.resolve(distDir, 'CNAME'));
            }

            // SPA fallback so deep links/refreshes on GitHub Pages load index.html
            const indexHtml = path.resolve(distDir, 'index.html');
            if (fs.existsSync(indexHtml)) {
              fs.copyFileSync(indexHtml, path.resolve(distDir, '404.html'));
            }

            // Mirror entire compiled bundle (including PWA manifest, sw.js, workbox, icons & assets)
            // into docs/ so GitHub Pages works cleanly across Actions, /docs, and custom domains.
            const docsDir = path.resolve(rootDir, 'docs');
            fs.rmSync(docsDir, { recursive: true, force: true });
            fs.mkdirSync(docsDir, { recursive: true });
            for (const entry of fs.readdirSync(distDir)) {
              const from = path.resolve(distDir, entry);
              const to = path.resolve(docsDir, entry);
              fs.cpSync(from, to, { recursive: true, force: true });
            }
          },
        },
      },
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
