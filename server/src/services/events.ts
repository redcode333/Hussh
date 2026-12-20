import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { FINGERPRINTABLE, type FindingType } from '@hussh/engine';
import { hmac, randomToken, sha256 } from '../crypto.ts';
import { openCase } from './cases.ts';
import { append } from './chain.ts';
import type { Context } from './context.ts';
import { forTeam, readPolicy } from './policy.ts';
import type { EventInput, StoredEvent } from './schemas.ts';
import { recordSighting } from './tools.ts';
import { recordShares } from './whispers.ts';

export interface Device {
  id: string;
  team: string;
  pseudonym: string;
}

/** The pseudonym is the server's: the same device and OS user always get the same one. */
export async function registerDevice({ store: { db, t }, orgKey }: Context, name: string, osUserHash: string, team = '') {
  const deviceId = randomUUID();
  const token = randomToken();
  const pseudonym = `u-${hmac(orgKey, `${deviceId}|${osUserHash}`).slice(0, 12)}`;
  await db.insert(t.devices).values({ id: deviceId, name, team, tokenHash: sha256(token), pseudonym, createdAt: new Date().toISOString() });
  return { deviceId, token, pseudonym };
}

export async function deviceForToken({ store: { db, t } }: Context, token: string): Promise<Device | undefined> {
  const [row] = await db.select().from(t.devices).where(and(eq(t.devices.tokenHash, sha256(token))));
  return row ? { id: row.id, team: row.team, pseudonym: row.pseudonym } : undefined;
}

/** Types whose fingerprint must never be accepted. */
export const forbiddenFingerprints = (event: EventInput): string[] =>
  event.findings.filter((f) => f.fingerprint && !FINGERPRINTABLE.has(f.type as FindingType)).map((f) => f.type);

/** Store an event that has passed validation and the raw-data check. Call inside ctx.lock. */
export async function ingest(ctx: Context, device: Device, input: EventInput) {
  const event: StoredEvent = {
    ...input,
    pseudonymousUser: device.pseudonym,
    findings: input.findings.map((f) => (f.fingerprint ? { ...f, fingerprint: hmac(ctx.orgKey, f.fingerprint) } : f)),
  };
  const row = await append(ctx.store, 'event', device.id, event);
  const user = event.pseudonymousUser;

  // Neither a file cleaned in the drop zone nor an agent's tool call is a paste into an AI tool.
  if (!event.file && event.kind !== 'agent') {
    await recordSighting(ctx, event);
    const { policy } = await readPolicy(ctx);
    await recordShares(ctx, event, row.seq, forTeam(policy, device.team).whispersThreshold);
  }

  if (event.action === 'held' || event.action === 'blocked' || event.kind === 'exception') {
    await openCase(ctx, {
      kind: 'event', pseudonym: user, destination: event.destination.domain || event.destination.app, asset: '',
      score: event.score, shared: 0, total: 0, seqs: [row.seq],
    });
  }
  return { id: row.id, seq: row.seq };
}
