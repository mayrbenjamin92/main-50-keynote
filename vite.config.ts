import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { slidesPlugin } from './plugins/vite-plugin-slides';

/**
 * Build config for the keynote deck.
 *
 * `viteSingleFile` inlines every script, style, font and JSON asset into one
 * `dist/index.html`, so the presentable artifact is a single file that can be
 * double-clicked off the filesystem with no dev server and no network — which is
 * the whole point on a conference stage. `base: './'` keeps any stray URL
 * relative rather than root-absolute, which would break under `file://`.
 *
 * `slidesPlugin` is the build step behind the `slides/` folder: it reads every
 * `slide-N.html`, scopes its CSS, and hands its markup and script to the deck as
 * the virtual module `virtual:slides`. Assets a slide references are inlined as
 * data URIs there, so a slide may point at files above the project root (the
 * diagrams and simulations live one level up) without any of them being fetched
 * at runtime.
 *
 * (The NiCE World India deck also pre-bundled its three.js globe stack here; this
 * deck has no globe, so that `optimizeDeps` block is gone.)
 */
export default defineConfig({
  base: './',
  plugins: [react(), slidesPlugin(), viteSingleFile()],
  resolve: {
    // Absolute path without needing @types/node in this project.
    alias: { '@': new URL('./src', import.meta.url).pathname },
  },
  build: {
    // Everything (React, every slide, every inlined image) lands in one bundle.
    chunkSizeWarningLimit: 4096,
  },
});
