import { expect, it } from 'vitest';
import { detect } from '../src/index.ts';
import { cases, options } from './benchmark-cases.ts';

// Vitest runs each file in its own worker, so this is the engine's first scan.
it('reports the cold first scan of 20 KB (not asserted)', () => {
  const [name, text] = cases[1] ?? ['', ''];
  const start = performance.now();
  const found = detect(text, options);
  console.log(`cold first scan, ${name}: ${(performance.now() - start).toFixed(1)} ms`);
  expect(found).toEqual([]);
});
