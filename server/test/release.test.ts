import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { rotateMasterKey } from '../src/services/rotate.ts';
import { ENROLMENT, PASSWORD, dialect, start } from './helpers.ts';

const servers: Awaited<ReturnType<typeof start>>[] = [];
const running = async (...args: Parameters<typeof start>) => {
  const server = await start(...args);
  servers.push(server);
  return server;
};
afterAll(async () => {
  for (const server of servers) await server.stop().catch(() => {});
});

describe.runIf(dialect === 'sqlite')('rotating SERVER_MASTER_KEY', () => {
  it('seals everything again, so the new key works and the old one does not', async () => {
    const server = await running();
    expect((await server.admin('POST', '/v1/company-words', { terms: [{ term: 'Northwind Labs' }] })).statusCode).toBe(200);
    expect((await server.admin('PUT', '/v1/settings/judge', {
      provider: 'gemini', model: '', baseUrl: '', apiKey: 'not-a-real-model-key-1234', enabled: false,
    })).statusCode).toBe(200);
    const before = (await server.admin('GET', '/v1/policy')).json();
    await server.app.close();

    const next = randomBytes(32).toString('base64url');
    await expect(rotateMasterKey(server.config, 'x'.repeat(8) + randomBytes(32).toString('base64url'), next)).rejects.toThrow(/does not match/);
    await expect(rotateMasterKey(server.config, server.config.SERVER_MASTER_KEY, 'short')).rejects.toThrow(/NEW_SERVER_MASTER_KEY/);
    expect(await rotateMasterKey(server.config, server.config.SERVER_MASTER_KEY, next)).toEqual(['orgKey', 'companyWords', 'judge']);

    await expect(buildApp(server.config)).rejects.toThrow(/does not match/);
    const { app } = await buildApp({ ...server.config, SERVER_MASTER_KEY: next });
    const login = await app.inject({ method: 'POST', url: '/v1/admin/login', payload: { password: PASSWORD } });
    const cookie = String(login.headers['set-cookie']).split(';')[0] ?? '';
    const get = async (url: string) => (await app.inject({ method: 'GET', url, headers: { cookie } })).json();
    expect(JSON.stringify(await get('/v1/company-words'))).toContain('Northwind Labs');
    expect(await get('/v1/settings/judge')).toMatchObject({ apiKey: 'set', apiKeyLast4: '1234' });
    expect(await get('/v1/policy')).toEqual(before);
    await app.close();
  });
});

describe('behind a reverse proxy', () => {
  const register = (server: Awaited<ReturnType<typeof start>>, from: string) =>
    server.app.inject({
      method: 'POST', url: '/v1/devices/register', headers: { 'x-forwarded-for': from },
      payload: { enrolmentCode: ENROLMENT, deviceName: 'DEMO-laptop', osUserHash: 'ab'.repeat(32) },
    });

  it('counts limits per laptop only when told to trust the proxy', async () => {
    for (const [trust, second] of [['false', 429], ['true', 201]] as const) {
      const server = await running({ limits: { register: 1 }, config: { TRUST_PROXY: trust } });
      expect((await register(server, '192.0.2.1')).statusCode).toBe(201);
      expect((await register(server, '192.0.2.2')).statusCode, trust).toBe(second);
    }
  });
});
