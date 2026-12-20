/** Turning the server's records into sentences. */
import type { CaseView, LogData, Range, Stats, TimelineItem } from './api.ts';

const FINDINGS: Record<string, string> = {
  'private-key': 'private key', 'aws-access-key': 'AWS key', 'github-token': 'GitHub token', 'stripe-key': 'Stripe key',
  'slack-token': 'Slack token', 'google-api-key': 'Google API key', 'openai-key': 'API key', 'anthropic-key': 'API key',
  jwt: 'sign-in token', 'connection-string': 'database password', 'secret-assignment': 'password or secret',
  'high-entropy': 'random-looking secret', email: 'email address', phone: 'phone number', card: 'card number',
  pan: 'PAN number', aadhaar: 'Aadhaar number', ifsc: 'IFSC code', ipv4: 'IP address',
  'internal-host': 'internal hostname', codename: 'company name', 'table-name': 'table name', 'api-path': 'API path',
  'graphql-type': 'GraphQL type', 'auth-logic': 'sign-in code',
};

/** Types that are a live credential, so there is something to rotate. */
const CREDENTIALS = new Set([
  'private-key', 'aws-access-key', 'github-token', 'stripe-key', 'slack-token', 'google-api-key', 'openai-key',
  'anthropic-key', 'jwt', 'connection-string', 'secret-assignment', 'high-entropy',
]);
export const hasCredential = (types: readonly string[]): boolean => types.some((t) => CREDENTIALS.has(t));

export const findingName = (type: string): string => FINDINGS[type] ?? type.replaceAll('-', ' ');

