export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type FindingType =
  | 'private-key' | 'aws-access-key' | 'github-token' | 'stripe-key' | 'slack-token'
  | 'google-api-key' | 'openai-key' | 'anthropic-key' | 'jwt' | 'connection-string'
  | 'secret-assignment' | 'high-entropy'
  | 'email' | 'phone' | 'card' | 'pan' | 'aadhaar' | 'ifsc' | 'ipv4' | 'internal-host'
  | 'codename' | 'table-name' | 'api-path' | 'graphql-type' | 'auth-logic' | 'env-block' | 'code-block';

/** Where a finding was seen: the text itself, or a decoded form of part of it. */
export type Source = 'plain' | 'url' | 'base64' | 'hex';

/** What kind of company term something is. */
export type TermCategory = 'customer' | 'project' | 'codename' | 'person';

export interface Finding {
  type: FindingType;
  severity: Severity;
  /** Offsets into the original text (UTF-16 code units, end exclusive). */
  start: number;
  end: number;
  /** Exactly `original.slice(start, end)`. Raw: never send it off the device. */
  value: string;
  /** The value after evasion tricks are undone. Raw too. Used by fingerprint(). */
  canonical: string;
  source: Source;
  /** Only for company terms that were given one. */
  category?: TermCategory;
}

const CONTEXT = new Set<FindingType>(['code-block', 'env-block', 'table-name', 'api-path', 'graphql-type', 'auth-logic']);

/** Context findings (code blocks and structure names) are reported but never masked. */
export const isContext = (type: FindingType): boolean => CONTEXT.has(type);
