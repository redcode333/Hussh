import { and, eq } from 'drizzle-orm';
import { hmac } from '../crypto.ts';
import type { Context } from './context.ts';
import type { AssetInput, EventInput } from './schemas.ts';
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

/** A whole-name, case-insensitive match. Only * is special, so a pattern cannot hang the server. */
export function matchesPattern(pattern: string, text: string): boolean {
  const body = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\w-]{0,64}');
  return new RegExp(`(?<![\\w])${body}(?![\\w])`, 'i').test(text);
}

/** `event` already holds HMAC fingerprints. Only what reached the AI tool counts. */
export async function recordShares(ctx: Context, event: EventInput, seq: number, threshold: number): Promise<void> {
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
      // Only something new reopens a case that was closed.
      isNews: known.some((s) => s.seq === seq),
    });
  }
}
