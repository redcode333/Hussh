import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dialect, event, print, start, type Server } from './helpers.ts';

let server: Server;
beforeEach(async () => {
  server = await start();
});
afterEach(() => server.stop());

const policy = { bands: { warn: 26, clean: 51, hold: 80 }, whispersThreshold: 0.8, holdUnknownTools: false, teams: {} };

describe(`trust registry for devices (${dialect})`, () => {
  it('serves a device the registry with an etag, and 304 until it changes', async () => {
    const laptop = await server.device();
    const get = (etag?: string) => server.app.inject({ url: '/v1/trust', headers: { ...laptop.headers, ...(etag ? { 'if-none-match': etag } : {}) } });
    const first = await get();
    expect(first.statusCode).toBe(200);
    expect(first.json().entries.length).toBeGreaterThan(5);
    const etag = String(first.headers['etag']);
    expect((await get(etag)).statusCode).toBe(304);
    await server.admin('PUT', '/v1/trust', { entries: [first.json().entries[0]] });
    expect((await get(etag)).json().entries).toHaveLength(1);
  });

  it('still refuses a caller with no token', async () => {
    expect((await server.app.inject({ url: '/v1/trust' })).statusCode).toBe(401);
  });
});

describe(`company tool in the policy (${dialect})`, () => {
  it('is served to devices, and must be https', async () => {
    const laptop = await server.device();
    const companyTool = { name: 'Company AI', url: 'https://ai.example.test/chat' };
    expect((await server.admin('PUT', '/v1/policy', { ...policy, companyTool })).statusCode).toBe(200);
    expect((await server.app.inject({ url: '/v1/policy', headers: laptop.headers })).json().companyTool).toEqual(companyTool);
    for (const url of ['http://ai.example.test', 'file:///etc/passwd', 'javascript:alert(1)']) {
      expect((await server.admin('PUT', '/v1/policy', { ...policy, companyTool: { name: 'x', url } })).statusCode).toBe(400);
    }
  });
});

describe(`own summary (${dialect})`, () => {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const summary = async (headers: Record<string, string>) =>
    (await server.app.inject({ url: `/v1/me/summary?since=${encodeURIComponent(since)}`, headers })).json();

  it('counts only this device, only since the given time', async () => {
    const mine = await server.device('DEMO-mine');
    const other = await server.device('DEMO-other');
    await mine.send(event({ score: 60, action: 'allowed' }));
    await mine.send(event({ score: 40, action: 'cleaned' }));
    await mine.send(event({ score: 90, ts: new Date(Date.now() - 86_400_000).toISOString() }));
    await other.send(event({ score: 100 }));
    expect(await summary(mine.headers)).toEqual({ exposure: 30, pastes: 2, cleaned: 1, filesCleaned: 0, whispers: [] });
    expect(await summary((await server.device('DEMO-new')).headers)).toEqual({ exposure: null, pastes: 0, cleaned: 0, filesCleaned: 0, whispers: [] });
  });

  it('reports Whispers progress and whether there is an open case', async () => {
    const laptop = await server.device();
    const salt = (await server.app.inject({ url: '/v1/policy', headers: laptop.headers })).json().fingerprintSalt as string;
    const pieces = ['demo_accounts', 'demo_ledger'].map((name) => ({ name, kind: 'table', fingerprints: [print(salt, 'table-name', name)] }));
    expect((await server.admin('PUT', '/v1/assets', { name: 'Demo payments', criticality: 3, pieces })).statusCode).toBe(200);
    const send = (name: string) =>
      laptop.send(event({ findings: [{ type: 'table-name', severity: 'low', fingerprint: print(salt, 'table-name', name) }] }));

    await send('demo_accounts');
    expect((await summary(laptop.headers)).whispers).toEqual([{ asset: 'Demo payments', destination: 'chatgpt.com', shared: 1, total: 2, raised: false }]);
    await send('demo_ledger');
    expect((await summary(laptop.headers)).whispers).toEqual([{ asset: 'Demo payments', destination: 'chatgpt.com', shared: 2, total: 2, raised: true }]);

    const [found] = (await server.admin('GET', '/v1/cases')).json().cases as { id: string }[];
    await server.admin('POST', `/v1/cases/${found!.id}/actions`, { action: 'close' });
    expect((await summary(laptop.headers)).whispers[0].raised).toBe(false);
  });

  it('needs a token and a real time', async () => {
    expect((await server.app.inject({ url: '/v1/me/summary?since=2026-12-20T00:00:00.000Z' })).statusCode).toBe(401);
    const laptop = await server.device();
    expect((await server.app.inject({ url: '/v1/me/summary?since=nonsense', headers: laptop.headers })).statusCode).toBe(400);
  });
});
