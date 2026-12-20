import { createHash } from 'node:crypto';
import type { Notice, Summary } from '../../shared/types.ts';
import { fetchNotices, register, serverUrl } from './server-client.ts';
import type { LocalStore } from './store.ts';
import type { Connection, createSync } from './sync.ts';

type Sync = ReturnType<typeof createSync>;

export interface Vault {
  /** Encrypt and decrypt with the operating system's key store. */
  seal(plain: string): string;
  open(sealed: string): string;
  available(): boolean;
}

export interface SessionDeps {
  store: LocalStore;
  vault: Vault;
  sync: Sync;
  host: string;
  user: string;
  now(): number;
}

/** The server connection, the messages from security and today's numbers. */
export function createSession({ store, vault, sync, host, user, now }: SessionDeps) {
  const connection = (): Connection | null => {
    const base = store.get('serverUrl');
    const sealed = store.get('token');
    return base && sealed ? { base, token: vault.open(sealed) } : null;
  };

  return {
    connection,
    settings: () => ({ serverUrl: store.get('serverUrl') ?? '', registered: Boolean(store.get('token')) }),

    async register(address: string, enrolmentCode: string): Promise<{ ok: true } | { ok: false; error: string }> {
      const base = serverUrl(address);
      if (!base) return { ok: false, error: 'Use an https:// address (http only for this computer).' };
      if (!vault.available()) return { ok: false, error: 'This computer has no key store to keep the token safe.' };
      try {
        const { token } = await register(base, {
          enrolmentCode,
          // Without the domain part, which would read as an internal host name.
          deviceName: host.split('.')[0] || 'laptop',
          osUserHash: createHash('sha256').update(user).digest('hex'),
        });
        store.set('serverUrl', base);
        store.set('token', vault.seal(token));
        sync.reset();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Could not reach the server' };
      }
    },

    /** The oldest notice not yet dismissed. */
    async nextNotice(): Promise<Notice | null> {
      const server = connection();
      if (!server) return null;
      const notices = await fetchNotices(server.base, server.token);
      return notices.find((n) => !store.isSeen(n.id)) ?? null;
    },

    dismiss: (id: string) => store.markSeen(id),
    summary(): Summary {
      const local = store.summary(now());
      const server = store.get('token') ? sync.summary() : null;
      if (!server) return { ...local, whispers: [], syncedAt: null, offline: false };
      // The server's count of this device, with where it pasted as the laptop saw it.
      return { ...server, destinations: local.destinations };
    },
  };
}
