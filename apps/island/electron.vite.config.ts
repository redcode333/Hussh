import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

/** Strict policy in the built app; the dev server additionally needs inline code and a socket. */
function csp(): Plugin {
  return {
    name: 'hussh-csp',
    transformIndexHtml(_html, { server }) {
      const policy = server
        ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:; img-src 'self' data:; font-src 'self' data:"
        : "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }];
    },
  };
}

// The engine ships TypeScript source, so it is bundled rather than required at run time.
const externalizeDeps = { exclude: ['@hussh/engine'] };

export default defineConfig({
  main: { build: { externalizeDeps } },
  preload: { build: { externalizeDeps, rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  renderer: { plugins: [react(), csp()], build: { assetsInlineLimit: 0 } },
});
