import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { fingerprint, type FindingType } from '@hussh/engine';
import { buildApp, type Limits } from '../src/app.ts';
import type { Config } from '../src/config.ts';
import type { EventInput } from '../src/services/schemas.ts';

const postgresUrl = process.env['TEST_DATABASE_URL'];
export const dialect = postgresUrl ? 'postgres' : 'sqlite';
export const PASSWORD = 'demo-admin-passphrase';
export const ENROLMENT = 'demo-enrolment-code';
const HIGH: Partial<Limits> = { global: 100_000, login: 100_000, register: 100_000, events: 100_000, judge: 100_000 };

/** A running app on an empty real database, plus helpers to call it. */
export async function start(options: { limits?: Partial<Limits>; webDir?: string; judge?: { timeoutMs?: number }; config?: Partial<Config> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hussh-'));
  const schema = `t_${randomBytes(8).toString('hex')}`;
  const config: Config = {
    SERVER_MASTER_KEY: randomBytes(32).toString('base64url'),
    ADMIN_PASSWORD_HASH: bcrypt.hashSync(PASSWORD, 4),
    ENROLMENT_CODE: ENROLMENT,
    DATABASE_URL: postgresUrl,
    SQLITE_PATH: join(dir, 'test.db'),
    ANCHOR_PATH: join(dir, 'anchors.log'),
    HOST: '127.0.0.1',
    PORT: 0,
    COOKIE_SECURE: 'false',
    WATCHTOWER_DIR: options.webDir ?? join(dir, 'no-web'),
    TRUST_PROXY: 'false',
    ...options.config,
  };
  const { app, ctx } = await buildApp(config, { schema, limits: { ...HIGH, ...options.limits }, judge: options.judge });

  const login = await app.inject({ method: 'POST', url: '/v1/admin/login', payload: { password: PASSWORD } });
  const cookie = String(login.headers['set-cookie']).split(';')[0] ?? '';
  const csrf = (login.json() as { csrfToken: string }).csrfToken;

  const admin = (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie, 'x-csrf-token': csrf }, ...(payload ? { payload } : {}) });

  async function device(name = 'DEMO-laptop', team = 'demo-team') {
    const reply = await app.inject({
      method: 'POST', url: '/v1/devices/register', payload: { enrolmentCode: ENROLMENT, deviceName: name, team, osUserHash: 'ab'.repeat(32) },
    });
    const { token, deviceId, pseudonym } = reply.json() as { token: string; deviceId: string; pseudonym: string };
    const headers = { authorization: `Bearer ${token}` };
    return {
      deviceId,
      pseudonym,
      headers,
      send: (event: object) => app.inject({ method: 'POST', url: '/v1/events', headers, payload: event }),
    };
  }

  return {
    app, ctx, config, cookie, csrf, admin, device,
    async stop() {
      if (postgresUrl) await ctx.store.raw(`DROP SCHEMA ${schema} CASCADE`);
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type Server = Awaited<ReturnType<typeof start>>;

/** The salted SHA-256 a laptop would send. */
export function print(salt: string, type: FindingType, canonical: string): string {
  const value = fingerprint({ type, severity: 'low', start: 0, end: 0, value: canonical, canonical, source: 'plain' }, salt);
  if (!value) throw new Error(`${type} cannot be fingerprinted`);
  return value;
}

export const event = (over: Partial<EventInput> = {}): EventInput => ({
  kind: 'paste',
  destination: { app: 'ChatGPT', domain: 'chatgpt.com', accountType: 'personal' },
  findings: [],
  score: 20,
  band: 'allow',
  action: 'allowed',
  ts: new Date().toISOString(),
  ...over,
});
