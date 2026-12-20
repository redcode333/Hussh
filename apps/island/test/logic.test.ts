import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../server/src/app.ts';
import { pauseFrom, PAUSE_MS } from '../src/main/logic/pause.ts';
import { serverUrl } from '../src/main/logic/server-client.ts';
import { createSession } from '../src/main/logic/session.ts';
import { openStore } from '../src/main/logic/store.ts';
import { createSync } from '../src/main/logic/sync.ts';
import { planResize, topCentre, windowSize, overIsland } from '../src/main/logic/window.ts';

describe('window', () => {
  it('sits at the top centre of the work area, also on a second display', () => {
    expect(topCentre({ x: 0, y: 0, width: 1920, height: 1040 }, { width: 400, height: 140 })).toEqual({ x: 760, y: 0, width: 400, height: 140 });
    expect(topCentre({ x: -1280, y: 40, width: 1280, height: 680 }, { width: 376, height: 142 })).toMatchObject({ x: -828, y: 40 });
  });

  it('holds both sizes during a morph', () => {
    const pill = windowSize({ width: 280, height: 48 });
    const open = windowSize({ width: 780, height: 214 });
    expect(planResize(pill, open)).toEqual({ now: open, later: null });
    expect(planResize(open, pill)).toEqual({ now: open, later: pill });
  });
});

describe('pause', () => {
  it('lasts 15 minutes', () => {
    expect(PAUSE_MS).toBe(15 * 60 * 1000);
    expect(pauseFrom(1000)).toBe(1000 + PAUSE_MS);
  });
});

describe('server address', () => {
  it.each([
    ['https://hussh.example.test/x', 'https://hussh.example.test'],
    ['http://localhost:8080', 'http://localhost:8080'],
    ['http://hussh.example.test', null],
    ['file:///etc/passwd', null],
    ['nonsense', null],
  ])('%s', (input, expected) => {
    expect(serverUrl(input)).toBe(expected);
  });
});

describe('local store', () => {
  it('totals today only, per destination', () => {
    const store = openStore(':memory:');
    const now = new Date('2026-12-20T12:00:00').getTime();
    expect(store.summary(now)).toEqual({ exposure: null, pastes: 0, cleaned: 0, filesCleaned: 0, destinations: [] });
    store.add({ ts: now - 86_400_000, destination: 'Old', action: 'allowed', score: 99 });
    store.add({ ts: now, destination: 'Personal tool', action: 'allowed', score: 40 });
    store.add({ ts: now, destination: 'Personal tool', action: 'cleaned', score: 0 });
    expect(store.summary(now)).toEqual({
      exposure: 20, pastes: 2, cleaned: 1, filesCleaned: 0, destinations: [{ name: 'Personal tool', pastes: 2, risk: 20 }],
    });
    store.close();
  });
});

describe('against a real server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hussh-island-'));
  const password = 'demo-admin-passphrase';
  let server: Awaited<ReturnType<typeof buildApp>>;
  let base = '';
  const store = openStore(':memory:');
  const sync = createSync({ store, connection: () => session.connection(), now: Date.now });
  const session = createSession({
    store,
    sync,
    // Stands in for the OS key store, which only exists inside Electron.
    vault: { available: () => true, seal: (s) => `sealed:${s}`, open: (s) => s.slice(7) },
    host: 'DEMO-laptop.corp.local',
    user: 'demo-user',
    now: Date.now,
  });

  beforeAll(async () => {
    server = await buildApp({
      SERVER_MASTER_KEY: randomBytes(32).toString('base64url'),
      ADMIN_PASSWORD_HASH: bcrypt.hashSync(password, 4),
      ENROLMENT_CODE: 'demo-enrolment-code',
      SQLITE_PATH: join(dir, 's.db'),
      ANCHOR_PATH: join(dir, 'anchors.log'),
      HOST: '127.0.0.1',
      PORT: 0,
      COOKIE_SECURE: 'false', TRUST_PROXY: 'false',
      WATCHTOWER_DIR: join(dir, 'no-web'),
    });
    base = await server.app.listen({ host: '127.0.0.1', port: 0 });
  });
  afterAll(async () => {
    await server.app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers, shows the server’s numbers and receives a nudge until dismissed', async () => {
    expect(session.summary()).toEqual({ exposure: null, pastes: 0, cleaned: 0, filesCleaned: 0, destinations: [], whispers: [], syncedAt: null, offline: false });
    expect(await session.register(base, 'wrong-code')).toMatchObject({ ok: false });
    expect(await session.register(base, 'demo-enrolment-code')).toEqual({ ok: true });
    await sync.send({
      kind: 'paste', destination: { app: 'ChatGPT', domain: 'chatgpt.com', accountType: 'personal' }, findings: [],
      score: 0, band: 'allow', action: 'cleaned', maskedPreview: 'mail [EMAIL_1]', ts: new Date().toISOString(),
    });
    store.add({ ts: Date.now(), destination: 'ChatGPT', action: 'cleaned', score: 0 });
    await sync.refreshSummary();
    expect(session.summary()).toMatchObject({ pastes: 1, cleaned: 1, offline: false, destinations: [{ name: 'ChatGPT' }] });
    expect(await session.nextNotice()).toBeNull();

    const login = await server.app.inject({ method: 'POST', url: '/v1/admin/login', payload: { password } });
    const headers = { cookie: String(login.headers['set-cookie']).split(';')[0] ?? '', 'x-csrf-token': (login.json() as { csrfToken: string }).csrfToken };
    // A held paste opens a case that security can nudge from.
    const token = store.get('token')?.slice(7) ?? '';
    await server.app.inject({
      method: 'POST', url: '/v1/events', headers: { authorization: `Bearer ${token}` },
      payload: {
        kind: 'paste', destination: { app: 'x', domain: 'x.test', accountType: 'personal' }, findings: [],
        score: 95, band: 'hold', action: 'held', ts: new Date().toISOString(),
      },
    });
    const { cases } = (await server.app.inject({ url: '/v1/cases', headers })).json() as { cases: { id: string }[] };
    await server.app.inject({ method: 'POST', url: `/v1/cases/${cases[0]?.id}/actions`, headers, payload: { action: 'nudge', note: 'Use the company tool.' } });

    const notice = await session.nextNotice();
    expect(notice).toMatchObject({ message: 'Use the company tool.' });
    session.dismiss(notice?.id ?? '');
    expect(await session.nextNotice()).toBeNull();
  });
});

describe('where the island is on screen', () => {
  const window = { x: 500, y: 0, width: 376, height: 142 };
  const island = { width: 280, height: 48 };

  it('counts the island, not the room around it', () => {
    expect(overIsland({ x: 600, y: 40 }, window, island)).toBe(true);
    expect(overIsland({ x: 520, y: 40 }, window, island)).toBe(false);
    expect(overIsland({ x: 600, y: 100 }, window, island)).toBe(false);
  });
});
