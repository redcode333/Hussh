/**
 * A Bloom filter over salted FNV-1a hashes. It is a cheap first test: "no" is
 * certain, "yes" still has to be confirmed with SHA-256.
 */
export interface BloomData {
  /** The bit array as hex, 8 characters per 32 bits. */
  bits: string;
  /** Number of bit positions checked per entry. */
  k: number;
}

const K = 7;
const BITS_PER_TERM = 24;
const MIN_BITS = 8192;

/** Feed more characters into an FNV-1a state, so phrases can be hashed word by word. */
export function fnv(text: string, state = 0x811c9dc5): number {
  let h = state;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function mix(h: number): number {
  let x = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

function positions(hash: number, size: number, k: number, visit: (bit: number) => boolean): boolean {
  const step = mix(hash) | 1;
  for (let i = 0; i < k; i++) {
    if (!visit(((hash + Math.imul(i, step)) >>> 0) % size)) return false;
  }
  return true;
}

export function buildBloom(hashes: readonly number[]): BloomData {
  const words = new Uint32Array(Math.ceil(Math.max(MIN_BITS, hashes.length * BITS_PER_TERM) / 32));
  for (const hash of hashes) {
    positions(hash, words.length * 32, K, (bit) => {
      words[bit >>> 5] = (words[bit >>> 5] ?? 0) | (1 << (bit & 31));
      return true;
    });
  }
  return { bits: Array.from(words, (w) => w.toString(16).padStart(8, '0')).join(''), k: K };
}

/** Returns a function answering "might this hash be in the filter?". */
export function readBloom({ bits, k }: BloomData): (hash: number) => boolean {
  const words = Uint32Array.from(bits.match(/.{8}/g) ?? [], (hex) => parseInt(hex, 16));
  const size = words.length * 32;
  return (hash) => positions(hash, size, k, (bit) => ((words[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0);
}
