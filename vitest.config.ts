import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{tests,packages,server,apps,hooks,fixtures}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/out/**'],
  },
});