export function list(types: readonly string[]): string {
  const names = [...new Set(types.map(findingName))];
  if (names.length === 0) return 'sensitive text';
  if (names.length === 1) return names[0]!;
  return names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const greeting = (now: Date): string =>
  now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening';

/** A Whispers case where little is left to complete the picture. */
export const nearlyWhole = (c: CaseView): boolean => c.kind === 'whispers' && c.total > 0 && c.shared / c.total >= 0.75;

export function summaryLine(stats: Stats, range: Range, open: CaseView[]): string {
  const when = `this ${range}`;
  const pastes =
    stats.total === 0 ? `No pastes into AI tools ${when}.`
    : `${plural(stats.cleaned, 'paste was', 'pastes were')} cleaned ${when}.`;
  if (open.length === 0) return `${pastes} No open cases.`;
  const near = open.some(nearlyWhole) ? (open.length === 1 ? ', close to a full leak' : ', one of them close to a full leak') : '';
  return `${pastes} ${plural(open.length, 'case needs', 'cases need')} you${near}.`;
}

export type Mark = 'clean' | 'cleaned' | 'held';
const MARKS = 120;

/** Up to 120 marks, shared between the three outcomes. A group that exists gets at least one. */
export function barcode(stats: Stats): { marks: Mark[]; perMark: number } {
  if (stats.total === 0) return { marks: [], perMark: 0 };
  const length = Math.min(MARKS, stats.total);
  const share = (count: number) => (count === 0 ? 0 : Math.max(1, Math.round((count / stats.total) * length)));
  const held = share(stats.held + stats.blocked);
  const cleaned = share(stats.cleaned);
  const groups: [Mark, number][] = [['clean', Math.max(0, length - held - cleaned)], ['cleaned', cleaned], ['held', held]];
  return { marks: groups.flatMap(([mark, n]) => Array<Mark>(n).fill(mark)), perMark: Math.round(stats.total / length) || 1 };
}

export function titleOf(c: CaseView): string {
  if (c.trigger === 'whispers') {
    const asset = c.assets[0] ?? 'A system';
    return c.shared >= c.total ? `${asset} is fully described` : nearlyWhole(c) ? `${asset} is almost fully described` : `${asset} is being described`;
  }
  const what = list(c.findingTypes);
  if (c.eventKind === 'agent' && !c.findingTypes.length) return 'Coding agent stopped';
  if (c.eventKind === 'agent') return `Coding agent stopped at ${/^[aeiou]/i.test(what) ? 'an' : 'a'} ${what}`;
  if (c.trigger === 'exception') return `Original with ${what} sent with a reason`;
  if (c.eventKind === 'file') return `File with ${what} ${c.trigger === 'blocked' ? 'blocked' : 'held'}`;
  return `${capital(what)} ${c.trigger === 'blocked' ? 'blocked' : 'held'} before it was sent`;
}

export type Tone = 'red' | 'amber' | 'grey' | 'green';

/** More exposure is bad news: amber, or red from 10 points up. */
export const deltaTone = (delta: number): Tone => (delta >= 10 ? 'red' : delta > 0 ? 'amber' : delta < 0 ? 'green' : 'grey');

const HEARD: Record<string, string> = {
  acquisition: 'an acquisition', pricing: 'a pricing plan', roadmap: 'an unreleased roadmap', legal: 'a legal matter',
  architecture: 'internal architecture', other: 'confidential business information',
};

export function chipOf(c: CaseView): { text: string; tone: Tone } {
  if (c.status === 'closed') return { text: c.expected ? 'Expected' : 'Closed', tone: 'green' };
  if (c.status === 'watching') return { text: 'Watching', tone: 'grey' };
  if (c.trigger === 'whispers') return { text: 'At risk', tone: 'red' };
  if (c.trigger === 'blocked') return { text: 'Blocked', tone: 'grey' };
  if (c.trigger === 'exception') return { text: 'Exception', tone: 'amber' };
  return { text: 'Held', tone: 'amber' };
}

export const riskTone = (score: number): Tone => (score >= 80 ? 'red' : score >= 51 ? 'amber' : 'grey');

export const toolName = (destination: string, trust: readonly { match: string; name: string }[]): string =>
  trust.find((t) => destination === t.match || destination.endsWith(`.${t.match}`))?.name ?? (destination || 'unknown AI tool');

export function destinationLine(c: CaseView, trust: readonly { match: string; name: string }[]): string {
  const account = c.account === 'personal' || c.account === 'company' ? `${c.account} ` : '';
  return `${account}${toolName(c.destination, trust)}`;
}

export function why(c: CaseView, where: string, reason?: string): string {
  if (c.trigger === 'whispers') {
    const left = c.total - c.shared;
    const rest = left > 0 ? ` ${plural(left, 'more piece')} would complete the picture.` : ' Every piece is there.';
    return `Each piece looked small on its own, but ${c.shared} of the ${c.total} pieces of ${c.assets[0] ?? 'one system'} have now reached ${where}.${rest}`;
  }
  if (c.eventKind === 'agent') {
    const found = c.findingTypes.length ? `: ${list(c.findingTypes)}` : '';
    return `Hussh stopped ${where} on the laptop before it could read or send secrets${found}.`;
  }
  if (c.trigger === 'exception') return `The original went to ${where}. The reason given: “${reason ?? 'none'}”`;
  return `Hussh stopped this on the laptop: ${list(c.findingTypes)}, on its way to ${where}. It was not sent.`;
}

const ACTIONS: Record<string, string> = {
  'request-key-rotation': 'Key rotation requested', nudge: 'Nudge sent', 'approve-cleaned': 'Cleaned copy approved',
  'mark-expected': 'Marked as expected', close: 'Case closed', reopen: 'Case reopened', 'open-investigation': 'Investigation opened',
};
const OUTCOMES: Record<string, string> = { allowed: 'sent', cleaned: 'cleaned and sent', held: 'held on the laptop', blocked: 'blocked' };
const KINDS: Record<string, string> = { paste: 'Paste', file: 'File', agent: 'Agent request', exception: 'Original' };

const types = (data: LogData): string[] => (data.findings ?? []).map((f) => (typeof f === 'string' ? f : f.type));

export function describeItem(item: Pick<TimelineItem, 'type' | 'data'>): { text: string; tone: Tone | 'blue' } {
  const { data } = item;
  if (item.type === 'action') {
    const note = data.note ? `: ${data.note}` : '';
    return { text: `${ACTIONS[data.action ?? ''] ?? data.action}${note}`, tone: 'blue' };
  }
  if (item.type === 'admin') return { text: `Admin changed ${data.changed}`, tone: 'blue' };
  if (item.type === 'refused') return { text: `Raw data refused (${(data.types ?? []).join(', ')})`, tone: 'red' };
  const found = types(data).length ? `, ${list(types(data))}` : '';
  if (data.file?.counts && data.action === 'allowed') {
    return { text: `File checked on the laptop (${data.file.type}, ${data.file.size}), nothing to clean`, tone: 'green' };
  }
  if (data.file) {
    return { text: `File cleaned on the laptop (${data.file.type}, ${data.file.size})${found}`, tone: 'green' };
  }
  const outcome = data.kind === 'exception' ? 'sent with a reason' : (OUTCOMES[data.action ?? ''] ?? data.action);
  const tone = data.action === 'held' || data.action === 'blocked' ? 'red' : data.action === 'cleaned' ? 'green' : 'amber';
  if (data.agent?.calls) {
    const each = Object.entries(data.agent.calls);
    const all = each.reduce((sum, [, n]) => sum + n, 0);
    return { text: `Agent: ${plural(all, 'call')} allowed (${each.map(([tool, n]) => `${tool} ${n}`).join(', ')})`, tone: 'grey' };
  }
  if (data.agent) {
    const held = data.action === 'held';
    return { text: `Agent use of ${data.agent.tool} ${held ? 'held on the laptop' : 'allowed'}${found}`, tone: held ? 'red' : 'grey' };
  }
  const heard = (data.judge ?? []).map((j) => HEARD[typeof j === 'string' ? j : j.category]).filter(Boolean);
  const judged = heard.length ? `, looks like ${heard.join(' and ')}` : '';
  return { text: `${KINDS[data.kind ?? ''] ?? 'Event'} ${outcome}${found}${judged}`, tone };
}

const DAY = 86_400_000;

export function when(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (now.getTime() - date.getTime() < 6 * DAY) return date.toLocaleDateString('en-US', { weekday: 'short' });
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
