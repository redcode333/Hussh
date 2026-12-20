/**
 * DEMO DATA ONLY. Fills an empty database with a made-up organisation: three assets,
 * two AI tools marked as checked, one unlisted site and 50 events over a month, with one case
 * already being watched and one closed. No real people or secrets.
 *
 *   npm run seed -w server     (uses the same environment as the server)
 */
import { createHash } from 'node:crypto';
import { fingerprint, type FindingType } from '@hussh/engine';
import { buildApp } from '../server/src/app.ts';
import { actOnCase, listCases } from '../server/src/services/cases.ts';
import { loadConfig } from '../server/src/config.ts';
import { ingest, registerDevice } from '../server/src/services/events.ts';
import { rawDataTypes } from '../server/src/services/guard.ts';
import { assetSchema, eventSchema, trustSchema, type EventInput } from '../server/src/services/schemas.ts';
import { saveAsset } from '../server/src/services/whispers.ts';
import { createCompanyWords } from '../server/src/services/company.ts';

const { app, ctx } = await buildApp(loadConfig(process.env));
const { db, t } = ctx.store;

if ((await db.select().from(t.events).limit(1)).length > 0) {
  console.error('The database already has events. Demo data is only added to an empty one.');
  await app.close();
  process.exit(1);
}

const print = (type: FindingType, value: string): string =>
  fingerprint({ type, severity: 'low', start: 0, end: 0, value, canonical: value, source: 'plain' }, ctx.salt) ?? '';

const HOST = 'demo-payments-db.int.corp';
const assets = [
  { name: 'payment-engine', criticality: 3, pieces: [
    { name: 'payments database', kind: 'host', fingerprints: [print('internal-host', HOST)] },
    { name: 'ledger table', kind: 'table', fingerprints: [print('table-name', 'demo_ledger')] },
    { name: 'refund endpoint', kind: 'endpoint', pattern: '/api/demo-refunds' },
    { name: 'settlement tables', kind: 'table', pattern: 'demo_settlement_*' },
    { name: 'payment auth', kind: 'auth', pattern: 'demo-payments-auth.ts' },
  ] },
  { name: 'customer-records', criticality: 2, pieces: [
    { name: 'customer table', kind: 'table', pattern: 'demo_customers' },
    { name: 'customer endpoint', kind: 'endpoint', pattern: '/api/demo-customers' },
    { name: 'address table', kind: 'table', pattern: 'demo_addresses' },
  ] },
  { name: 'sign-in service', criticality: 3, pieces: [
    { name: 'session store', kind: 'auth', pattern: 'demo-session-store.ts' },
    { name: 'token endpoint', kind: 'endpoint', pattern: '/api/demo-token' },
  ] },
];
for (const asset of assets) await saveAsset(ctx, assetSchema.parse(asset));

// Invented names, so that the island has company words to mask.
await createCompanyWords(ctx, loadConfig(process.env).SERVER_MASTER_KEY).add([
  { term: 'Northwind Labs', category: 'customer' },
  { term: 'Project Falcon', category: 'project' },
  { term: 'Bluebird', category: 'codename' },
]);

for (const [match, name, accountType, exposure] of [
  ['demo-assistant.example.test', 'DEMO company assistant', 'company', 0.4],
  ['demo-chat.example.test', 'DEMO consumer chat', 'consumer', 0.7],
] as const) {
  const entry = trustSchema.parse({
    match, name, accountType, exposure, trainsOnInputs: 'no', retention: '30 days (demo)',
    enterpriseTier: 'demo', source: 'DEMO DATA', checkedAt: '2026-12-20',
  });
  await db.insert(t.trust).values({ match, entry: JSON.stringify(entry) }).onConflictDoNothing();
}

const laptops = [];
for (const [index, team] of ['payments', 'payments', 'support', 'platform'].entries()) {
  const osUserHash = createHash('sha256').update(`demo-user-${index + 1}`).digest('hex');
  const { deviceId, pseudonym } = await registerDevice(ctx, `DEMO-laptop-${index + 1}`, osUserHash, team);
  laptops.push({ id: deviceId, team, pseudonym });
}

const tools = {
  personal: { app: 'ChatGPT', domain: 'chatgpt.com', accountType: 'personal' },
  company: { app: 'DEMO company assistant', domain: 'demo-assistant.example.test', accountType: 'company' },
  consumer: { app: 'DEMO consumer chat', domain: 'demo-chat.example.test', accountType: 'consumer' },
  other: { app: 'Claude', domain: 'claude.ai', accountType: 'personal' },
  unlisted: { app: 'DEMO pdf tool', domain: 'demo-pdf-tool.example.test', accountType: 'unknown' },
} as const;

