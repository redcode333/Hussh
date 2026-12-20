import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENROLMENT, event, start, type Server } from '../../../server/test/helpers.ts';
import { register } from '../src/main/logic/server-client.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import { createSync } from '../src/main/logic/sync.ts';

let server: Server;
let dir: string;
let store: LocalStore;
let base: string;
let token: string;
let up = true;
let now = Date.now();

beforeEach(async () => {
  server = await start();
  base = await server.app.listen({ host: '127.0.0.1', port: 0 });
  ({ token } = await register(base, { enrolmentCode: ENROLMENT, deviceName: 'DEMO-pc', osUserHash: 'cd'.repeat(32) }));
  dir = mkdtempSync(join(tmpdir(), 'hussh-sync-'));
  store = openStore(join(dir, 'hussh.db'));
  up = true;
  now = Date.now();
});
afterEach(async () => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
  await server.stop();
});

// Port 9 is closed: the same as a server that cannot be reached.
const sync = () => createSync({ store, connection: () => ({ base: up ? base : 'http://127.0.0.1:9', token }), now: () => now });

describe('rules', () => {
  it('are cached, asked for again with their etag, and kept when offline', async () => {
    const first = sync();
    expect(first.policy()).toMatchObject({ bands: { warn: 26, clean: 51, hold: 80 }, holdUnknownTools: false, fingerprintSalt: '' });
    expect(first.trust()).toEqual([]);
    await first.refreshRules();
    expect(first.policy().fingerprintSalt).not.toBe('');
    expect(first.trust().map((t) => t.match)).toContain('chatgpt.com');

    const companyTool = { name: 'Company AI', url: 'https://ai.example.test' };
    await server.admin('PUT', '/v1/policy', { bands: { warn: 10, clean: 20, hold: 90 }, whispersThreshold: 0.8, holdUnknownTools: true, companyTool, teams: {} });
    await first.refreshRules();
    expect(first.policy()).toMatchObject({ holdUnknownTools: true, companyTool });
    await first.refreshRules(); // 304: the cache stays as it is
    expect(first.policy()).toMatchObject({ bands: { warn: 10, clean: 20, hold: 90 } });

    up = false;
    const later = sync();
    await expect(later.refreshRules()).rejects.toThrow();
    expect(later.policy()).toMatchObject({ companyTool });
    expect(later.trust().length).toBeGreaterThan(5);
  });
});

describe('own summary', () => {
  it('shows the last answer and when it came, once the server is gone', async () => {
    const client = sync();
    expect(client.summary()).toBeNull();
    await client.send(event({ score: 60 }));
    await client.refreshSummary();
    expect(client.summary()).toEqual({ exposure: 60, pastes: 1, cleaned: 0, filesCleaned: 0, whispers: [], syncedAt: now, offline: false });

    const synced = now;
    up = false;
    now += 60_000;
    await client.refreshSummary();
    expect(client.summary()).toMatchObject({ exposure: 60, syncedAt: synced, offline: true });
  });

  it('is forgotten when the laptop registers somewhere else', async () => {
    const client = sync();
    await client.refreshRules();
    await client.refreshSummary();
    client.reset();
    expect(client.summary()).toBeNull();
    expect(client.trust()).toEqual([]);
  });
});
