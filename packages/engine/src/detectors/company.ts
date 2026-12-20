import { buildBloom, fnv, readBloom, type BloomData } from '../bloom.ts';
import { createHashMatcher, normalizeTerm, saltedHash } from '../hash.ts';
import { LruCache } from '../lru.ts';
import type { TermCategory } from '../types.ts';
import type { Hit } from './hit.ts';

export interface CompanyList {
  salt: string;
  /** Salted SHA-256 of each term. The words themselves are never shipped. */
  hashes: readonly string[];
  /** The kind of each hash, in the same order. Absent for a list without any. */
  categories?: readonly (TermCategory | null)[];
  /** Cheap prefilter over the same terms. */
  bloom: BloomData;
}

const CACHE_SIZE = 4096;

const bloomSeed = (salt: string): number => fnv(`${salt}\0`);

export type CompanyTerm = string | { term: string; category?: TermCategory | null };

/** Build the list to ship to laptops from plain terms of 1 to 3 words. */
export function buildCompanyList(terms: readonly CompanyTerm[], salt: string): CompanyList {
  const entries = new Map<string, TermCategory | null>();
  for (const entry of terms) {
    const { term, category = null } = typeof entry === 'string' ? { term: entry } : entry;
    const words = normalizeTerm(term);
    if (!words) continue;
    // Also run together, as in "ProjectFalcon" or a file name.
    for (const form of new Set([words, words.replaceAll(' ', '')])) entries.set(form, category);
  }
  const forms = [...entries.keys()];
  const seed = bloomSeed(salt);
  return {
    salt,
    hashes: forms.map((term) => saltedHash(salt, term)),
    ...([...entries.values()].some(Boolean) ? { categories: [...entries.values()] } : {}),
    bloom: buildBloom(forms.map((term) => fnv(term, seed))),
  };
}

interface Compiled {
  seed: number;
  mightContain: (hash: number) => boolean;
  /** The category of a listed phrase (null if it has none), or false if it is not listed. */
  confirm: (phrase: string) => TermCategory | null | false;
}

// One per list object, so the cache carries over between views and pastes.
const compiled = new WeakMap<CompanyList, Compiled>();

function compile(list: CompanyList): Compiled {
  let entry = compiled.get(list);
  if (!entry) {
    const matches = createHashMatcher(list.salt, list.hashes);
    const cache = new LruCache<TermCategory | null | false>(CACHE_SIZE);
    const kinds = new Map(list.hashes.map((hash, i) => [hash, list.categories?.[i] ?? null]));
    entry = {
      seed: bloomSeed(list.salt),
      mightContain: readBloom(list.bloom),
      confirm: (phrase) => {
        let listed = cache.get(phrase);
        if (listed === undefined) {
          listed = matches(phrase) ? (kinds.get(saltedHash(list.salt, phrase)) ?? null) : false;
          cache.set(phrase, listed);
        }
        return listed;
      },
    };
    compiled.set(list, entry);
  }
  return entry;
}

/** Where one word ends and the next begins inside "NorthwindLabsInc" or "XMLFalcon". */
const CAMEL = /(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u;
/** What may stand between the words of a term. A full stop only with nothing round it. */
const BETWEEN = /^(?:[ \t_-]{0,4}|\.|\r?\n)$/;
/** A term run together may have been written in this many parts. */
const PARTS = 6;

function parts(text: string): { word: string; index: number; end: number }[] {
  return [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].flatMap((run) => {
    let index = run.index;
    return run[0].split(CAMEL).map((piece) => {
      const part = { word: piece.toLowerCase(), index, end: index + piece.length };
      index = part.end;
      return part;
    });
  });
}

/** Matches words and phrases against the hashed company list, however they are joined. */
export function detectCompanyTerms(text: string, list: CompanyList): Hit[] {
  if (list.hashes.length === 0) return [];
  const { seed, mightContain, confirm } = compile(list);
  const words = parts(text);
  const hits: Hit[] = [];
  for (let i = 0; i < words.length; i++) {
    let spaced = seed;
    let compact = seed;
    for (let j = i; j < i + PARTS; j++) {
      const part = words[j];
      if (!part || (j > i && !BETWEEN.test(text.slice(words[j - 1]!.end, part.index)))) break;
      spaced = fnv(part.word, j > i ? fnv(' ', spaced) : spaced);
      compact = fnv(part.word, compact);
      const forms: [number, string][] = [];
      // As words (a term has at most three), and with everything between them removed.
      if (j > i && j < i + 3) forms.push([spaced, ' ']);
      forms.push([compact, '']);
      for (const [hash, joint] of forms) {
        if (!mightContain(hash)) continue;
        const phrase = words.slice(i, j + 1).map((w) => w.word).join(joint);
        const category = confirm(phrase);
        const start = words[i]!.index;
        const end = part.end;
        // Never the word inside one of our own placeholders, such as [CUSTOMER_1].
        if (category === false || (text[start - 1] === '[' && /^_\d+\]/.test(text.slice(end, end + 12)))) continue;
        hits.push({ type: 'codename', severity: 'medium', start, end, canonical: phrase, ...(category ? { category } : {}) });
        break;
      }
    }
  }
  return hits;
}
