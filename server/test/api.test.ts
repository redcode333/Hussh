import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dialect, ENROLMENT, event, PASSWORD, start, type Server } from './helpers.ts';

let server: Server;
beforeAll(async () => {
  server = await start();
});
afterAll(async () => server.stop());

describe(`auth (${dialect})`, () => {
  it('answers healthz without signing in', async () => {
    expect((await server.app.inject('/healthz')).json()).toEqual({ ok: true });
  });

  it('sets an httpOnly, SameSite=strict cookie', async () => {
    const reply = await server.app.inject({ method: 'POST', url: '/v1/admin/login', payload: { password: PASSWORD } });
    expect(String(reply.headers['set-cookie'])).toMatch(/HttpOnly.*SameSite=Strict/);
  });

  it('rejects a wrong password, no cookie, and a bad bearer token', async () => {
    const wrong = await server.app.inject({ method: 'POST', url: '/v1/admin/login', payload: { password: 'not-it' } });
    const anonymous = await server.app.inject('/v1/cases');
    const device = await server.app.inject({ method: 'POST', url: '/v1/events', headers: { authorization: 'Bearer nope' }, payload: event() });
    expect([wrong.statusCode, anonymous.statusCode, device.statusCode]).toEqual([401, 401, 401]);
    expect(anonymous.json()).toEqual({ error: 'Sign in first', code: 'unauthorized' });
  });

  it('needs the CSRF token to change anything', async () => {
    const reply = await server.app.inject({ method: 'POST', url: '/v1/admin/logout', headers: { cookie: server.cookie } });
    expect(reply.json()).toMatchObject({ code: 'csrf' });
  });

  it('keeps admin routes closed to devices', async () => {
    const laptop = await server.device();
    for (const url of ['/v1/cases', '/v1/stats', '/v1/audit/verify', '/v1/assets']) {
      expect((await server.app.inject({ url, headers: laptop.headers })).statusCode).toBe(401);
    }
  });

  it('refuses a wrong enrolment code and stores tokens hashed', async () => {
    const reply = await server.app.inject({ method: 'POST', url: '/v1/devices/register', payload: { enrolmentCode: 'wrong', deviceName: 'x', osUserHash: 'ab'.repeat(32) } });
    expect(reply.statusCode).toBe(401);
    const laptop = await server.device();
    const stored = JSON.stringify(await server.ctx.store.raw('SELECT * FROM devices'));
    expect(stored).not.toContain(laptop.headers.authorization.slice(7));
    expect(stored).not.toContain(ENROLMENT);
  });

  it('rate-limits login and register', async () => {
    const limited = await start({ limits: { login: 3, register: 2 } });
    const hit = (url: string, payload: object) => limited.app.inject({ method: 'POST', url, payload });
    const logins = [];
    for (let i = 0; i < 4; i++) logins.push((await hit('/v1/admin/login', { password: 'nope' })).statusCode);
    const registers = [];
    for (let i = 0; i < 3; i++) registers.push((await hit('/v1/devices/register', { enrolmentCode: 'no', deviceName: 'x', osUserHash: 'ab'.repeat(32) })).statusCode);
    // start() itself used one login.
    expect(logins).toEqual([401, 401, 429, 429]);
    expect(registers).toEqual([401, 401, 429]);
    await limited.stop();
  });
});

