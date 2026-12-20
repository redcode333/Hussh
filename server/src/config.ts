import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const weak = (key: string): boolean => new Set(key).size < 12 || /change.?me|example|password|secret/i.test(key);

const schema = z.object({
  SERVER_MASTER_KEY: z.string().min(32).refine((k) => !weak(k), 'is too easy to guess'),
  ADMIN_PASSWORD_HASH: z.string().regex(/^\$2[aby]\$\d\d\$.{53}$/, 'must be a bcrypt hash'),
  ENROLMENT_CODE: z.string().min(12),
  DATABASE_URL: z.string().optional(),
  SQLITE_PATH: z.string().default('./hussh.db'),
  ANCHOR_PATH: z.string().default('./anchors.log'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(8080),
  COOKIE_SECURE: z.enum(['true', 'false']).default('true'),
  /** Behind a reverse proxy: take the caller's address from X-Forwarded-For. */
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  /** The built Watchtower, served if the folder exists. */
  WATCHTOWER_DIR: z.string().default(fileURLToPath(new URL('../../apps/watchtower/dist', import.meta.url))),
});

export type Config = z.infer<typeof schema>;

/** Throws with the names of the bad variables, never their values. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid configuration. ${problems.join('; ')}`);
}
