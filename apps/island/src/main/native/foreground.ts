import { activeWindow } from 'get-windows';
import { createAddressCache } from '../logic/guard/address.ts';
import type { ForegroundWindow } from '../logic/guard/destinations.ts';
import { createAddressBar } from './address-bar.ts';

/** The browsers whose address bar can be read on Windows. */
const READABLE = /[\\/](chrome|msedge)\.exe$/i;

/**
 * The window in front. 'self' when it is one of ours or cannot be told, so that
 * a click on the island is not mistaken for leaving the AI tool.
 */
export function createForeground(ownPid: number) {
  let last: number | null = null;
  let reported = false;
  const bar = process.platform === 'win32' ? createAddressBar() : null;
  bar?.warmUp();
  const addresses = bar && createAddressCache((window) => bar.read(window));
  return {
    stop: (): void => bar?.stop(),
    async read(): Promise<ForegroundWindow | 'self'> {
      try {
        const window = await activeWindow();
        if (!window || window.owner.processId === ownPid) return 'self';
        last = window.id;
        const seen = { title: window.title, name: window.owner.name, path: window.owner.path };
        if (addresses && READABLE.test(seen.path)) return { ...seen, ...(await addresses.lookup(window.id, seen.title)) };
        const url = 'url' in window ? window.url : undefined;
        return { ...seen, ...(url ? { url } : {}) };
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
