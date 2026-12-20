import { clipboard, ClipboardItem } from 'electron';
import type { Clipping } from '../logic/guard/vault.ts';

async function format(items: ClipboardItem[], type: string): Promise<string | undefined> {
  const item = items.find((i) => i.types.includes(type));
  if (!item) return undefined;
  try {
    return await ((await item.getType(type)) as Blob).text();
  } catch {
    return undefined;
  }
}

/** Text, with its formatted forms so that putting it back loses nothing of them. */
export function createClipboard() {
  let cached: Clipping = { text: '' };
  return {
    async read(): Promise<Clipping> {
      const text = await clipboard.readText();
      // Reading every format is slow, so only when the text is new.
      if (text !== cached.text) {
        const items = text ? await clipboard.read() : [];
        const html = await format(items, 'text/html');
        const rtf = await format(items, 'text/rtf');
        cached = { text, ...(html ? { html } : {}), ...(rtf ? { rtf } : {}) };
      }
      return cached;
    },
    async write({ text, html, rtf }: Clipping): Promise<void> {
      if (html || rtf) {
        try {
          await clipboard.write([
            new ClipboardItem({ 'text/plain': text, ...(html ? { 'text/html': html } : {}), ...(rtf ? { 'text/rtf': rtf } : {}) }),
          ]);
          return;
        } catch {
          // A format that cannot be written: the text still can.
        }
      }
      await clipboard.writeText(text);
    },
  };
}
