import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { open, seal } from '../crypto.ts';
import type { Store } from '../db/open.ts';
import { anchorWriter } from './anchors.ts';
import { seedTrust } from './trust-seed.ts';

export interface Context {
  store: Store;
  /** Per-organisation HMAC key. Only ever stored sealed with the master key. */
  orgKey: Buffer;
  /** Given to devices, which use it for their salted SHA-256 fingerprints. */
  salt: string;
  anchorPath: string;
  /** Writes today's anchor if it is not there yet. */
  anchor(): Promise<void>;
  /** Run writes one at a time, so that the audit chain and Whispers stay consistent. */
  lock<T>(task: () => Promise<T>): Promise<T>;
}

export async function getMeta({ db, t }: Store, key: string): Promise<string | undefined> {
  const [row] = await db.select().from(t.meta).where(eq(t.meta.key, key));
  return row?.value;
}

export async function setMeta({ db, t }: Store, key: string, value: string): Promise<void> {
  await db.insert(t.meta).values({ key, value }).onConflictDoUpdate({ target: t.meta.key, set: { value } });
}

export async function createContext(store: Store, masterKey: string, anchorPath: string): Promise<Context> {
  const anchor = anchorWriter(store, anchorPath);
  let sealed = await getMeta(store, 'orgKey');
  if (!sealed) {
    sealed = seal(masterKey, randomBytes(32));
    await setMeta(store, 'orgKey', sealed);
    await setMeta(store, 'salt', randomBytes(16).toString('hex'));
    await seedTrust(store);
  }
  let orgKey: Buffer;
  try {
    orgKey = open(masterKey, sealed);
  } catch {
    throw new Error('SERVER_MASTER_KEY does not match this database');
  }
  let queue: Promise<unknown> = Promise.resolve();
  return {
    store,
    orgKey,
    salt: (await getMeta(store, 'salt')) ?? '',
    anchorPath,
    anchor,
    lock: <T>(task: () => Promise<T>): Promise<T> => {
      // Each write is followed by the anchor check, still inside the lock.
      const run = async (): Promise<T> => {
        const result = await task();
        await anchor().catch((error: unknown) => console.error('Could not write the anchor file', error));
        return result;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
