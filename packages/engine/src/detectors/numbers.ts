import { luhn, verhoeff } from '../checks.ts';
import type { Hit } from './hit.ts';

interface Group { start: number; end: number; digits: string; before: string }

// Digit groups joined by up to three spaces, dots, dashes, brackets or line breaks.
const RUN = /(?<![A-Za-z0-9_])(?:\+|\()?\d+(?:(?:[ \t.\-()]|\r?\n){1,3}\d+)*(?![A-Za-z0-9_])/g;
const CARD = /^(?:4\d{12}(?:\d{3}){0,2}|(?:5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)\d+|3[47]\d{13}|3(?:0[0-5]|[68]\d)\d{11}|(?:6011|65|60|81|82|508|35)\d+)$/;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

const isCard = (d: string): boolean => d.length >= 13 && d.length <= 19 && CARD.test(d) && luhn(d);
const isAadhaar = (d: string): boolean => d.length === 12 && /^[2-9]/.test(d) && verhoeff(d);
const isPhone = (d: string, plus: boolean): boolean =>
  plus ? d.length >= 10 && d.length <= 15 : /^(?:0|91)?[6-9]\d{9}$/.test(d);

function classify(digits: string, plus: boolean): Pick<Hit, 'type' | 'severity'> | null {
  if (!plus && isCard(digits)) return { type: 'card', severity: 'high' };
  if (!plus && isAadhaar(digits)) return { type: 'aadhaar', severity: 'high' };
  if (isPhone(digits, plus)) return { type: 'phone', severity: 'medium' };
  return null;
}

/**
 * Part of a longer run only counts if it is one group, a card, or separated from
 * its neighbours by something different from what joins its own groups.
 */
function standsAlone(groups: Group[], i: number, n: number): boolean {
  if (n === 1 || n === groups.length) return true;
  const inner = new Set(groups.slice(i + 1, i + n).map((g) => g.before));
  const before = i === 0 ? undefined : groups[i]?.before;
  const after = groups[i + n]?.before;
  return (before === undefined || !inner.has(before)) && (after === undefined || !inner.has(after));
}

function scanRun(text: string, groups: Group[], plus: boolean): Hit[] {
  const hits: Hit[] = [];
  let i = 0;
  while (i < groups.length) {
    const windows: string[] = [];
    let digits = '';
    for (let j = i; j < groups.length; j++) {
      digits += groups[j]?.digits ?? '';
      if (digits.length > 19) break;
      windows.push(digits);
    }
    let taken = 1;
    for (let n = windows.length; n > 0; n--) {
      const first = groups[i];
      const last = groups[i + n - 1];
      const hasPlus = plus && i === 0;
      const found = classify(windows[n - 1] ?? '', hasPlus);
      if (!first || !last || !found) continue;
      if (found.type !== 'card' && !standsAlone(groups, i, n)) continue;
      if (IPV4.test(text.slice(first.start, last.end))) continue;
      hits.push({
        ...found,
        start: first.start - (hasPlus ? 1 : 0),
        end: last.end,
        canonical: (hasPlus ? '+' : '') + (windows[n - 1] ?? ''),
      });
      taken = n;
      break;
    }
    i += taken;
  }
  return hits;
}

/** Cards, Aadhaar and phone numbers, including ones split up to avoid detection. */
export function detectNumbers(text: string): Hit[] {
  const hits: Hit[] = [];
  RUN.lastIndex = 0;
  for (let m = RUN.exec(text); m; m = RUN.exec(text)) {
    const run = m[0];
    const groups: Group[] = [];
    let previous = 0;
    for (const g of run.matchAll(/\d+/g)) {
      const start = m.index + g.index;
      groups.push({ start, end: start + g[0].length, digits: g[0], before: run.slice(previous, g.index) });
      previous = g.index + g[0].length;
    }
    hits.push(...scanRun(text, groups, run.startsWith('+')));
  }
  return hits;
}
