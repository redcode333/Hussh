import { getMeta, setMeta, type Context } from './context.ts';
import { policySchema, type Policy } from './schemas.ts';

export const DEFAULT_POLICY: Policy = {
  bands: { warn: 26, clean: 51, hold: 80 },
  whispersThreshold: 0.8,
  holdUnknownTools: false,
  teams: {},
};

export async function readPolicy({ store }: Context): Promise<{ version: number; policy: Policy }> {
  const stored = await getMeta(store, 'policy');
  if (!stored) return { version: 1, policy: DEFAULT_POLICY };
  const { version, policy } = JSON.parse(stored) as { version: number; policy: unknown };
  return { version, policy: policySchema.parse(policy) };
}

export async function writePolicy(ctx: Context, policy: Policy): Promise<number> {
  const version = (await readPolicy(ctx)).version + 1;
  await setMeta(ctx.store, 'policy', JSON.stringify({ version, policy }));
  return version;
}

/** The policy one team's devices follow. */
export const forTeam = ({ teams, ...base }: Policy, team: string): Omit<Policy, 'teams'> => ({
  ...base,
  ...(Object.hasOwn(teams, team) ? teams[team] : {}),
} as Omit<Policy, 'teams'>);
