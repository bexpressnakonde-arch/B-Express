import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  return {
    // Use relative asset paths so builds work both on custom domains
    // (bexpressnakonde.com) and GitHub Pages project subpaths.
    base: './',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      // Strips the raw-root fallback script from compiled HTML and generates
      // GitHub Pages static-host files (.nojekyll, 404.html, CNAME, and docs/ mirror).
      {
        name: 'github-pages-static-output',
        apply: 'build',
        transformIndexHtml(html: string): string {
          return html.replace(
            /\s*<script[^>]*data-gh-pages-root-fallback[^>]*>[\s\S]*?<\/script>\s*/g,
            '\n',
          );
        },
        closeBundle(error?: Error): void {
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

          // Mirror clean compiled bundle into docs/ so GitHub Pages works
          // whether configured for GitHub Actions, /docs, or /(root) redirect.
          const docsDir = path.resolve(rootDir, 'docs');
          fs.rmSync(docsDir, {recursive: true, force: true});
          fs.mkdirSync(docsDir, {recursive: true});
          for (const entry of ['index.html', '404.html', '.nojekyll', 'CNAME', 'assets']) {
            const from = path.resolve(distDir, entry);
            const to = path.resolve(docsDir, entry);
            if (fs.existsSync(from)) {
              fs.cpSync(from, to, {recursive: true, force: true});
            }
          }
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
