import { detect, type FindingType } from '@hussh/engine';

// Secrets the caller must send to prove who they are. They are checked, never stored.
const CREDENTIAL_KEYS = new Set(['password', 'enrolmentCode']);
const HEX_KEYS = new Set(['fingerprint', 'fingerprints', 'osUserHash']);
// An AI tool can live on an internal address, and asset patterns name hosts on purpose.
const ADDRESS_KEYS = new Set(['domain', 'match', 'pattern', 'url']);

/**
 * Types of raw sensitive data (medium or worse) anywhere in a payload, keys included.
 * The data itself is never returned.
 */
export function rawDataTypes(payload: unknown, key = ''): FindingType[] {
  if (typeof payload === 'string') {
    if (CREDENTIAL_KEYS.has(key) || (HEX_KEYS.has(key) && /^[0-9a-f]{64}$/.test(payload))) return [];
    return detect(payload)
      .filter((f) => f.severity !== 'low')
      .filter((f) => !(ADDRESS_KEYS.has(key) && (f.type === 'internal-host' || f.type === 'ipv4')))
      .map((f) => f.type);
  }
  if (Array.isArray(payload)) return payload.flatMap((item) => rawDataTypes(item, key));
  if (payload !== null && typeof payload === 'object') {
    return Object.entries(payload).flatMap(([k, v]) => [...rawDataTypes(k), ...rawDataTypes(v, k)]);
  }
  return [];
}
