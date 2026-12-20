import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { detect } from '@hussh/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../server/src/app.ts';
import { buildCommit, buildEvent } from '../src/main/logic/commit.ts';
import { isPaused, pauseFrom, PAUSE_MS } from '../src/main/logic/pause.ts';
import { serverUrl } from '../src/main/logic/server-client.ts';
import { createSession } from '../src/main/logic/session.ts';
import { openStore } from '../src/main/logic/store.ts';
import { planResize, topCentre, windowSize } from '../src/main/logic/window.ts';

const text = 'mail demo.user@example.test password=not-a-real-pass from demo_table';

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
    const until = pauseFrom(1000);
    expect(isPaused(until, 1000 + PAUSE_MS - 1)).toBe(true);
    expect(isPaused(until, 1000 + PAUSE_MS)).toBe(false);
    expect(isPaused(null, 0)).toBe(false);
  });
});

describe('commit', () => {
  const findings = detect(text);

  it('hides only the chosen items in the clipboard text, but all of them in the preview', () => {
    const commit = buildCommit(text, findings, new Set([0]), 'personal');
    expect(commit.text).toBe('mail [EMAIL_1] password=not-a-real-pass from demo_table');
    expect(commit.preview).toBe('mail [EMAIL_1] password=[SECRET_1] from demo_table');
    expect(commit).toMatchObject({ action: 'cleaned', hidden: 1, score: 95, band: 'hold' });
  });

  it('builds an event with no raw value and no fingerprint for guessable ones', () => {
    const commit = buildCommit(text, findings, new Set(), 'company');
    const event = buildEvent(commit, findings, 'company', 'salt', '2026-12-20T00:00:00.000Z');
    expect(event.action).toBe('allowed');
    expect(JSON.stringify(event)).not.toMatch(/demo\.user|not-a-real-pass/);
    expect(event.findings.find((f) => f.type === 'email')).not.toHaveProperty('fingerprint');
    expect(event.findings.find((f) => f.type === 'secret-assignment')?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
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
    expect(store.summary(now)).toEqual({ exposure: null, pastes: 0, cleaned: 0, destinations: [] });
    store.add({ ts: now - 86_400_000, destination: 'Old', action: 'allowed', score: 99 });
    store.add({ ts: now, destination: 'Personal tool', action: 'allowed', score: 40 });
    store.add({ ts: now, destination: 'Personal tool', action: 'cleaned', score: 0 });
    expect(store.summary(now)).toEqual({
      exposure: 20, pastes: 2, cleaned: 1, destinations: [{ name: 'Personal tool', pastes: 2, risk: 20 }],
    });
    store.close();
  });
});

describe('a server that does not answer', () => {
  it('does not delay the copy', async () => {
    const silent = createServer(() => {});
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    const store = openStore(':memory:');
    store.set('serverUrl', `http://127.0.0.1:${(silent.address() as AddressInfo).port}`);
    store.set('token', 'token');
    let clipboard = '';
    const session = createSession({
      store,
      vault: { available: () => true, seal: (s) => s, open: (s) => s },
      writeClipboard: (t) => {
        clipboard = t;
      },
      host: 'demo',
      user: 'demo-user',
      now: Date.now,
    });
    const started = Date.now();
    const result = await session.commit({ text, hidden: [0], destination: 'personal' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(clipboard).toContain('[EMAIL_1]');
    silent.closeAllConnections();
    silent.close();
    expect(await result.reported).toBe(false);
    store.close();
  });
});

describe('against a real server', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hussh-island-'));
  const password = 'demo-admin-passphrase';
  let server: Awaited<ReturnType<typeof buildApp>>;
  let base = '';
  let clipboard = '';
  const store = openStore(':memory:');
  const session = createSession({
    store,
    // Stands in for the OS key store, which only exists inside Electron.
    vault: { available: () => true, seal: (s) => `sealed:${s}`, open: (s) => s.slice(7) },
    writeClipboard: (t) => {
      clipboard = t;
    },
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
      COOKIE_SECURE: 'false',
    });
    base = await server.app.listen({ host: '127.0.0.1', port: 0 });
  });
  afterAll(async () => {
    await server.app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers, reports a cleaned paste and receives a nudge until dismissed', async () => {
    expect(await session.register(base, 'wrong-code')).toMatchObject({ ok: false });
    expect(await session.register(base, 'demo-enrolment-code')).toEqual({ ok: true });
    const result = await session.commit({ text, hidden: [0, 1], destination: 'personal' });
    expect(result.hidden).toBe(2);
    expect(await result.reported).toBe(true);
    expect(clipboard).toBe('mail [EMAIL_1] password=[SECRET_1] from demo_table');
    expect(session.summary()).toMatchObject({ pastes: 1, cleaned: 1 });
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
