import { createHashMatcher } from '../hash.ts';
import type { Hit } from './hit.ts';

export interface CompanyList {
  salt: string;
  /** Made with hashTerm(). The words themselves are never shipped. */
  hashes: readonly string[];
}

/** Matches words and 2-3 word phrases against the hashed company list. */
export function detectCompanyTerms(text: string, list: CompanyList): Hit[] {
  if (list.hashes.length === 0) return [];
  const matches = createHashMatcher(list.salt, list.hashes);
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const seen = new Map<string, boolean>();
  const hits: Hit[] = [];
  for (let i = 0; i < words.length; i++) {
    let phrase = '';
    let end = 0;
    for (let j = i; j < i + 3; j++) {
      const word = words[j];
      if (!word) break;
      if (j > i && !/^(?:[ \t_-]{1,4}|\r?\n)$/.test(text.slice(end, word.index))) break;
      phrase += (j > i ? ' ' : '') + word[0].toLowerCase();
      end = word.index + word[0].length;
      let listed = seen.get(phrase);
      if (listed === undefined) {
        listed = matches(phrase);
        seen.set(phrase, listed);
      }
      if (listed) {
        hits.push({ type: 'codename', severity: 'medium', start: words[i]?.index ?? 0, end, canonical: phrase });
      }
    }
  }
  return hits;
}
