import { activeWindow } from 'get-windows';
import type { ForegroundWindow } from '../logic/guard/destinations.ts';

/**
 * The window in front. 'self' when it is one of ours or cannot be told, so that
 * a click on the island is not mistaken for leaving the AI tool.
 */
export function createForeground(ownPid: number) {
  let last: number | null = null;
  let reported = false;
  return {
    async read(): Promise<ForegroundWindow | 'self'> {
      try {
        const window = await activeWindow();
        if (!window || window.owner.processId === ownPid) return 'self';
        last = window.id;
        const url = 'url' in window ? window.url : undefined;
        return { title: window.title, name: window.owner.name, path: window.owner.path, ...(url ? { url } : {}) };
      } catch (error) {
        // On macOS this needs the accessibility and screen recording permissions.
        if (!reported) console.error('Cannot see which app is in front', error);
        reported = true;
        return 'self';
      }
    },
    /** The last window in front that was not ours. */
    last: (): number | null => last,
  };
}
