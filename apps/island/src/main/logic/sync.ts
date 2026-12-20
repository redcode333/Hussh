/** What the laptop keeps from the server, so that it still works without it. */
import type { Bands, CompanyList } from '@hussh/engine';
import type { JudgeLabel } from '../../shared/judge.ts';
import type { CompanyTool, DeviceSummary } from '../../shared/types.ts';
import type { TrustEntry } from './guard/destinations.ts';
import { askJudge, fetchCached, fetchSummary, sendEvent } from './server-client.ts';
import type { LocalStore } from './store.ts';

export interface Policy {
  bands: Bands;
  holdUnknownTools: boolean;
  companyTool?: CompanyTool;
  /** Coding agents are stopped while Hussh is not running. */
  failClosed?: boolean;
  /** Empty until a policy has arrived: then nothing can be fingerprinted. */
  fingerprintSalt: string;
  /** The company's words as salted hashes; absent until an admin has added any. */
  companyList?: CompanyList & { version: number };
}

export type Rules = Policy & { trust: TrustEntry[] };

const DEFAULTS: Policy = { bands: { warn: 26, clean: 51, hold: 80 }, holdUnknownTools: false, fingerprintSalt: '' };

export interface Connection {
  base: string;
  token: string;
}

export function createSync({ store, connection, now }: { store: LocalStore; connection(): Connection | null; now(): number }) {
  let offline = false;
  const read = <T>(key: string): T | null => {
    const value = store.get(key);
    return value ? (JSON.parse(value) as T) : null;
  };

  // Asked for on every look at the clipboard, and the engine compiles a word list
  // once per object: so the same text gives the same object.
  let parsed: { raw: string; policy: Policy } | undefined;
  function policy(): Policy {
    const raw = store.get('policy') ?? '';
    if (parsed?.raw !== raw) parsed = { raw, policy: { ...DEFAULTS, ...read<{ body: Policy }>('policy')?.body } };
    return parsed.policy;
  }

  async function refresh(key: 'policy' | 'trust', server: Connection): Promise<void> {
    const cached = read<{ etag: string; body: unknown }>(key);
    const fresh = await fetchCached(`${server.base}/v1/${key}`, server.token, cached?.etag);
    if (fresh) store.set(key, JSON.stringify(fresh));
  }

  return {
    async refreshRules(): Promise<void> {
      const server = connection();
      if (!server) return;
      await refresh('policy', server);
      await refresh('trust', server);
    },
    policy,
    trust: (): TrustEntry[] => read<{ body: { entries: TrustEntry[] } }>('trust')?.body.entries ?? [],

    async refreshSummary(): Promise<void> {
      const server = connection();
      if (!server) return;
      const midnight = new Date(new Date(now()).setHours(0, 0, 0, 0)).toISOString();
      try {
        const body = await fetchSummary(server.base, server.token, midnight);
        store.set('summary', JSON.stringify({ ...body, syncedAt: now() }));
        offline = false;
      } catch {
        offline = true;
      }
    },
    summary(): DeviceSummary | null {
      const cached = read<Omit<DeviceSummary, 'offline'>>('summary');
      return cached ? { ...cached, offline } : null;
    },

    /** No server, no opinion. */
    async judge(maskedText: string): Promise<JudgeLabel[]> {
      const server = connection();
      return server ? (await askJudge(server.base, server.token, maskedText)).labels : [];
    },

    async send(event: unknown): Promise<void> {
      const server = connection();
      if (!server) throw new Error('Not registered');
      await sendEvent(server.base, server.token, event);
    },

    /** For a new registration: what was cached belongs to the old one. */
    reset(): void {
      for (const key of ['policy', 'trust', 'summary']) store.set(key, '');
      offline = false;
    },
  };
}
