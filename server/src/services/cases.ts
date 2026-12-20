import { randomUUID } from 'node:crypto';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { append } from './chain.ts';
import type { Context } from './context.ts';
import type { CaseAction } from './schemas.ts';

export interface CaseInput {
  kind: 'whispers' | 'event';
  pseudonym: string;
  destination: string;
  asset: string;
  score: number;
  shared: number;
  total: number;
  seqs: number[];
  isNews: boolean;
}

export async function openCase({ store: { db, t } }: Context, input: CaseInput): Promise<void> {
  const { seqs, isNews, ...fields } = input;
  const key = JSON.stringify([input.kind, input.pseudonym, input.destination, input.asset]);
  const now = new Date().toISOString();
  const [existing] = await db.select().from(t.cases).where(eq(t.cases.key, key));
  const id = existing?.id ?? randomUUID();
  if (!existing) {
    await db.insert(t.cases).values({ ...fields, id, key, status: 'open', expected: 0, createdAt: now, updatedAt: now });
  } else {
    // "Mark expected" means: do not raise this again.
    const reopen = existing.status === 'closed' && !existing.expected && isNews;
    await db.update(t.cases).set({
      score: Math.max(existing.score, input.score), shared: input.shared, total: input.total,
      status: reopen ? 'open' : existing.status, updatedAt: now,
    }).where(eq(t.cases.id, id));
  }
  for (const seq of seqs) {
    await db.insert(t.caseEvents).values({ key: `${id}:${seq}`, caseId: id, seq }).onConflictDoNothing();
  }
}

type CaseRow = Awaited<ReturnType<typeof findCase>>;

const view = (row: NonNullable<CaseRow>) => ({
  id: row.id, kind: row.kind, pseudonymousUser: row.pseudonym, destination: row.destination,
  asset: row.asset || null, status: row.status, expected: row.expected === 1, score: row.score,
  shared: row.shared, total: row.total, createdAt: row.createdAt, updatedAt: row.updatedAt,
});

export async function findCase({ store: { db, t } }: Context, id: string) {
  const [row] = await db.select().from(t.cases).where(eq(t.cases.id, id));
  return row;
}

export async function listCases({ store: { db, t } }: Context, status?: string) {
  const query = db.select().from(t.cases);
  const rows = await (status ? query.where(eq(t.cases.status, status)) : query).orderBy(desc(t.cases.updatedAt));
  return rows.map(view);
}

/** A case and its events, oldest first. Device ids are left out: they would identify the person. */
export async function caseDetail(ctx: Context, id: string) {
  const row = await findCase(ctx, id);
  if (!row) return undefined;
  const { db, t } = ctx.store;
  const seqs = (await db.select().from(t.caseEvents).where(eq(t.caseEvents.caseId, id))).map((l) => l.seq);
  const events = seqs.length ? await db.select().from(t.events).where(inArray(t.events.seq, seqs)).orderBy(asc(t.events.seq)) : [];
  return {
    ...view(row),
    timeline: events.map((e) => ({ id: e.id, type: e.type, receivedAt: e.receivedAt, data: JSON.parse(e.payload) as unknown })),
  };
}

const NEXT_STATUS: Record<CaseAction, string> = {
  'request-key-rotation': 'watching', nudge: 'watching', 'approve-cleaned': 'watching',
  'open-investigation': 'watching', 'mark-expected': 'closed', close: 'closed', reopen: 'open',
};

/**
 * Record an action. Only open-investigation returns who the person is. Nothing is
 * sent to the device: the actions are a record of what security decided.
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

  const result = { case: view({ ...row, status, expected, updatedAt: audit.receivedAt }), auditId: audit.id };
  if (action !== 'open-investigation') return result;
  const links = await db.select().from(t.identities).where(eq(t.identities.pseudonym, row.pseudonym));
  const devices = links.length
    ? await db.select().from(t.devices).where(inArray(t.devices.id, links.map((l) => l.deviceId)))
    : [];
  return {
    ...result,
    identity: {
      pseudonymousUser: row.pseudonym,
      devices: devices.map((d) => ({ name: d.name, team: d.team, registeredAt: d.createdAt })),
    },
  };
}
