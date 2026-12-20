import type { Finding, FindingType, Severity } from '@hussh/engine';

const NAMES: Partial<Record<FindingType, string>> = {
  'private-key': 'Private key', 'aws-access-key': 'AWS key', 'github-token': 'GitHub token', 'stripe-key': 'Stripe key',
  'slack-token': 'Slack token', 'google-api-key': 'Google API key', 'openai-key': 'API key', 'anthropic-key': 'API key',
  jwt: 'Sign-in token', 'connection-string': 'Database password', 'secret-assignment': 'Password or secret',
  'high-entropy': 'Random-looking secret', email: 'Email address', phone: 'Phone number', card: 'Card number',
  pan: 'PAN number', aadhaar: 'Aadhaar number', ifsc: 'IFSC code', ipv4: 'IP address',
  'internal-host': 'Internal hostname', codename: 'Company name',
};

export const nameOf = (type: FindingType): string => NAMES[type] ?? 'Sensitive text';

export const dotOf: Record<Severity, string> = { critical: '#C2412D', high: '#D98A1F', medium: '#C9A93A', low: '#1F7A66' };

/** Enough of the value to recognise it, on screen only. */
export const shortened = (value: string): string =>
  value.length <= 28 ? value : `${value.slice(0, 14)}…${value.slice(-6)}`;

export const worst = (findings: readonly Finding[]): Finding | undefined => {
  const rank: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };
  return [...findings].sort((a, b) => rank[b.severity] - rank[a.severity])[0];
};
