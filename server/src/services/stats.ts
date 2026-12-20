import { and, eq } from 'drizzle-orm';
import type { Context } from './context.ts';
import type { EventInput } from './schemas.ts';

const DAYS = { week: 7, month: 30 } as const;

/** A file cleaned in the drop zone, or an agent's tool call, is not a paste. */
const sent = (rows: { payload: string }[]): EventInput[] =>
  rows.map((r) => JSON.parse(r.payload) as EventInput).filter((e) => !e.file && e.kind !== 'agent');

const cleanedFiles = (rows: { payload: string }[]): EventInput[] =>
  rows.map((r) => JSON.parse(r.payload) as EventInput).filter((e) => e.file && e.action === 'cleaned');

/**
 * exposure: the average risk that actually reached AI tools, counting an allowed
 * event at its score and a cleaned, held or blocked one as 0. delta compares it
 * with the period before.
 */
/** The average risk that reached AI tools: an allowed event at its score, any other as 0. */
const exposure = (list: EventInput[]) =>
  list.length ? Math.round(list.reduce((sum, e) => sum + (e.action === 'allowed' ? e.score : 0), 0) / list.length) : 0;

/** One device's own events from `since`, for its Home tab. */
export async function deviceSummary({ store: { db, t } }: Context, deviceId: string, since: number) {
  const rows = await db.select().from(t.events).where(and(eq(t.events.type, 'event'), eq(t.events.deviceId, deviceId)));
  const events = sent(rows).filter((e) => Date.parse(e.ts) >= since);
  return {
    exposure: events.length ? exposure(events) : null,
    pastes: events.length,
    cleaned: events.filter((e) => e.action === 'cleaned').length,
    filesCleaned: cleanedFiles(rows).filter((e) => Date.parse(e.ts) >= since).length,
  };
}

export async function stats({ store: { db, t } }: Context, range: keyof typeof DAYS, now = Date.now()) {
  const span = DAYS[range] * 86_400_000;
  const rows = await db.select().from(t.events).where(eq(t.events.type, 'event'));
  const events = sent(rows);
  const between = (from: number, to: number) => events.filter((e) => Date.parse(e.ts) > from && Date.parse(e.ts) <= to);
  const current = between(now - span, now);
  const previous = between(now - 2 * span, now - span);
  const count = (action: EventInput['action']) => current.filter((e) => e.action === action).length;
  return {
    exposure: exposure(current),
    total: current.length,
    allowed: count('allowed'),
    cleaned: count('cleaned'),
    held: count('held'),
    blocked: count('blocked'),
    delta: exposure(current) - exposure(previous),
    filesCleaned: cleanedFiles(rows).filter((e) => Date.parse(e.ts) > now - span && Date.parse(e.ts) <= now).length,
  };
}
