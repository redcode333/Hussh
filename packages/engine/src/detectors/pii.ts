import type { FindingType, Severity } from '../types.ts';
import { CODE_LINE } from './code.ts';
import type { Hit } from './hit.ts';

const PATTERNS: [FindingType, Severity, RegExp][] = [
  ['email', 'medium', /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![A-Za-z0-9])/g],
  ['pan', 'high', /(?<![A-Za-z0-9])[A-Z]{5}\d{4}[A-Z](?![A-Za-z0-9])/g],
  ['ifsc', 'medium', /(?<![A-Za-z0-9])[A-Z]{4}0[A-Z0-9]{6}(?![A-Za-z0-9])/g],
  ['ipv4', 'medium', /(?<![A-Za-z0-9.])(?!127\.|0\.0\.0\.0)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![A-Za-z0-9]|\.\d)/g],
  ['internal-host', 'medium', /(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]{1,63}\.){1,6}(?:int|internal|corp|local)(?![A-Za-z0-9_-]|\.[A-Za-z0-9])/g],
];

// "version 1.2.3.4" is a version number. ("v1.2.3.4" is already excluded by the IP pattern.)
const VERSION_BEFORE = /(?<![A-Za-z])(?:v|ver|version)\.?["']?[ \t]{0,3}[:=]?[ \t]{0,3}["']?$/i;

/** `this.local`, or `config.local` used as code. A host inside quotes or a URL is still a host. */
function isPropertyAccess(text: string, start: number, end: number): boolean {
  const match = text.slice(start, end);
  if (!/^[A-Za-z_$][\w$]*\.local$/.test(match)) return false;
  if (/^(?:this|self)\./.test(match)) return true;
  const lineStart = text.lastIndexOf('\n', start) + 1;
  const newline = text.indexOf('\n', end);
  const before = text.slice(lineStart, start);
  if (/(?:\/\/|@)$/.test(before) || (before.split(/["'`]/).length - 1) % 2 === 1) return false;
  const after = text.slice(end, end + 8);
  return /^(?:[([]|\s{0,4}(?:[=;]|[+*-]=))/.test(after) || CODE_LINE.test(text.slice(lineStart, newline < 0 ? text.length : newline));
}

function excluded(type: FindingType, text: string, start: number, end: number): boolean {
  if (type === 'ipv4') return VERSION_BEFORE.test(text.slice(Math.max(0, start - 16), start));
  return type === 'internal-host' && isPropertyAccess(text, start, end);
}

export function detectPii(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const [type, severity, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      const end = m.index + m[0].length;
      if (!excluded(type, text, m.index, end)) hits.push({ type, severity, start: m.index, end });
    }
  }
  return hits;
}
