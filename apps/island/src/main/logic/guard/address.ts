/** A browser's address, read once per window and title. Only the site is kept. */

export const READ_TIMEOUT_MS = 300;
const KEEP = 50;

/** The origin of what an address bar shows, which leaves out the scheme. Undefined for searches and local files. */
export function originOf(text: string): string | undefined {
  const value = text.trim();
  if (!value || /\s/.test(value)) return undefined;
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    const web = url.protocol === 'https:' || url.protocol === 'http:';
    return web && url.hostname.includes('.') ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export interface Address {
  url?: string;
  /** Not read yet: the answer may still change what this window is. */
  pending: boolean;
}

interface Entry {
  title: string;
  done: boolean;
  url?: string;
  read: Promise<void>;
}

export function createAddressCache(read: (window: number) => Promise<string>, timeoutMs = READ_TIMEOUT_MS) {
  const entries = new Map<number, Entry>();

  function start(window: number, title: string): Entry {
    const entry: Entry = { title, done: false, read: Promise.resolve() };
    entry.read = read(window)
      .then(
        (text) => {
          const url = originOf(text);
          if (url) entry.url = url;
        },
        () => {},
      )
      .then(() => {
        entry.done = true;
      });
    entries.delete(window);
    entries.set(window, entry);
    if (entries.size > KEEP) entries.delete(entries.keys().next().value!);
    return entry;
  }

  return {
    async lookup(window: number, title: string): Promise<Address> {
      let entry = entries.get(window);
      if (entry?.title !== title) {
        entry = start(window, title);
        // Only the first look waits; later ones take what is there.
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([entry.read, new Promise((done) => (timer = setTimeout(done, timeoutMs)))]);
        clearTimeout(timer);
      }
      if (!entry.done) return { pending: true };
      return entry.url ? { url: entry.url, pending: false } : { pending: false };
    },
  };
}
