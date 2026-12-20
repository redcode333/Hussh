import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { append } from './chain.ts';
import type { Context } from './context.ts';
import type { CaseAction, StoredEvent } from './schemas.ts';

export interface CaseInput {
  kind: 'whispers' | 'event';
  pseudonym: string;
  destination: string;
  /** Empty for event cases. */
  asset: string;
  score: number;
  shared: number;
  total: number;
  seqs: number[];
}

const assetsOf = (column: string): string[] => (column ? (JSON.parse(column) as string[]) : []);

/**
 * One case per person, destination and kind per day (UTC). Later events that day join
 * its timeline. A Whispers case marked expected keeps absorbing that asset on later
 * days too, without being raised again.
 */
export async function openCase({ store: { db, t } }: Context, input: CaseInput): Promise<void> {
  const { seqs, asset, ...fields } = input;
  const now = new Date().toISOString();
  const key = JSON.stringify([input.kind, input.pseudonym, input.destination, now.slice(0, 10)]);
  const same = await db.select().from(t.cases).where(
    and(eq(t.cases.kind, input.kind), eq(t.cases.pseudonym, input.pseudonym), eq(t.cases.destination, input.destination)),
  );
  const expected = asset ? same.find((c) => c.expected === 1 && assetsOf(c.asset).includes(asset)) : undefined;
  const existing = expected ?? same.find((c) => c.key === key);
  const id = existing?.id ?? randomUUID();

  if (!existing) {
    const column = JSON.stringify(asset ? [asset] : []);
    await db.insert(t.cases).values({ ...fields, asset: column, id, key, status: 'open', expected: 0, createdAt: now, updatedAt: now });
  } else {
    const linked = new Set((await db.select().from(t.caseEvents).where(eq(t.caseEvents.caseId, id))).map((l) => l.seq));
    // Only something new reopens a closed case, and never one marked expected.
    const reopen = existing.status === 'closed' && !existing.expected && seqs.some((seq) => !linked.has(seq));
    const assets = [...new Set([...assetsOf(existing.asset), ...(asset ? [asset] : [])])];
    // The counts shown are those of the highest-scoring asset.
    const counts = input.score >= existing.score ? { score: input.score, shared: input.shared, total: input.total } : {};
    await db.update(t.cases)
      .set({ ...counts, asset: JSON.stringify(assets), status: reopen ? 'open' : existing.status, updatedAt: now })
      .where(eq(t.cases.id, id));
  }
  for (const seq of seqs) {
    await db.insert(t.caseEvents).values({ key: `${id}:${seq}`, caseId: id, seq }).onConflictDoNothing();
  }
}

export async function findCase({ store: { db, t } }: Context, id: string) {
  const [row] = await db.select().from(t.cases).where(eq(t.cases.id, id));
  return row;
}

