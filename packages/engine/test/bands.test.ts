import { describe, expect, it } from 'vitest';
import { detect, score } from '../src/index.ts';

describe('policy bands', () => {
  const email = detect('mail demo.user@example.test'); // 50 points

  it('uses the built-in bands by default', () => {
    expect(score(email).band).toBe('warn');
  });

  it('uses the bands it is given', () => {
    expect(score(email, undefined, { bands: { warn: 10, clean: 20, hold: 50 } }).band).toBe('hold');
    expect(score(email, undefined, { bands: { warn: 60, clean: 70, hold: 80 } }).band).toBe('allow');
  });
});
