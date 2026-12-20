import { createHash } from 'node:crypto';
import { detect } from '@hussh/engine';
import type { CommitRequest, CommitResult, Notice } from '../../shared/types.ts';
import { buildCommit, buildEvent } from './commit.ts';
import { fetchNotices, fetchPolicy, register, sendEvent, serverUrl } from './server-client.ts';
import type { LocalStore } from './store.ts';

export interface Vault {
  /** Encrypt and decrypt with the operating system's key store. */
  seal(plain: string): string;
  open(sealed: string): string;
  available(): boolean;
}

export interface SessionDeps {
  store: LocalStore;
  vault: Vault;
  writeClipboard(text: string): void;
  host: string;
  user: string;
  now(): number;
}

const NAMES = { company: 'Company tool', personal: 'Personal tool' } as const;

/** What the app does, with no Electron in it. */
export function createSession({ store, vault, writeClipboard, host, user, now }: SessionDeps) {
  const connection = (): { base: string; token: string } | null => {
    const base = store.get('serverUrl');
    const sealed = store.get('token');
    return base && sealed ? { base, token: vault.open(sealed) } : null;
  };

  return {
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
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Could not reach the server' };
      }
    },

    /** Copies and records at once. `reported` settles later: null with no server, false if it failed. */
    async commit({ text, hidden, destination }: CommitRequest): Promise<CommitResult & { reported: Promise<boolean | null> }> {
      // Analyse again here: the renderer's copy of the findings is not trusted.
      const findings = detect(text);
      const commit = buildCommit(text, findings, new Set(hidden), destination);
      writeClipboard(commit.text);
      const ts = now();
      store.add({ ts, destination: NAMES[destination], action: commit.action, score: commit.score });

      const report = async (): Promise<boolean | null> => {
        const server = connection();
        if (!server) return null;
        const { fingerprintSalt } = await fetchPolicy(server.base, server.token);
        await sendEvent(server.base, server.token, buildEvent(commit, findings, destination, fingerprintSalt, new Date(ts).toISOString()));
        return true;
      };
      return { hidden: commit.hidden, reported: report().catch(() => false) };
    },

    /** The oldest notice not yet dismissed. */
    async nextNotice(): Promise<Notice | null> {
      const server = connection();
      if (!server) return null;
      const notices = await fetchNotices(server.base, server.token);
      return notices.find((n) => !store.isSeen(n.id)) ?? null;
    },

    dismiss: (id: string) => store.markSeen(id),
    summary: () => store.summary(now()),
  };
}
