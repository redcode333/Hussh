import { describe, expect, it } from 'vitest';
import { detect, hashTerm, type DetectOptions } from '../src/index.ts';
import * as f from './fakes.ts';

const SIZE = 20 * 1024;
const LIMIT_MS = 50;
const salt = 'fake-org-salt';
const options: DetectOptions = { companyList: { salt, hashes: [hashTerm('bluebird', salt)] } };

const fill = (make: (i: number) => string): string => {
  let out = '';
  for (let i = 0; out.length < SIZE; i++) out += make(i);
  return out.slice(0, SIZE);
};

const cases: [string, string][] = [
  ['mixed text with secrets', fill((i) => `line ${i}: word${i} talks to db-${i}.internal about ${f.email} ${f.awsKey} 4111 1111 1111 1111\n`)],
  ['all-distinct words', fill((i) => `w${i.toString(36)} `)],
  ['spaced digits', fill((i) => `${i % 10} `)],
  ['one long token', fill(() => 'a')],
  ['dotted labels', fill(() => 'a.')],
  ['base64 blob', fill(() => btoa('just some fake readable text '))],
];

describe('benchmark: 20 KB paste', () => {
  it.each(cases)(`scans ${'%s'} in under ${LIMIT_MS} ms`, (name, text) => {
    detect(text, options);
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      detect(text, options);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    const median = times[2] ?? Infinity;
    console.log(`benchmark ${name}: ${median.toFixed(1)} ms`);
    expect(median).toBeLessThan(LIMIT_MS);
  });
});
