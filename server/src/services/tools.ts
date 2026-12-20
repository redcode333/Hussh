import { eq } from 'drizzle-orm';
import type { Context } from './context.ts';
import type { StoredEvent, TrustEntry } from './schemas.ts';
import { trustEntries } from './trust-seed.ts';

const LIMIT = 500;
const WEEK_MS = 7 * 86_400_000;

/** The registry entry a destination belongs to: by its site, or by the app's name. */
function matchFor(entries: TrustEntry[], destination: StoredEvent['destination'] | undefined): TrustEntry | undefined {
  const { app, domain } = destination ?? { app: '', domain: '' };
  return (
    (domain ? entries.find((e) => domain === e.match || domain.endsWith(`.${e.match}`)) : undefined) ??
    entries.find((e) => e.match === app)
  );
}

/** Remember when each AI tool was first used. A site nobody listed is added as unknown. */
export async function recordSighting(ctx: Context, event: StoredEvent): Promise<void> {
  const { db, t } = ctx.store;
  const entries = await trustEntries(ctx);
  let match = matchFor(entries, event.destination)?.match;
  if (!match) {
    match = event.destination.domain;
    if (!match || entries.length >= LIMIT) return;
    const entry: TrustEntry = {
      match, name: match, trainsOnInputs: 'unknown', retention: 'unknown', enterpriseTier: 'unknown',
      accountType: 'unknown', exposure: 1, source: 'seen on a laptop', checkedAt: 'unknown',
    };
    await db.insert(t.trust).values({ match, entry: JSON.stringify(entry) }).onConflictDoNothing();
  }
  // A laptop's clock can be ahead; "first seen" is never in the future.
  const firstSeen = new Date(Math.min(Date.parse(event.ts), Date.now())).toISOString();
  await db.insert(t.sightings).values({ match, firstSeen }).onConflictDoNothing();
}

/** Tools first used in the last week, the most used first. */
export async function newTools(ctx: Context, now = Date.now()) {
  const { db, t } = ctx.store;
  const fresh = (await db.select().from(t.sightings)).filter((s) => now - Date.parse(s.firstSeen) <= WEEK_MS);
  if (fresh.length === 0) return [];
  const entries = await trustEntries(ctx);
  const events = (await db.select().from(t.events).where(eq(t.events.type, 'event'))).map((r) => JSON.parse(r.payload) as StoredEvent);

  return fresh
    .flatMap(({ match, firstSeen }) => {
      const entry = entries.find((e) => e.match === match);
      if (!entry) return [];
      const used = events.filter((e) => matchFor(entries, e.destination)?.match === match);
      return [{
        match, name: entry.name, firstSeen, retention: entry.retention, trainsOnInputs: entry.trainsOnInputs,
        exposure: entry.exposure,
        people: new Set(used.map((e) => e.pseudonymousUser)).size,
        pastes: used.length,
        topScore: Math.max(0, ...used.map((e) => e.score)),
      }];
    })
    .sort((a, b) => b.pastes - a.pastes || a.match.localeCompare(b.match));
}
