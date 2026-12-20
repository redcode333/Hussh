/**
 * The company's own words: customer, project, codename and people's names. They
 * are kept sealed with the master key. Admins can read them back; laptops only
 * ever get salted hashes and a Bloom filter.
 */
import { buildCompanyList, detect, mask, normalizeTerm, type CompanyList, type TermCategory } from '@hussh/engine';
import { open, seal } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { getMeta, setMeta, type Context } from './context.ts';

export const MAX_TERMS = 5000;

export interface Term {
  term: string;
  category: TermCategory | null;
}
export interface Words {
  version: number;
  updatedAt: string | null;
  terms: Term[];
}

/** The engine matches one to three words; two letters would hide half of every text. */
const matchable = (normalized: string): boolean => normalized.length >= 3 && normalized.split(' ').length <= 3;

export function createCompanyWords(ctx: Context, masterKey: string) {
  // Opening a sealed value is deliberately slow, so the last one is remembered.
  let opened: { sealed: string; words: Words; list: CompanyList } | undefined;

  async function current(): Promise<{ words: Words; list: CompanyList }> {
    const sealed = (await getMeta(ctx.store, 'companyWords')) ?? '';
    if (opened?.sealed !== sealed) {
      const words: Words = sealed ? (JSON.parse(open(masterKey, sealed).toString('utf8')) as Words) : { version: 0, updatedAt: null, terms: [] };
      opened = { sealed, words, list: buildCompanyList(words.terms, ctx.salt) };
    }
    return opened;
  }

  async function write(terms: Term[]): Promise<void> {
    const { words } = await current();
    const next: Words = {
      version: words.version + 1,
      updatedAt: new Date().toISOString(),
      terms: terms.sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' })),
    };
    await setMeta(ctx.store, 'companyWords', seal(masterKey, Buffer.from(JSON.stringify(next), 'utf8')));
  }

  const byKey = (terms: Term[]) => new Map(terms.map((t) => [normalizeTerm(t.term), t]));

  return {
    view: async (): Promise<Words> => (await current()).words,

    /** A term already there takes the new spelling, and the new category if one is given. */
    async add(input: { term: string; category?: TermCategory | null }[]): Promise<{ added: number; skipped: string[] }> {
      const terms = byKey((await current()).words.terms);
      const before = terms.size;
      const skipped: string[] = [];
      for (const { term, category } of input) {
        const key = normalizeTerm(term);
        if (matchable(key)) terms.set(key, { term, category: category ?? terms.get(key)?.category ?? null });
        else skipped.push(term);
      }
      if (terms.size > MAX_TERMS) throw new HttpError(400, 'invalid_request', `At most ${MAX_TERMS} company words`);
      if (skipped.length < input.length) await write([...terms.values()]);
      return { added: terms.size - before, skipped };
    },

    async remove(input: string[]): Promise<{ removed: number }> {
      const terms = byKey((await current()).words.terms);
      const before = terms.size;
      for (const term of input) terms.delete(normalizeTerm(term));
      if (terms.size < before) await write([...terms.values()]);
      return { removed: before - terms.size };
    },

    /** What a laptop gets. No words. */
    async deviceList(): Promise<CompanyList & { version: number }> {
      const { words, list } = await current();
      return { version: words.version, ...list };
    },

    /** For text a laptop sent: it may not have the newest words yet. */
    async mask(text: string): Promise<string> {
      const { list } = await current();
      const found = detect(text, { companyList: list }).filter((f) => f.type === 'codename');
      return found.length > 0 ? mask(text, found).text : text;
    },
  };
}

export type CompanyWords = ReturnType<typeof createCompanyWords>;
