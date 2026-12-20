import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { FINGERPRINTABLE, type FindingType } from '@hussh/engine';
import { hmac, randomToken, sha256 } from '../crypto.ts';
import { openCase } from './cases.ts';
import { append } from './chain.ts';
import type { Context } from './context.ts';
import { forTeam, readPolicy } from './policy.ts';
import type { EventInput } from './schemas.ts';
import { recordShares } from './whispers.ts';

export interface Device {
  id: string;
  team: string;
}

export async function registerDevice({ store: { db, t } }: Context, name: string, team = '') {
  const deviceId = randomUUID();
  const token = randomToken();
  await db.insert(t.devices).values({ id: deviceId, name, team, tokenHash: sha256(token), createdAt: new Date().toISOString() });
  return { deviceId, token };
}

export async function deviceForToken({ store: { db, t } }: Context, token: string): Promise<Device | undefined> {
  const [row] = await db.select().from(t.devices).where(and(eq(t.devices.tokenHash, sha256(token))));
  return row ? { id: row.id, team: row.team } : undefined;
}

/** Types whose fingerprint must never be accepted. */
export const forbiddenFingerprints = (event: EventInput): string[] =>
  event.findings.filter((f) => f.fingerprint && !FINGERPRINTABLE.has(f.type as FindingType)).map((f) => f.type);

/** Store an event that has passed validation and the raw-data check. Call inside ctx.lock. */
export async function ingest(ctx: Context, device: Device, input: EventInput) {
  const event: EventInput = {
    ...input,
    findings: input.findings.map((f) => (f.fingerprint ? { ...f, fingerprint: hmac(ctx.orgKey, f.fingerprint) } : f)),
  };
  const row = await append(ctx.store, 'event', device.id, event);
  const { db, t } = ctx.store;
  const user = event.pseudonymousUser;
  await db.insert(t.identities)
    .values({ key: JSON.stringify([user, device.id]), pseudonym: user, deviceId: device.id })
    .onConflictDoNothing();

  const { policy } = await readPolicy(ctx);
  await recordShares(ctx, event, row.seq, forTeam(policy, device.team).whispersThreshold);

  if (event.action === 'held' || event.action === 'blocked' || event.kind === 'exception') {
    await openCase(ctx, {
      kind: 'event', pseudonym: user, destination: event.destination.domain || event.destination.app, asset: '',
      score: event.score, shared: 0, total: 0, seqs: [row.seq], isNews: true,
    });
  }
  return { id: row.id, seq: row.seq };
}
