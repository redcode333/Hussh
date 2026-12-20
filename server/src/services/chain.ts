import { randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { canonicalJson, sha256 } from '../crypto.ts';
import type { Store } from '../db/open.ts';
import { readAnchors } from './anchors.ts';

const GENESIS = '0'.repeat(64);

export type EventType = 'event' | 'refused' | 'action' | 'admin';

interface Row {
  seq: number; id: string; type: string; deviceId: string; receivedAt: string; payload: string;
}

const rowHash = (prevHash: string, { seq, id, type, deviceId, receivedAt, payload }: Row): string =>
  sha256(prevHash + canonicalJson({ seq, id, type, deviceId, receivedAt, payload }));

/**
 * Append to the audit chain. Callers must hold the write lock. A unique index on
 * prev_hash stops a second writer from forking the chain.
 */
export async function append(store: Store, type: EventType, deviceId: string, data: unknown): Promise<Row & { hash: string }> {
  const { db, t } = store;
  const [last] = await db.select().from(t.events).orderBy(desc(t.events.seq)).limit(1);
  const row: Row = {
    seq: (last?.seq ?? 0) + 1,
    id: randomUUID(),
    type,
    deviceId,
    receivedAt: new Date().toISOString(),
    payload: canonicalJson(data),
  };
  const prevHash = last?.hash ?? GENESIS;
  const hash = rowHash(prevHash, row);
  await db.insert(t.events).values({ ...row, prevHash, hash });
  // Remember the head, so that removing the newest rows is noticed too.
  const head = JSON.stringify({ count: row.seq, hash });
  await db.insert(t.meta).values({ key: 'head', value: head }).onConflictDoUpdate({ target: t.meta.key, set: { value: head } });
  return { ...row, hash };
}

export async function verify(
  { db, t }: Store,
  anchorPath: string,
): Promise<{ ok: boolean; count: number; firstBrokenId: string | null; brokenAnchor: string | null }> {
  const rows = await db.select().from(t.events).orderBy(asc(t.events.seq));
  let prevHash = GENESIS;
  for (const [index, row] of rows.entries()) {
    if (row.seq !== index + 1 || row.prevHash !== prevHash || row.hash !== rowHash(prevHash, row)) {
      return { ok: false, count: rows.length, firstBrokenId: row.id, brokenAnchor: null };
    }
    prevHash = row.hash;
  }
  const [stored] = await db.select().from(t.meta).where(eq(t.meta.key, 'head'));
  const head = stored ? (JSON.parse(stored.value) as { count: number; hash: string }) : { count: 0, hash: GENESIS };
  const intact = head.count === 0 || rows[head.count - 1]?.hash === head.hash;
  // A chain rewritten from some point still has to match every earlier day's anchor.
  for (const anchor of await readAnchors(anchorPath)) {
    if (!anchor || rows[anchor.count - 1]?.hash !== anchor.hash) {
      return { ok: false, count: rows.length, firstBrokenId: null, brokenAnchor: anchor?.date ?? 'unreadable' };
    }
  }
  return { ok: intact, count: rows.length, firstBrokenId: null, brokenAnchor: null };
}
