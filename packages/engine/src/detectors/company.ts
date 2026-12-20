import { buildBloom, fnv, readBloom, type BloomData } from '../bloom.ts';
import { createHashMatcher, normalizeTerm, saltedHash } from '../hash.ts';
import { LruCache } from '../lru.ts';
import type { Hit } from './hit.ts';

export interface CompanyList {
  salt: string;
  /** Salted SHA-256 of each term. The words themselves are never shipped. */
  hashes: readonly string[];
  /** Cheap prefilter over the same terms. */
  bloom: BloomData;
}

const CACHE_SIZE = 4096;

const bloomSeed = (salt: string): number => fnv(`${salt}\0`);

/** Build the list to ship to laptops from plain terms of 1 to 3 words. */
export function buildCompanyList(terms: readonly string[], salt: string): CompanyList {
  const normalized = terms.map(normalizeTerm).filter(Boolean);
  const seed = bloomSeed(salt);
  return {
    salt,
    hashes: normalized.map((term) => saltedHash(salt, term)),
    bloom: buildBloom(normalized.map((term) => fnv(term, seed))),
  };
}

interface Compiled {
  seed: number;
  mightContain: (hash: number) => boolean;
  confirm: (phrase: string) => boolean;
}

// One per list object, so the cache carries over between views and pastes.
const compiled = new WeakMap<CompanyList, Compiled>();

function compile(list: CompanyList): Compiled {
  let entry = compiled.get(list);
  if (!entry) {
    const matches = createHashMatcher(list.salt, list.hashes);
    const cache = new LruCache<boolean>(CACHE_SIZE);
    entry = {
      seed: bloomSeed(list.salt),
      mightContain: readBloom(list.bloom),
      confirm: (phrase) => {
        let listed = cache.get(phrase);
        if (listed === undefined) {
          listed = matches(phrase);
          cache.set(phrase, listed);
        }
        return listed;
      },
    };
    compiled.set(list, entry);
  }
  return entry;
}

/** Matches words and 2-3 word phrases against the hashed company list. */
export function detectCompanyTerms(text: string, list: CompanyList): Hit[] {
  if (list.hashes.length === 0) return [];
  const { seed, mightContain, confirm } = compile(list);
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const lower = words.map((word) => word[0].toLowerCase());
  const hits: Hit[] = [];
  for (let i = 0; i < words.length; i++) {
    let hash = seed;
    let end = 0;
    for (let j = i; j < i + 3; j++) {
      const word = words[j];
      if (!word) break;
      if (j > i && !/^(?:[ \t_-]{1,4}|\r?\n)$/.test(text.slice(end, word.index))) break;
      hash = fnv(lower[j] ?? '', j > i ? fnv(' ', hash) : hash);
      end = word.index + word[0].length;
      if (!mightContain(hash)) continue;
      const phrase = lower.slice(i, j + 1).join(' ');
      if (confirm(phrase)) {
        hits.push({ type: 'codename', severity: 'medium', start: words[i]?.index ?? 0, end, canonical: phrase });
      }
    }
  }
  return hits;
}
