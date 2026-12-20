import { and, eq } from 'drizzle-orm';
import { hmac } from '../crypto.ts';
import type { Context } from './context.ts';
import type { AssetInput, StoredEvent } from './schemas.ts';
import { openCase } from './cases.ts';

/** M = shared / total × this. The same points the engine gives severities. */
const WEIGHT = { 1: 50, 2: 75, 3: 95 } as const;
// Cleaning masks secrets and hosts, but leaves these readable, so they still arrive.
const LEFT_READABLE = new Set(['table-name', 'api-path', 'graphql-type', 'auth-logic']);

type Piece = AssetInput['pieces'][number];

export async function saveAsset(ctx: Context, asset: AssetInput): Promise<void> {
  const { db, t } = ctx.store;
  const pieces = JSON.stringify(
    asset.pieces.map((p) => ({ ...p, fingerprints: (p.fingerprints ?? []).map((f) => hmac(ctx.orgKey, f)) })),
  );
  const values = { name: asset.name, criticality: asset.criticality, pieces };
  await db.insert(t.assets).values(values).onConflictDoUpdate({ target: t.assets.name, set: values });
}

/** Every asset, and the most pieces of it any one person has shared with one tool. No names. */
export async function listAssets({ store: { db, t } }: Context) {
  const shares = await db.select().from(t.shares);
  return (await db.select().from(t.assets).orderBy(t.assets.name)).map((asset) => {
    const pieces = (JSON.parse(asset.pieces) as Piece[]).map(({ name, kind, pattern }) => ({ name, kind, pattern }));
    const counts = new Map<string, { shared: number; destination: string }>();
    for (const share of shares) {
      if (share.asset !== asset.name || !pieces.some((p) => p.name === share.piece)) continue;
      const key = JSON.stringify([share.pseudonym, share.destination]);
      counts.set(key, { shared: (counts.get(key)?.shared ?? 0) + 1, destination: share.destination });
    }
    const furthest = [...counts.values()].sort((a, b) => b.shared - a.shared)[0] ?? null;
    return { name: asset.name, criticality: asset.criticality, pieces, furthest };
  });
}

/** A whole-name, case-insensitive match. Only * is special, so a pattern cannot hang the server. */
export function matchesPattern(pattern: string, text: string): boolean {
  const body = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\w-]{0,64}');
  return new RegExp(`(?<![\\w])${body}(?![\\w])`, 'i').test(text);
}

/** `event` already holds HMAC fingerprints. Only what reached the AI tool counts. */
export async function recordShares(ctx: Context, event: StoredEvent, seq: number, threshold: number): Promise<void> {
  if (event.action !== 'allowed' && event.action !== 'cleaned') return;
  const { db, t } = ctx.store;
  const arrived = new Set(
    event.findings
      .filter((f) => event.action === 'allowed' || LEFT_READABLE.has(f.type))
      .flatMap((f) => f.fingerprint ?? []),
  );
  const user = event.pseudonymousUser;
  const destination = event.destination.domain || event.destination.app;

  for (const asset of await db.select().from(t.assets)) {
    const pieces = JSON.parse(asset.pieces) as Piece[];
    const hit = pieces.filter(
      (p) => p.fingerprints?.some((f) => arrived.has(f)) || (p.pattern && matchesPattern(p.pattern, event.maskedPreview ?? '')),
    );
    if (hit.length === 0) continue;
    for (const piece of hit) {
      const key = JSON.stringify([user, asset.name, destination, piece.name]);
      await db.insert(t.shares)
        .values({ key, pseudonym: user, asset: asset.name, destination, piece: piece.name, seq })
        .onConflictDoNothing();
    }
    const shares = await db.select().from(t.shares).where(
      and(eq(t.shares.pseudonym, user), eq(t.shares.asset, asset.name), eq(t.shares.destination, destination)),
    );
    const known = shares.filter((s) => pieces.some((p) => p.name === s.piece));
    const ratio = known.length / pieces.length;
    if (ratio < threshold) continue;
    await openCase(ctx, {
      kind: 'whispers', pseudonym: user, destination, asset: asset.name,
      score: Math.round(ratio * WEIGHT[asset.criticality as 1 | 2 | 3]),
      shared: known.length, total: pieces.length, seqs: [...known.map((s) => s.seq), seq],
    });
  }
}

/** How much of each asset one person has shared with each tool, for their own laptop. */
export async function whispersProgress({ store: { db, t } }: Context, pseudonym: string) {
  const shares = await db.select().from(t.shares).where(eq(t.shares.pseudonym, pseudonym));
  const assets = await db.select().from(t.assets).orderBy(t.assets.name);
  const cases = (await db.select().from(t.cases).where(and(eq(t.cases.pseudonym, pseudonym), eq(t.cases.kind, 'whispers'))))
    .filter((c) => c.status !== 'closed');

  return assets.flatMap((asset) => {
    const pieces = (JSON.parse(asset.pieces) as Piece[]).map((p) => p.name);
    const mine = shares.filter((s) => s.asset === asset.name && pieces.includes(s.piece));
    return [...new Set(mine.map((s) => s.destination))].sort().map((destination) => ({
      asset: asset.name,
      destination,
      shared: mine.filter((s) => s.destination === destination).length,
      total: pieces.length,
      raised: cases.some((c) => c.destination === destination && (JSON.parse(c.asset) as string[]).includes(asset.name)),
    }));
  });
}
