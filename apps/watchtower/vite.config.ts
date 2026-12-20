import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** In development the API is proxied, so the session cookie stays same-origin. */
const server = process.env['HUSSH_SERVER'] ?? 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [react()],
  // Fonts and images stay as files: the server's content policy allows nothing inlined into CSS.
  build: { assetsInlineLimit: (file) => (file.endsWith('.svg') ? undefined : false) },
  server: { proxy: { '/v1': server, '/healthz': server } },
});
