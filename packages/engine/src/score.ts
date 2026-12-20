import type { Finding, FindingType, Severity } from './types.ts';

/** 0.4 company tool with no training, 0.7 consumer account with opt-out, 1 personal or unknown. */
export type Exposure = 0.4 | 0.7 | 1;

/** Trust registry entry for the AI tool being pasted into. */
export interface Destination {
  trainsOnInputs: boolean;
  /** Free text, e.g. "30 days". Shown in reasons, not used in the score. */
  retention: string;
  accountType: 'company' | 'consumer' | 'personal' | 'unknown';
  exposure: Exposure;
}

export type Band = 'allow' | 'warn' | 'clean' | 'hold';

export interface Score {
  score: number;
  band: Band;
  reasons: string[];
}

const POINTS: Record<Severity, number> = { critical: 95, high: 75, medium: 50, low: 20 };
const CREDENTIAL_FLOOR = 80;

const NAMES: Record<FindingType, string> = {
  'private-key': 'private key', 'aws-access-key': 'AWS access key', 'github-token': 'GitHub token',
  'stripe-key': 'Stripe key', 'slack-token': 'Slack token', 'google-api-key': 'Google API key',
  'openai-key': 'OpenAI key', 'anthropic-key': 'Anthropic key', jwt: 'sign-in token (JWT)',
  'connection-string': 'database address with a password', 'secret-assignment': 'password or secret',
  'high-entropy': 'random-looking secret', email: 'email address', phone: 'phone number',
  card: 'card number', pan: 'PAN number', aadhaar: 'Aadhaar number', ifsc: 'IFSC code',
  ipv4: 'IP address', 'internal-host': 'internal server name', codename: 'company name or codename',
  'table-name': 'database table name', 'api-path': 'API endpoint', 'graphql-type': 'GraphQL type name', 'auth-logic': 'sign-in (auth) code',
  'env-block': '.env file content', 'code-block': 'source code',
};

const CREDENTIALS = new Set<FindingType>([
  'private-key', 'aws-access-key', 'github-token', 'stripe-key', 'slack-token', 'google-api-key',
  'openai-key', 'anthropic-key', 'jwt', 'connection-string', 'secret-assignment',
]);

/** A credential rated critical is treated as live. */
const isLiveCredential = (f: Finding): boolean => f.severity === 'critical' && CREDENTIALS.has(f.type);

function exposureReason(d?: Destination): string {
  if (d?.exposure === 0.4) return `Company tool that does not train on inputs (keeps data: ${d.retention})`;
  if (d?.exposure === 0.7) return `Consumer account with training turned off (keeps data: ${d.retention})`;
  return 'Personal or unknown tool, which may train on what you paste';
}

/** The lowest score of each band. The organisation's policy may move them. */
export interface Bands {
  warn: number;
  clean: number;
  hold: number;
}

const BANDS: Bands = { warn: 26, clean: 51, hold: 80 };

const bandFor = (score: number, bands: Bands): Band =>
  score >= bands.hold ? 'hold' : score >= bands.clean ? 'clean' : score >= bands.warn ? 'warn' : 'allow';

function contents(findings: readonly Finding[]): string[] {
  const counts = new Map<string, number>();
  for (const f of findings) counts.set(NAMES[f.type], (counts.get(NAMES[f.type]) ?? 0) + 1);
  return [...counts].map(([name, count]) => `Contains ${count} × ${name}`);
}

/**
 * Risk of sending `findings` (the items that would be visible) to `destination`.
 * `whispers` is the cumulative score M from CLAUDE.md, if the caller has one.
 */
export function score(findings: readonly Finding[], destination?: Destination, options: { whispers?: number; bands?: Bands } = {}): Score {
  const points = findings.map((f) => POINTS[f.severity]);
  // Not Math.max(...points): a large file has more findings than a call can take.
  const worst = points.reduce((a, b) => Math.max(a, b), 0);
  const serious = points.filter((p) => p >= 75).length;
  const others = worst >= 75 ? serious - 1 : 0;
  const base = Math.min(100, worst + 5 * others);

  const factor = destination?.exposure ?? 1;
  const reasons = findings.length > 0 ? [...contents(findings), exposureReason(destination)] : ['Nothing sensitive found'];
  let total = Math.round((base * Math.round(factor * 10)) / 10);

  const whispers = options.whispers ?? 0;
  if (whispers > total) {
    total = Math.min(100, Math.round(whispers));
    reasons.push('Earlier pastes already shared much of the same system');
  }
  if (total < CREDENTIAL_FLOOR && findings.some(isLiveCredential)) {
    total = CREDENTIAL_FLOOR;
    reasons.push('A live credential is always held');
  }
  return { score: total, band: bandFor(total, options.bands ?? BANDS), reasons };
}
