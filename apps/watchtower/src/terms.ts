import type { TermCategory, WordInput } from './api.ts';

const KNOWN = new Set<string>(['customer', 'project', 'codename', 'person']);
const unquote = (value: string): string => (/^"(.*)"$/.test(value) ? value.slice(1, -1).replaceAll('""', '"') : value);

/**
 * One term a line, from the text box or a CSV file: `term` or `term,category`.
 * A heading line is skipped; anything after the last comma that is not a category is part of the term.
 */
export function parseTerms(text: string, fallback: TermCategory | null): WordInput[] {
  return text.replace(/^\ufeff/, '').split(/\r?\n/).flatMap((line) => {
    const [, head = line, tail] = /^(.*),\s*("?[A-Za-z]*"?)\s*$/.exec(line) ?? [];
    const named = tail === undefined ? '' : unquote(tail).toLowerCase();
    const isColumn = tail !== undefined && (named === '' || named === 'category' || KNOWN.has(named));
    const term = unquote((isColumn ? head : line).trim()).trim();
    if (!term || (isColumn && named === 'category' && term.toLowerCase() === 'term')) return [];
    return [{ term: term.slice(0, 80), category: isColumn && KNOWN.has(named) ? (named as TermCategory) : fallback }];
  });
}
