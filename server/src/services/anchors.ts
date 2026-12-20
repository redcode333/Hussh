import { appendFile, readFile } from 'node:fs/promises';
import { desc } from 'drizzle-orm';
import type { Store } from '../db/open.ts';

export interface Anchor {
  date: string;
  count: number;
  hash: string;
}

/** Lines that do not parse come back as null, so that verify can fail on them. */
export async function readAnchors(path: string): Promise<(Anchor | null)[]> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return text.split('\n').filter(Boolean).map((line) => {
    try {
      const { date, count, hash } = JSON.parse(line) as Anchor;
      return typeof date === 'string' && Number.isInteger(count) && typeof hash === 'string' ? { date, count, hash } : null;
    } catch {
      return null;
    }
  });
}

/**
 * Once a day, copy the chain head to a file outside the database. Rewriting the
 * whole chain then no longer matches, unless the file is rewritten too.
 */
export function anchorWriter(store: Store, path: string): () => Promise<void> {
  let done = '';
  return async () => {
    const date = new Date().toISOString().slice(0, 10);
    if (done === date) return;
    if ((await readAnchors(path)).some((a) => a?.date === date)) {
      done = date;
      return;
    }
    const [last] = await store.db.select().from(store.t.events).orderBy(desc(store.t.events.seq)).limit(1);
    if (!last) return;
    await appendFile(path, `${JSON.stringify({ date, count: last.seq, hash: last.hash })}\n`, { flag: 'a' });
    done = date;
  };
}
