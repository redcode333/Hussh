import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { start } from './helpers.ts';

let server: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  server = await start();
});
afterAll(() => server.stop());

const event = (action: 'allowed' | 'held', extra: object = {}) => ({
  kind: 'agent',
  destination: { app: 'Claude Code', domain: '', accountType: 'unknown' },
  findings: action === 'held' ? [{ type: 'secret-assignment', severity: 'critical' }] : [],
  score: action === 'held' ? 95 : 0,
  band: action === 'held' ? 'hold' : 'allow',
  action,
  agent: { tool: 'Read', counts: action === 'held' ? { 'secret-assignment': 3 } : {} },
  ts: new Date().toISOString(),
  ...extra,
});

describe('agent events', () => {
  it('are kept with the tool and counts, and are not pastes', async () => {
    const laptop = await server.device();
    for (const action of ['allowed', 'held'] as const) expect((await laptop.send(event(action))).statusCode).toBe(201);
    const stats = (await server.admin('GET', '/v1/stats?range=week')).json();
    expect(stats).toMatchObject({ total: 0, held: 0, filesCleaned: 0 });
    const me = await server.app.inject({
      method: 'GET', url: `/v1/me/summary?since=${encodeURIComponent(new Date(0).toISOString())}`, headers: laptop.headers,
    });
    expect(me.json()).toMatchObject({ pastes: 0, exposure: null });
    const cases = (await server.admin('GET', '/v1/cases')).json();
    expect(cases.cases).toHaveLength(1);
    expect(cases.cases[0]).toMatchObject({ eventKind: 'agent', destination: 'Claude Code' });
    const tools = (await server.admin('GET', '/v1/tools/new')).json();
    expect(JSON.stringify(tools)).not.toContain('Claude Code');
  });

  it('take allowed calls as one count', async () => {
    const laptop = await server.device();
    const many = { agent: { counts: {}, calls: { Read: 12, Bash: 3 } } };
    expect((await laptop.send(event('allowed', many))).statusCode).toBe(201);
    for (const bad of [
      event('allowed', { agent: { counts: {} } }),
      event('allowed', { agent: { tool: 'Read', counts: {}, calls: { Read: 1 } } }),
      event('allowed', { agent: { counts: {}, calls: { 'cat .env': 1 } } }),
      event('held', many),
    ]) expect((await laptop.send(bad)).statusCode).toBe(400);
  });

  it('carry counts only', async () => {
    const laptop = await server.device();
    for (const bad of [
      { agent: { tool: 'Read', counts: {}, path: '.env' } },
      { agent: { tool: 'cat .env && ls', counts: {} } },
      { kind: 'paste' },
    ]) expect((await laptop.send(event('held', bad))).statusCode).toBe(400);
  });
});

describe('fail closed', () => {
  it('is off until an admin sets it, and reaches laptops with the policy', async () => {
    const laptop = await server.device();
    const read = async () => (await server.app.inject({ method: 'GET', url: '/v1/policy', headers: laptop.headers })).json();
    expect((await read()).failClosed).toBeUndefined();
    const policy = (await server.admin('GET', '/v1/policy')).json() as Record<string, unknown>;
    delete policy['version'];
    expect((await server.admin('PUT', '/v1/policy', { ...policy, failClosed: true })).statusCode).toBe(200);
    expect((await read()).failClosed).toBe(true);
  });
});
