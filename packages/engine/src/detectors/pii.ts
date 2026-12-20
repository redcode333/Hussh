import type { FindingType, Severity } from '../types.ts';
import type { Hit } from './hit.ts';

const PATTERNS: [FindingType, Severity, RegExp][] = [
  ['email', 'medium', /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![A-Za-z0-9])/g],
  ['pan', 'high', /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g],
  ['ifsc', 'medium', /(?<![A-Za-z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Za-z0-9])/g],
  ['ipv4', 'medium', /(?<![A-Za-z0-9.])(?!127\.|0\.0\.0\.0)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![A-Za-z0-9]|\.\d)/g],
  ['internal-host', 'medium', /(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]{1,63}\.){1,6}(?:int|internal|corp|local)(?![A-Za-z0-9_-]|\.[A-Za-z0-9])/g],
];

export function detectPii(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const [type, severity, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      hits.push({ type, severity, start: m.index, end: m.index + m[0].length });
    }
  }
  return hits;
}
