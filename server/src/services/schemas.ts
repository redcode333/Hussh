import { z } from 'zod';

const short = z.string().min(1).max(100);
export const fingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const registerSchema = z.strictObject({ enrolmentCode: z.string().max(200), deviceName: short, osUserHash: fingerprintSchema, team: short.optional() });

export const judgeCategory = z.enum(['acquisition', 'pricing', 'roadmap', 'legal', 'architecture', 'other']);
const confidence = z.number().min(0).max(1);
/** What a model must answer. */
export const judgeReplySchema = z.object({
  labels: z.array(z.object({ category: judgeCategory, confidence, reason: z.string().max(500) })).max(10),
});
const term = z.string().trim().min(1).max(80);
export const wordsAddSchema = z.strictObject({
  terms: z.array(z.strictObject({ term, category: z.enum(['customer', 'project', 'codename', 'person']).nullable().optional() })).max(5000),
});
export const wordsRemoveSchema = z.strictObject({ terms: z.array(term).max(5000) });

export const judgeTextSchema = z.strictObject({ maskedText: z.string().min(1).max(200_000) });
export const judgeSettingsSchema = z.strictObject({
  provider: z.enum(['gemini', 'openai', 'anthropic', 'ollama']),
  model: z.string().trim().regex(/^[\w.:/@-]{0,100}$/),
  baseUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(300)]),
  // Printable characters only: anything else would fail inside a header, with the value in the error.
  apiKey: z.string().trim().max(500).regex(/^[\x21-\x7e]*$/).nullable().optional(),
  enabled: z.boolean(),
});

const findingType = z.string().regex(/^[a-z-]{1,40}$/);
/** A file cleaned in the drop zone. Never its name: only what kind it was and what was in it. */
const fileSchema = z.strictObject({
  type: z.string().regex(/^[a-z0-9]{1,8}$/),
  size: z.enum(['<100KB', '100KB-1MB', '1-10MB', '10-50MB']),
  /** Risk of the original. The event's score is the cleaned copy's. */
  before: z.number().int().min(0).max(100),
  counts: z.record(findingType, z.number().int().min(1).max(10_000_000)),
});

const toolName = z.string().regex(/^[\w.:-]{1,80}$/);
const count = z.number().int().min(1).max(10_000_000);
/**
 * Never a tool's input. A held call: which tool, and counts of what was found.
 * Allowed calls: how many of each tool since the last report.
 */
const agentSchema = z.strictObject({
  tool: toolName.optional(),
  counts: z.record(findingType, count),
  calls: z.record(toolName, count).optional(),
}).refine((a) => (a.tool === undefined) !== (a.calls === undefined), 'a tool or a count of calls');

export const eventSchema = z.strictObject({
  kind: z.enum(['paste', 'file', 'agent', 'exception']),
  destination: z.strictObject({ app: short, domain: z.string().max(200), accountType: z.enum(['company', 'consumer', 'personal', 'unknown']) }),
  findings: z.array(z.strictObject({
    type: findingType,
    severity: z.enum(['critical', 'high', 'medium', 'low']),
    fingerprint: fingerprintSchema.optional(),
  })).max(500),
  score: z.number().int().min(0).max(100),
  band: z.enum(['allow', 'warn', 'clean', 'hold']),
  action: z.enum(['allowed', 'cleaned', 'held', 'blocked']),
  maskedPreview: z.string().max(500).optional(),
  /** What the context judge made of it. Its reason is free text and is not kept. */
  judge: z.array(z.strictObject({ category: judgeCategory, confidence })).max(10).optional(),
  reason: z.string().max(500).optional(),
  file: fileSchema.optional(),
  agent: agentSchema.optional(),
  ts: z.iso.datetime(),
}).refine((e) => !e.agent || e.kind === 'agent', { path: ['agent'], message: 'only for a coding agent' }).refine((e) => !e.agent?.calls || e.action === 'allowed', { path: ['agent', 'calls'], message: 'only for allowed calls' }).refine((e) => !e.file || (e.kind === 'file' && (e.action === 'cleaned' || e.action === 'allowed')), {
  path: ['file'], message: 'only for a cleaned file',
});

const bands = z.strictObject({ warn: z.number().int(), clean: z.number().int(), hold: z.number().int() })
  .refine((b) => b.warn > 0 && b.warn < b.clean && b.clean < b.hold && b.hold <= 100, 'bands must rise');
const threshold = z.number().gt(0).max(1);

/** Where "Open in company AI" goes on a laptop. */
const companyTool = z.strictObject({ name: short, url: z.url({ protocol: /^https$/ }).max(300) });

export const policySchema = z.strictObject({
  bands,
  whispersThreshold: threshold,
  holdUnknownTools: z.boolean(),
  /** Coding agents are stopped while Hussh is not running on the laptop. */
  failClosed: z.boolean().optional(),
  companyTool: companyTool.optional(),
  teams: z.record(z.string().max(100), z.strictObject({
    bands: bands.optional(), whispersThreshold: threshold.optional(), holdUnknownTools: z.boolean().optional(),
    companyTool: companyTool.optional(),
  })),
});

export const trustSchema = z.strictObject({
  match: z.string().min(1).max(200),
  name: short,
  trainsOnInputs: z.enum(['yes', 'no', 'unknown']),
  retention: short,
  enterpriseTier: short,
  accountType: z.enum(['company', 'consumer', 'personal', 'unknown']),
  exposure: z.union([z.literal(0.4), z.literal(0.7), z.literal(1)]),
  source: z.string().max(300),
  checkedAt: short,
});

export const assetSchema = z.strictObject({
  name: short,
  criticality: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  pieces: z.array(z.strictObject({
    name: short,
    kind: z.enum(['table', 'endpoint', 'host', 'auth', 'secret']),
    /** Salted SHA-256, as devices send them. Stored as HMAC. */
    fingerprints: z.array(fingerprintSchema).max(50).optional(),
    /** A name to look for in masked previews; * stands for any letters or digits. */
    pattern: z.string().min(3).max(100).optional(),
  }).refine((p) => p.pattern !== undefined || (p.fingerprints?.length ?? 0) > 0, 'needs fingerprints or a pattern')).min(1).max(100),
});

export const actionSchema = z.strictObject({
  action: z.enum(['request-key-rotation', 'nudge', 'approve-cleaned', 'mark-expected', 'close', 'reopen', 'open-investigation']),
  note: z.string().max(500).optional(),
}).refine((a) => a.action !== 'open-investigation' || (a.note?.trim().length ?? 0) >= 5, { path: ['note'], message: 'say why the investigation is needed' });

export type JudgeInput = z.infer<typeof judgeSettingsSchema>;
export type JudgeProvider = JudgeInput['provider'];
export type JudgeLabel = z.infer<typeof judgeReplySchema>['labels'][number];
export type EventInput = z.infer<typeof eventSchema>;
/** What is stored: the server adds the pseudonym bound to the sending device. */
export type StoredEvent = EventInput & { pseudonymousUser: string };
export type Policy = z.infer<typeof policySchema>;
export type TrustEntry = z.infer<typeof trustSchema>;
export type AssetInput = z.infer<typeof assetSchema>;
export type CaseAction = z.infer<typeof actionSchema>['action'];