/** Cases with what an admin needs to tell them apart: the team, and what opened each one. */
async function views({ store: { db, t } }: Context, rows: (typeof t.cases.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const links = await db.select().from(t.caseEvents).where(inArray(t.caseEvents.caseId, rows.map((r) => r.id)));
  const stored = links.length ? await db.select().from(t.events).where(inArray(t.events.seq, links.map((l) => l.seq))) : [];
  const events = new Map(stored.filter((e) => e.type === 'event').map((e) => [e.seq, JSON.parse(e.payload) as StoredEvent]));
  const devices = await db.select().from(t.devices);

  return rows.map((row) => {
    const own = links.filter((l) => l.caseId === row.id).sort((a, b) => a.seq - b.seq).flatMap((l) => events.get(l.seq) ?? []);
    const last = own.at(-1);
    const trigger = row.kind === 'whispers' ? 'whispers' : last?.kind === 'exception' ? 'exception' : (last?.action ?? 'held');
    return {
      id: row.id, kind: row.kind, pseudonymousUser: row.pseudonym, destination: row.destination,
      assets: assetsOf(row.asset), status: row.status, expected: row.expected === 1, score: row.score,
      shared: row.shared, total: row.total, createdAt: row.createdAt, updatedAt: row.updatedAt,
      team: devices.find((d) => d.pseudonym === row.pseudonym)?.team ?? '',
      trigger,
      eventKind: last?.kind ?? 'paste',
      account: last?.destination?.accountType ?? 'unknown',
      findingTypes: [...new Set(own.flatMap((e) => (e.findings ?? []).map((f) => f.type)))],
    };
  });
}

export async function listCases(ctx: Context, status?: string) {
  const { db, t } = ctx.store;
  const query = db.select().from(t.cases);
  const rows = await (status ? query.where(eq(t.cases.status, status)) : query).orderBy(desc(t.cases.updatedAt));
  return views(ctx, rows);
}

/** A case and its events, oldest first. Device ids are left out: they would identify the person. */
export async function caseDetail(ctx: Context, id: string) {
  const row = await findCase(ctx, id);
  if (!row) return undefined;
  const { db, t } = ctx.store;
  const seqs = (await db.select().from(t.caseEvents).where(eq(t.caseEvents.caseId, id))).map((l) => l.seq);
  const events = seqs.length ? await db.select().from(t.events).where(inArray(t.events.seq, seqs)).orderBy(asc(t.events.seq)) : [];
  return {
    ...(await views(ctx, [row]))[0]!,
    timeline: events.map((e) => ({ id: e.id, type: e.type, receivedAt: e.receivedAt, data: JSON.parse(e.payload) as unknown })),
  };
}

const NEXT_STATUS: Record<CaseAction, string> = {
  'request-key-rotation': 'watching', nudge: 'watching', 'approve-cleaned': 'watching',
  'open-investigation': 'watching', 'mark-expected': 'closed', close: 'closed', reopen: 'open',
};

/**
 * Record an action. Only open-investigation returns who the person is. A nudge is
 * also queued for their laptop; the other actions are a record only.
 */
export async function actOnCase(ctx: Context, id: string, action: CaseAction, note?: string) {
  const row = await findCase(ctx, id);
  if (!row) return undefined;
  const { db, t } = ctx.store;
  const audit = await append(ctx.store, 'action', '', { caseId: id, action, note });
  const expected = action === 'mark-expected' ? 1 : action === 'reopen' ? 0 : row.expected;
  const status = NEXT_STATUS[action];
  await db.update(t.cases).set({ status, expected, updatedAt: audit.receivedAt }).where(eq(t.cases.id, id));
  await db.insert(t.caseEvents).values({ key: `${id}:${audit.seq}`, caseId: id, seq: audit.seq });

  if (action === 'nudge') {
    const message = note ?? `Security asks you to take care with what you share with ${row.destination}.`;
    await db.insert(t.notices).values({ id: audit.id, pseudonym: row.pseudonym, caseId: id, message, createdAt: audit.receivedAt });
  }

  const [updated] = await views(ctx, [{ ...row, status, expected, updatedAt: audit.receivedAt }]);
  const result = { case: updated!, auditId: audit.id };
  if (action !== 'open-investigation') return result;
  const devices = await db.select().from(t.devices).where(eq(t.devices.pseudonym, row.pseudonym));
  return {
    ...result,
    identity: {
      pseudonymousUser: row.pseudonym,
      devices: devices.map((d) => ({ name: d.name, team: d.team, registeredAt: d.createdAt })),
    },
  };
}

const NOTICE_DAYS = 7;

/** Messages for one person's laptop from the last week, oldest first. */
export async function noticesFor({ store: { db, t } }: Context, pseudonym: string) {
  const since = new Date(Date.now() - NOTICE_DAYS * 86_400_000).toISOString();
  const rows = await db.select().from(t.notices)
    .where(and(eq(t.notices.pseudonym, pseudonym), gte(t.notices.createdAt, since)))
    .orderBy(asc(t.notices.createdAt));
  return rows.map((n) => ({ id: n.id, message: n.message, createdAt: n.createdAt }));
}
