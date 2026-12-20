import { foldLookalikes } from './lookalikes.ts';
import type { Source } from './types.ts';

/** A rewritten copy of the input, with each character mapped to an original span. */
export interface View {
  text: string;
  starts: number[];
  ends: number[];
  source: Source;
}

export interface Normalized {
  /** Input with zero-width characters removed and NFKC applied. */
  text: string;
  /** Map a span of `text` back to a span of the input. */
  toOriginal(start: number, end: number): [number, number];
  /** `text`, then URL-decoded and base64/hex-decoded forms of parts of it. */
  views: View[];
}

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/;

export const spanOf = (view: View, start: number, end: number): [number, number] => [
  view.starts[start] ?? 0,
  view.ends[end - 1] ?? 0,
];

function append(view: View, out: string[], chars: string, start: number, end: number): void {
  for (let k = 0; k < chars.length; k++) {
    out.push(chars.charAt(k));
    view.starts.push(start);
    view.ends.push(end);
  }
}

function clean(input: string): View {
  const view: View = { text: '', starts: [], ends: [], source: 'plain' };
  const out: string[] = [];
  let i = 0;
  while (i < input.length) {
    const code = input.charCodeAt(i);
    if (code < 128) {
      append(view, out, input.charAt(i), i, i + 1);
      i += 1;
      continue;
    }
    const char = String.fromCodePoint(input.codePointAt(i) ?? code);
    if (!ZERO_WIDTH.test(char)) append(view, out, char.normalize('NFKC'), i, i + char.length);
    i += char.length;
  }
  view.text = foldLookalikes(out.join(''));
  return view;
}

function urlDecode(view: View): View | null {
  if (!/%[0-9a-f]{2}/i.test(view.text)) return null;
  const result: View = { text: '', starts: [], ends: [], source: 'url' };
  const out: string[] = [];
  // A run of escapes is decoded together so that multi-byte characters work.
  const pattern = /(?:%[0-9a-f]{2})+|[\s\S]/gi;
  for (let m = pattern.exec(view.text); m; m = pattern.exec(view.text)) {
    const token = m[0];
    const [start, end] = spanOf(view, m.index, m.index + token.length);
    let decoded: string | null = null;
    if (token.length > 1) {
      try {
        decoded = decodeURIComponent(token);
      } catch {
        decoded = null; // not valid UTF-8
      }
    }
    if (decoded === null) {
      for (let k = 0; k < token.length; k++) {
        const [from, to] = spanOf(view, m.index + k, m.index + k + 1);
        append(result, out, token.charAt(k), from, to);
      }
    } else if (decoded.length * 3 === token.length) {
      for (let k = 0; k < decoded.length; k++) {
        const [from, to] = spanOf(view, m.index + k * 3, m.index + k * 3 + 3);
        append(result, out, decoded.charAt(k), from, to);
      }
    } else {
      append(result, out, decoded, start, end);
    }
  }
  result.text = out.join('');
  return result;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64Bytes(blob: string): number[] {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of blob.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')) {
    buffer = ((buffer << 6) | BASE64.indexOf(char)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

const hexBytes = (blob: string): number[] =>
  (blob.match(/../g) ?? []).map((pair) => parseInt(pair, 16));

/** Bytes as text, or null if they are not readable UTF-8. */
function readable(bytes: number[]): string | null {
  let text: string;
  try {
    text = decodeURIComponent(bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
  } catch {
    return null;
  }
  return /^[\t\n\r\x20-\x7e\u00a0-\uffff]+$/.test(text) ? text : null;
}

export const decodeBase64 = (blob: string): string | null => readable(base64Bytes(blob));

function blobViews(view: View): View[] {
  const found: View[] = [];
  const pattern = /[A-Za-z0-9+/_-]{24,}={0,2}/g;
  for (let m = pattern.exec(view.text); m; m = pattern.exec(view.text)) {
    const blob = m[0];
    const isHex = blob.length % 2 === 0 && /^[0-9a-f]+$/i.test(blob);
    const text = isHex ? readable(hexBytes(blob)) : decodeBase64(blob);
    if (!text) continue;
    const [start, end] = spanOf(view, m.index, m.index + blob.length);
    found.push({
      text,
      starts: Array<number>(text.length).fill(start),
      ends: Array<number>(text.length).fill(end),
      source: isHex ? 'hex' : 'base64',
    });
  }
  return found;
}

export function normalize(input: string): Normalized {
  const plain = clean(input);
  const url = urlDecode(plain);
  const views = [plain, ...(url ? [url] : []), ...blobViews(plain)];
  return { text: plain.text, toOriginal: (start, end) => spanOf(plain, start, end), views };
}