interface Step extends Partial<EventInput> {
  user: number;
  day: number;
}
const finding = (type: string, severity: 'critical' | 'high' | 'medium' | 'low', value?: string) => ({
  type, severity, ...(value ? { fingerprint: print(type as FindingType, value) } : {}),
});

// The story: one person describes the payment engine to a personal chatbot, a piece at a time.
const story: Step[] = [
  // Both have been in use for a month, so neither counts as new this week.
  { user: 1, day: 30, maskedPreview: 'rewrite this paragraph', score: 0 },
  { user: 3, day: 29, destination: tools.other, maskedPreview: 'explain this error message', score: 0 },
  { user: 0, day: 6, maskedPreview: 'why is SELECT * FROM demo_ledger slow?', findings: [finding('table-name', 'low', 'demo_ledger')] },
  { user: 0, day: 5, maskedPreview: 'POST /api/demo-refunds returns 500', findings: [finding('api-path', 'low', '/api/demo-refunds')] },
  { user: 0, day: 3, maskedPreview: 'join demo_settlement_batches to demo_ledger', findings: [finding('table-name', 'low', 'demo_settlement_batches')] },
  { user: 0, day: 1, maskedPreview: 'review demo-payments-auth.ts', score: 38, band: 'warn', findings: [finding('auth-logic', 'low', 'demo-payments-auth.ts')] },
  { user: 1, day: 2, action: 'held', band: 'hold', score: 95, maskedPreview: 'key is [KEY_1]', findings: [finding('aws-access-key', 'critical', 'demo-fingerprint-only-1')] },
  { user: 2, day: 4, action: 'blocked', band: 'hold', score: 100, kind: 'file', maskedPreview: 'export of demo_customers, [EMAIL_1] [PHONE_1]', findings: [finding('email', 'high'), finding('phone', 'high')] },
  { user: 3, day: 1, action: 'held', band: 'hold', score: 80, kind: 'agent', maskedPreview: 'agent asked to read the env file', findings: [finding('secret-assignment', 'critical', 'demo-fingerprint-only-2')] },
  { user: 0, day: 0, kind: 'exception', score: 50, band: 'warn', reason: 'DEMO: customer asked us to check their address', maskedPreview: 'mail to [EMAIL_1]', findings: [finding('email', 'medium')] },
  // A site nobody has listed, and a second system being described, not far enough to raise a case.
  { user: 2, day: 1, destination: tools.unlisted, kind: 'file', action: 'cleaned', band: 'clean', score: 53, maskedPreview: 'summarise: contact [EMAIL_1]', findings: [finding('email', 'medium')] },
  { user: 3, day: 0, destination: tools.unlisted, maskedPreview: 'summarise this public brochure', score: 0 },
  { user: 2, day: 2, maskedPreview: 'count rows in demo_customers', findings: [finding('table-name', 'low', 'demo_customers')] },
  { user: 2, day: 1, maskedPreview: 'GET /api/demo-customers is empty', findings: [finding('api-path', 'low', '/api/demo-customers')] },
];

const filler: Step[] = Array.from({ length: 50 - story.length }, (_, i) => {
  const cleaned = i % 3 === 0;
  return {
    user: (i % 3) + 1,
    day: i % 14,
    destination: i % 2 === 0 ? tools.company : tools.consumer,
    action: cleaned ? 'cleaned' : 'allowed',
    band: cleaned ? 'clean' : 'allow',
    score: cleaned ? 53 : i % 5,
    maskedPreview: cleaned ? 'draft a reply to [EMAIL_1] about order 1042' : 'how do I centre a div?',
    findings: cleaned ? [finding('email', 'medium')] : [],
  };
});

const DAY = 86_400_000;
let added = 0;
for (const { user, day, ...over } of [...story, ...filler].sort((a, b) => b.day - a.day)) {
  const laptop = laptops[user];
  if (!laptop) throw new Error('No such demo laptop');
  const event = eventSchema.parse({
    kind: 'paste', destination: tools.personal,
    findings: [], score: 20, band: 'allow', action: 'allowed',
    ts: new Date(Date.now() - day * DAY - (50 - added) * 60_000).toISOString(),
    ...over,
  });
  const raw = rawDataTypes(event);
  if (raw.length > 0) throw new Error(`Demo event ${added} would be refused: ${raw.join(', ')}`);
  await ctx.lock(() => ingest(ctx, laptop, event));
  added++;
}

// An admin has already dealt with two of them.
const found = await listCases(ctx);
for (const [trigger, action] of [['exception', 'nudge'], ['blocked', 'close']] as const) {
  const target = found.find((c) => c.trigger === trigger);
  if (target) await ctx.lock(() => actOnCase(ctx, target.id, action));
}

const cases = await db.select().from(t.cases);
console.log(`Added DEMO data: ${assets.length} assets, ${added} events, ${cases.length} cases.`);
await app.close();
