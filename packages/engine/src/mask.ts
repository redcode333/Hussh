import { resolveOverlaps } from './resolve.ts';
import type { Finding, FindingType, TermCategory } from './types.ts';

/** Placeholder to real value. Raw data: keep it on the device. */
export type Vault = Record<string, string>;

export interface MaskSession {
  vault: Vault;
  placeholders: Map<string, string>;
  counts: Map<string, number>;
}

export interface Masked {
  text: string;
  /** The session vault, including values from earlier calls. */
  vault: Vault;
}

const LABELS: Record<FindingType, string> = {
  'private-key': 'PRIVATE_KEY', 'aws-access-key': 'KEY', 'github-token': 'KEY', 'stripe-key': 'KEY',
  'slack-token': 'KEY', 'google-api-key': 'KEY', 'openai-key': 'KEY', 'anthropic-key': 'KEY', jwt: 'KEY',
  'connection-string': 'CONNECTION', 'secret-assignment': 'SECRET', 'high-entropy': 'SECRET',
  email: 'EMAIL', phone: 'PHONE', card: 'CARD', pan: 'PAN', aadhaar: 'AADHAAR', ifsc: 'IFSC',
  ipv4: 'IP', 'internal-host': 'HOST', codename: 'NAME', 'table-name': 'TABLE', 'api-path': 'PATH', 'graphql-type': 'TYPE', 'auth-logic': 'AUTH', 'env-block': 'ENV', 'code-block': 'CODE',
};

export const createMaskSession = (): MaskSession => ({ vault: {}, placeholders: new Map(), counts: new Map() });

function placeholderFor(value: string, type: FindingType, category: TermCategory | undefined, text: string, session: MaskSession): string {
  const known = session.placeholders.get(value);
  if (known && !text.includes(known)) return known;
  const label = category ? category.toUpperCase() : LABELS[type];
  let n = session.counts.get(label) ?? 0;
  let placeholder: string;
  do placeholder = `[${label}_${++n}]`;
  while (text.includes(placeholder));
  session.counts.set(label, n);
  session.placeholders.set(value, placeholder);
  session.vault[placeholder] = value;
  return placeholder;
}

/** Replace findings with placeholders. Code blocks and structure names are left readable. */
export function mask(text: string, findings: readonly Finding[], session: MaskSession = createMaskSession()): Masked {
  let out = '';
  let last = 0;
  for (const { start, end, type, category } of resolveOverlaps(findings, text)) {
    out += text.slice(last, start) + placeholderFor(text.slice(start, end), type, category, text, session);
    last = end;
  }
  return { text: out + text.slice(last), vault: session.vault };
}

/** Put real values back into an AI reply. */
export function rehydrate(text: string, vault: Vault): string {
  return text.replace(/\[[A-Z_]+_\d+\]/g, (placeholder) => vault[placeholder] ?? placeholder);
}
