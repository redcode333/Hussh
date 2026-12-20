import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/out/**', 'design/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Scripts run by Node that also hand small functions to a browser page.
  {
    files: ['**/scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', window: 'readonly', document: 'readonly', location: 'readonly', fetch: 'readonly', URL: 'readonly', setTimeout: 'readonly', Buffer: 'readonly' } },
  },
  // The Claude Code hook runs under plain Node.
  {
    files: ['hooks/**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', Buffer: 'readonly', AbortSignal: 'readonly' } },
  },
);
