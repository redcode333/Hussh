/** Events waiting to reach the server. Kept in SQLite, so a restart loses none. */
import { ServerError } from './server-client.ts';
import type { LocalStore } from './store.ts';

export const RETRY_MS = 5000;
const MAX_WAIT_MS = 5 * 60 * 1000;

/** Answers that will be the same next time: the event is dropped. */
const hopeless = (error: unknown): boolean =>
  error instanceof ServerError && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);

export function createOutbox(store: LocalStore, send: (body: unknown) => Promise<void>, now: () => number) {
  let failures = 0;
  let waitUntil = 0;
  let running: Promise<void> | null = null;

  async function drain(): Promise<void> {
    if (now() < waitUntil) return;
    for (let next = store.nextOutgoing(); next; next = store.nextOutgoing()) {
      try {
        await send(JSON.parse(next.body) as unknown);
      } catch (error) {
        if (!hopeless(error)) {
          waitUntil = now() + Math.min(RETRY_MS * 2 ** failures++, MAX_WAIT_MS);
          return;
        }
      }
      failures = 0;
      store.removeOutgoing(next.id);
    }
  }

  return {
    add: (body: unknown): void => store.queueOutgoing(JSON.stringify(body)),
    /** One sender at a time, oldest first. */
    flush(): Promise<void> {
      running ??= drain().finally(() => {
        running = null;
      });
      return running;
    },
    size: (): number => store.outgoingCount(),
  };
}
