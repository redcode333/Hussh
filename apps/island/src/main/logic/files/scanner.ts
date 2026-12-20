/** Runs the worker for one file. Cancelling ends the thread. */
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ScanInput, ScanResult, WorkerMessage } from './worker.ts';

export type { ScanInput, ScanResult };

export class Cancelled extends Error {}

export interface ScanJob {
  result: Promise<ScanResult>;
  cancel(): void;
}

export type Scan = (input: ScanInput, progress: (fraction: number) => void) => ScanJob;

/**
 * The PDF library brings a native module. When a worker that loaded it ends after
 * heavy work, Windows unloads it and the whole app crashes, unless the main
 * thread holds it too. So it is loaded here before any worker that may need it.
 */
function keepLoaded(path: string): void {
  if (!['.pdf', '.zip'].includes(extname(path).toLowerCase())) return;
  try {
    createRequire(import.meta.url)('@napi-rs/canvas');
  } catch {
    // Without it the library has nothing native to unload.
  }
}

export const createScanner = (workerPath: string | URL): Scan => (input, progress) => {
  keepLoaded(input.path);
  const worker = new Worker(workerPath, { workerData: input, resourceLimits: { maxOldGenerationSizeMb: 2048 } });
  let cancel = (): void => {};
  const result = new Promise<ScanResult>((resolve, reject) => {
    const unreadable = () => reject(new Error('Hussh could not read this file'));
    worker.on('message', (message: WorkerMessage) => {
      if (message.type === 'progress') progress(message.fraction);
      else if (message.type === 'done') resolve(message.result);
      else reject(new Error(message.message));
    });
    worker.on('error', unreadable);
    worker.on('exit', unreadable);
    cancel = () => {
      reject(new Cancelled());
      void worker.terminate();
    };
  });
  return { result, cancel: () => cancel() };
};
