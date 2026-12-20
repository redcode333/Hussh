/** Runs the worker for one file. Cancelling ends the thread. */
import { Worker } from 'node:worker_threads';
import type { ScanInput, ScanResult, WorkerMessage } from './worker.ts';

export type { ScanInput, ScanResult };

export class Cancelled extends Error {}

export interface ScanJob {
  result: Promise<ScanResult>;
  cancel(): void;
}

export type Scan = (input: ScanInput, progress: (fraction: number) => void) => ScanJob;

export const createScanner = (workerPath: string | URL): Scan => (input, progress) => {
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
