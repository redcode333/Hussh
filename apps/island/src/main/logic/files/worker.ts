/** Reads and cleans one file off the main thread. It writes nothing: main does that. */
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { warmUp, type CompanyList, type Vault } from '@hussh/engine';
import { restoreSession } from '../guard/card.ts';
import { cleanFile, LIMITS, Refused, Unreadable, type Cleaned } from './clean.ts';

export interface ScanInput {
  path: string;
  /** Placeholders already in use, so that numbering carries on. */
  vault: Vault;
  salt: string;
  companyList?: CompanyList;
}
export type ScanResult = Cleaned & { map: Vault; size: number };
export type WorkerMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; result: ScanResult }
  | { type: 'failed'; message: string };

const post = (message: WorkerMessage, transfer: ArrayBuffer[] = []): void => parentPort!.postMessage(message, transfer);

async function main({ path, vault, salt, companyList }: ScanInput): Promise<void> {
  const { size } = await stat(path);
  if (size > LIMITS.fileBytes) throw new Refused('This file is larger than 50 MB');
  warmUp();
  const session = restoreSession(vault);
  let percent = -1;
  const cleaned = await cleanFile(basename(path), new Uint8Array(await readFile(path)), {
    session,
    salt,
    companyList,
    progress(fraction) {
      if (Math.floor(fraction * 100) === percent) return;
      percent = Math.floor(fraction * 100);
      post({ type: 'progress', fraction });
    },
  });
  // A copy of its own, so that it can be handed over rather than cloned.
  const bytes = new Uint8Array(cleaned.bytes);
  const map = Object.fromEntries(cleaned.placeholders.map((p) => [p, session.vault[p]!]));
  post({ type: 'done', result: { ...cleaned, bytes, map, size } }, [bytes.buffer]);
}

main(workerData as ScanInput).catch((error: unknown) => {
  // Only our own reasons are passed on: anything else could quote the file.
  const known = error instanceof Unreadable || error instanceof Refused;
  post({ type: 'failed', message: known ? error.message : 'Hussh could not read this file' });
});
