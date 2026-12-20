import { describe, expect, it } from 'vitest';
import { detect } from '../src/index.ts';
import { cases, options } from './benchmark-cases.ts';

const RUNS = 20;
const LIMIT_MS = 50;

describe('benchmark: 20 KB paste', () => {
  it.each(cases)(`scans %s with p95 under ${LIMIT_MS} ms`, (name, text) => {
    detect(text, options);
    const times = Array.from({ length: RUNS }, () => {
      const start = performance.now();
      detect(text, options);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    const p95 = times[Math.ceil(RUNS * 0.95) - 1] ?? Infinity;
    console.log(`benchmark ${name}: median ${times[RUNS / 2]?.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`);
    // Enforced on CI only: timings on a busy laptop are too noisy to fail a run.
    if (process.env['CI']) expect(p95).toBeLessThan(LIMIT_MS);
    else expect(times).toHaveLength(RUNS);
  });
});