describe(`policy and trust (${dialect})`, () => {
  it('serves a team its policy with an etag, and 304 until it changes', async () => {
    const laptop = await server.device('DEMO-pay', 'payments');
    const get = (etag?: string) => server.app.inject({ url: '/v1/policy', headers: { ...laptop.headers, ...(etag ? { 'if-none-match': etag } : {}) } });
    const first = await get();
    expect(first.json()).toMatchObject({ version: 1, whispersThreshold: 0.8, fingerprintSalt: server.ctx.salt });
    const etag = String(first.headers['etag']);
    expect((await get(etag)).statusCode).toBe(304);

    const policy = { bands: { warn: 26, clean: 51, hold: 80 }, whispersThreshold: 0.8, holdUnknownTools: false, teams: { payments: { holdUnknownTools: true } } };
    expect((await server.admin('PUT', '/v1/policy', policy)).json()).toMatchObject({ version: 2 });
    const after = await get(etag);
    expect(after.statusCode).toBe(200);
    expect(after.json()).toMatchObject({ version: 2, holdUnknownTools: true });
    expect(after.json()).not.toHaveProperty('teams');
    expect((await server.admin('PUT', '/v1/policy', { ...policy, bands: { warn: 90, clean: 51, hold: 80 } })).statusCode).toBe(400);
  });

  it('seeds tools as unknown, then replaces the list', async () => {
    const seeded = (await server.admin('GET', '/v1/trust')).json().entries as Record<string, unknown>[];
    expect(seeded.length).toBeGreaterThanOrEqual(10);
    expect(seeded.every((e) => e['trainsOnInputs'] === 'unknown' && e['exposure'] === 1)).toBe(true);
    const entry = { ...seeded[0], trainsOnInputs: 'no', accountType: 'company', exposure: 0.4, source: 'contract', checkedAt: '2026-12-20' };
    expect((await server.admin('PUT', '/v1/trust', { entries: [entry] })).json().entries).toEqual([entry]);
    expect((await server.admin('PUT', '/v1/trust', { entries: [{ ...entry, exposure: 0.5 }] })).statusCode).toBe(400);
  });
});

describe(`cases and stats (${dialect})`, () => {
  it('opens a case for a held paste, audits every action and reveals identity only on investigation', async () => {
    const laptop = await server.device('DEMO-asha-laptop');
    await laptop.send(event({ action: 'held', band: 'hold', score: 95 }));
    const [found] = (await server.admin('GET', '/v1/cases?status=open')).json().cases;
    const count = async () => (await server.ctx.store.raw("SELECT * FROM events WHERE type = 'action'")).length;

    let detail = '';
    for (const action of ['request-key-rotation', 'nudge', 'approve-cleaned', 'mark-expected', 'close', 'reopen']) {
      const before = await count();
      const reply = await server.admin('POST', `/v1/cases/${found.id}/actions`, { action, note: 'checked' });
      expect(reply.statusCode).toBe(200);
      expect(await count()).toBe(before + 1);
      detail += reply.body;
    }
    const opened = await server.admin('GET', `/v1/cases/${found.id}`);
    expect(opened.json().timeline).toHaveLength(7);
    expect(detail + opened.body).not.toContain('DEMO-asha-laptop');
    const investigation = await server.admin('POST', `/v1/cases/${found.id}/actions`, { action: 'open-investigation', note: 'DEMO: follow up' });
    expect(investigation.json().identity.devices).toMatchObject([{ name: 'DEMO-asha-laptop' }]);
    expect((await server.admin('GET', '/v1/cases/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });

  it('counts inserted events', async () => {
    const fresh = await start();
    const laptop = await fresh.device();
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const sent = [
      event({ action: 'allowed', score: 40, ts: ago(1) }),
      event({ action: 'cleaned', score: 75, ts: ago(2) }),
      event({ action: 'held', score: 95, ts: ago(3) }),
      event({ action: 'blocked', score: 100, ts: ago(4) }),
      event({ action: 'allowed', score: 30, ts: ago(10) }),
    ];
    for (const e of sent) await laptop.send(e);
    const get = async (range: string) => (await fresh.admin('GET', `/v1/stats?range=${range}`)).json();
    expect(await get('week')).toEqual({ exposure: 10, total: 4, allowed: 1, cleaned: 1, held: 1, blocked: 1, delta: -20, filesCleaned: 0 });
    expect(await get('month')).toMatchObject({ exposure: 14, total: 5, allowed: 2, delta: 14 });
    await fresh.stop();
  });
});
