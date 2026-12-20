/**
 * Originals and the placeholder map, encrypted, for a short time. Without the
 * operating system's key store they stay in memory only.
 */
import type { Vault } from '@hussh/engine';
import type { LocalStore } from '../store.ts';

export const KEEP_MS = 30 * 60 * 1000;

export interface Sealer {
  available(): boolean;
  seal(plain: string): string;
  open(sealed: string): string;
}

export interface Clipping {
  text: string;
  html?: string;
  rtf?: string;
}

export interface ClipData {
  original: Clipping;
  map: Vault;
}

export function createClipVault(store: LocalStore, sealer: Sealer) {
  const memory = new Map<string, { data: ClipData; expiresAt: number }>();

  function all(now: number): [string, ClipData][] {
    store.purgeClips(now);
    for (const [id, entry] of memory) if (entry.expiresAt <= now) memory.delete(id);
    const stored = store.clips().flatMap(({ id, sealed }): [string, ClipData][] => {
      try {
        return [[id, JSON.parse(sealer.open(sealed)) as ClipData]];
      } catch {
        return []; // Sealed by another key, so of no use.
      }
    });
    return [...stored, ...[...memory].map(([id, e]): [string, ClipData] => [id, e.data])];
  }

  return {
    save(id: string, data: ClipData, expiresAt: number): void {
      if (sealer.available()) store.saveClip(id, sealer.seal(JSON.stringify(data)), expiresAt);
      else memory.set(id, { data, expiresAt });
    },
    load: (id: string, now: number): ClipData | null => all(now).find(([key]) => key === id)?.[1] ?? null,
    placeholders: (now: number): Vault => Object.assign({}, ...all(now).map(([, data]) => data.map)) as Vault,
    purge: (now: number): void => void all(now),
  };
}

export type ClipVault = ReturnType<typeof createClipVault>;
