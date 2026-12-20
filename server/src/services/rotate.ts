/** Seals what the database holds under a new master key. Stop the server first. */
import type { Config } from '../config.ts';
import { loadConfig } from '../config.ts';
import { open, seal } from '../crypto.ts';
import { openStore } from '../db/open.ts';
import { getMeta, setMeta } from './context.ts';

export async function rotateMasterKey(config: Config, oldKey: string, newKey: string): Promise<string[]> {
  try {
    loadConfig({ SERVER_MASTER_KEY: newKey, ADMIN_PASSWORD_HASH: config.ADMIN_PASSWORD_HASH, ENROLMENT_CODE: config.ENROLMENT_CODE });
  } catch {
    throw new Error('NEW_SERVER_MASTER_KEY needs 32 or more random characters');
  }
  const store = await openStore({ databaseUrl: config.DATABASE_URL, sqlitePath: config.SQLITE_PATH });
  try {
    /** The value under the new key, or null if an interrupted run already did it. */
    const reseal = (sealed: string): string | null => {
      try {
        return seal(newKey, open(oldKey, sealed));
      } catch {
        try {
          open(newKey, sealed);
          return null;
        } catch {
          throw new Error('SERVER_MASTER_KEY does not match this database');
        }
      }
    };
    // Everything is opened before anything is written: a wrong key changes nothing.
    const writes: [name: string, key: string, value: string][] = [];
    for (const key of ['orgKey', 'companyWords']) {
      const sealed = await getMeta(store, key);
      const next = sealed ? reseal(sealed) : null;
      if (next) writes.push([key, key, next]);
    }
    const judge = JSON.parse((await getMeta(store, 'judge')) ?? '{}') as { sealedKey?: string };
    const sealedKey = judge.sealedKey ? reseal(judge.sealedKey) : null;
    if (sealedKey) writes.push(['judge', 'judge', JSON.stringify({ ...judge, sealedKey })]);
    for (const [, key, value] of writes) await setMeta(store, key, value);
    return writes.map(([name]) => name);
  } finally {
    await store.close();
  }
}
