import { desc } from 'drizzle-orm';
import type { Context } from './context.ts';
import type { StoredEvent } from './schemas.ts';

/** What the audit log page shows of a stored event: no device id and no fingerprint. A row may have been tampered with. */
const summary = ({ kind, action, score, band, pseudonymousUser, destination, findings, reason, maskedPreview, judge, file }: StoredEvent) => ({
  kind, action, score, band, pseudonymousUser, destination: destination?.domain || destination?.app,
  findings: (findings ?? []).map((f) => f.type), reason, maskedPreview,
  judge: judge?.map((l) => l.category),
  file,
});

export async function recentLog({ store: { db, t } }: Context, limit: number) {
  const rows = await db.select().from(t.events).orderBy(desc(t.events.seq)).limit(limit);
  return rows.map((r) => {
    const data = JSON.parse(r.payload) as unknown;
    return {
      seq: r.seq, id: r.id, type: r.type, receivedAt: r.receivedAt,
      data: r.type === 'event' ? summary(data as StoredEvent) : data,
    };
  });
}
