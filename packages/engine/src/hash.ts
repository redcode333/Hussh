import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Finding } from './types.ts';

export const saltedHash = (salt: string, value: string): string =>
  bytesToHex(sha256(utf8ToBytes(`${salt}\0${value}`)));

/** Lower-cases a term and joins its words with single spaces. */
export const normalizeTerm = (term: string): string =>
  (term.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');

/** Hash one company word or 2-3 word phrase for the company word list. */
export const hashTerm = (term: string, salt: string): string => saltedHash(salt, normalizeTerm(term));

/**
 * A fast test for "is this phrase's salted hash in the list?". It reuses one
 * buffer and only builds the hex string when the first four bytes match, because
 * a large paste can need more than 10,000 hashes.
 */
export function createHashMatcher(salt: string, hashes: readonly string[]): (phrase: string) => boolean {
  const wanted = new Set(hashes);
  const heads = new Set(hashes.map((h) => parseInt(h.slice(0, 8), 16)));
  const prefix = utf8ToBytes(`${salt}\0`);
  const buffer = new Uint8Array(prefix.length + 256);
  buffer.set(prefix);

  const encode = (phrase: string): Uint8Array => {
    if (phrase.length <= 256) {
      let i = 0;
      for (; i < phrase.length; i++) {
        const code = phrase.charCodeAt(i);
        if (code > 127) break;
        buffer[prefix.length + i] = code;
      }
      if (i === phrase.length) return buffer.subarray(0, prefix.length + i);
    }
    return utf8ToBytes(`${salt}\0${phrase}`);
  };

  return (phrase) => {
    const digest = sha256(encode(phrase));
    const head = new DataView(digest.buffer, digest.byteOffset).getUint32(0);
    return heads.has(head) && wanted.has(bytesToHex(digest));
  };
}

/** Salted SHA-256 of a finding's canonical value, for Whispers. */
export const fingerprint = (finding: Finding, orgSalt: string): string =>
  saltedHash(orgSalt, finding.canonical);
