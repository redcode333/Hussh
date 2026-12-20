import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dialect, ENROLMENT, event, print, start, type Server } from './helpers.ts';

let server: Server;
beforeEach(async () => {
  server = await start();
});
afterEach(() => server.stop());

const unknownSite = { app: 'DEMO pdf tool', domain: 'pdf.demo-tool.example.test', accountType: 'unknown' as const };

describe(`what Watchtower reads (${dialect})`, () => {
  it('gives an admin the enrolment code, and nobody else', async () => {
    expect((await server.admin('GET', '/v1/admin/enrolment')).json()).toEqual({ code: ENROLMENT });
    expect((await server.app.inject({ url: '/v1/admin/enrolment' })).statusCode).toBe(401);
  });

  it('counts laptops and names their teams', async () => {
    await server.device('a', 'payments');
    await server.device('b', 'payments');
    await server.device('c', 'support');
    expect((await server.admin('GET', '/v1/org')).json()).toEqual({ devices: 3, teams: ['payments', 'support'] });
  });

  it('says what opened a case, for which team, and what was found', async () => {
    const laptop = await server.device('a', 'payments');
    await laptop.send(event({ action: 'held', band: 'hold', score: 95, findings: [{ type: 'aws-access-key', severity: 'critical' }] }));
    const [found] = (await server.admin('GET', '/v1/cases')).json().cases;
    expect(found).toMatchObject({ team: 'payments', trigger: 'held', eventKind: 'paste', findingTypes: ['aws-access-key'] });
    expect((await server.admin('GET', `/v1/cases/${found.id}`)).json()).toMatchObject({ team: 'payments', trigger: 'held' });
  });

  it('needs a reason to open an investigation, and audits the reason', async () => {
    const laptop = await server.device('DEMO-laptop-7');
    await laptop.send(event({ action: 'held', band: 'hold', score: 95 }));
    const [found] = (await server.admin('GET', '/v1/cases')).json().cases;
    const open = (note?: string) => server.admin('POST', `/v1/cases/${found.id}/actions`, { action: 'open-investigation', ...(note === undefined ? {} : { note }) });
    for (const note of [undefined, '   ', 'x']) {
      const refused = await open(note);
      expect(refused.statusCode).toBe(400);
      expect(JSON.stringify(refused.json())).not.toContain('DEMO-laptop-7');
    }
    expect((await open('DEMO: key must be rotated by its owner')).json().identity.devices[0].name).toBe('DEMO-laptop-7');
    const { events } = (await server.admin('GET', '/v1/audit/events')).json();
    expect(events[0]).toMatchObject({ type: 'action', data: { action: 'open-investigation', note: 'DEMO: key must be rotated by its owner' } });
  });

  it('lists recent audit rows newest first, without device ids or fingerprints', async () => {
    const laptop = await server.device();
    const secret = print(server.ctx.salt, 'internal-host', 'demo-db.int.corp');
    await laptop.send(event({ findings: [{ type: 'internal-host', severity: 'low', fingerprint: secret }] }));
    await server.admin('PUT', '/v1/assets', { name: 'demo-asset', criticality: 1, pieces: [{ name: 'p', kind: 'table', pattern: 'demo_table' }] });
    const { events } = (await server.admin('GET', '/v1/audit/events?limit=2')).json();
    expect(events.map((e: { type: string }) => e.type)).toEqual(['admin', 'event']);
    expect(events[1].data).toMatchObject({ pseudonymousUser: laptop.pseudonym, action: 'allowed', score: 20 });
    expect(JSON.stringify(events)).not.toContain(laptop.deviceId);
    expect(JSON.stringify(events)).not.toContain('fingerprint');
  });

  it('shows how far the furthest person has got with each asset, without naming them', async () => {
    const pieces = ['one', 'two', 'three'].map((n) => ({ name: n, kind: 'table', pattern: `demo_${n}` }));
    await server.admin('PUT', '/v1/assets', { name: 'demo-asset', criticality: 2, pieces });
    const laptop = await server.device();
    await laptop.send(event({ maskedPreview: 'select from demo_one' }));
    await laptop.send(event({ maskedPreview: 'select from demo_two' }));
    const [asset] = (await server.admin('GET', '/v1/assets')).json().assets;
    expect(asset.furthest).toEqual({ shared: 2, destination: 'chatgpt.com' });
    expect(JSON.stringify(asset)).not.toContain(laptop.pseudonym);
  });
});

describe(`new AI tools (${dialect})`, () => {
  const newTools = async () => (await server.admin('GET', '/v1/tools/new')).json().tools;

  it('adds a site it does not know as unknown, and reports who uses it', async () => {
    const [a, b] = [await server.device('a'), await server.device('b')];
    await a.send(event({ destination: unknownSite, score: 41, kind: 'file' }));
    await a.send(event({ destination: unknownSite, score: 10 }));
    await b.send(event({ destination: unknownSite, score: 5 }));
    expect(await newTools()).toEqual([expect.objectContaining({
      match: unknownSite.domain, name: unknownSite.domain, people: 2, pastes: 3, topScore: 41,
      trainsOnInputs: 'unknown', retention: 'unknown', exposure: 1,
    })]);
    const { entries } = (await server.admin('GET', '/v1/trust')).json();
    expect(entries.filter((e: { match: string }) => e.match === unknownSite.domain)).toHaveLength(1);
  });

  it('keeps the first time it was seen, whatever an admin later writes', async () => {
    const laptop = await server.device();
    const earlier = new Date(Date.now() - 20 * 86_400_000).toISOString();
    await laptop.send(event({ ts: earlier }));
    await laptop.send(event());
    expect(await newTools()).toEqual([]);
    await server.admin('PUT', '/v1/trust', { entries: [] });
    await laptop.send(event());
    expect(await newTools()).toEqual([]);
  });

  it('counts a known tool under its registry entry, and adds nothing for a tool without a site', async () => {
    const laptop = await server.device();
    await laptop.send(event({ destination: { app: 'ChatGPT', domain: 'eu.chatgpt.com', accountType: 'personal' } }));
    await laptop.send(event({ destination: { app: 'Unknown AI tool', domain: '', accountType: 'unknown' } }));
    expect((await newTools()).map((t: { match: string }) => t.match)).toEqual(['chatgpt.com']);
    expect((await server.admin('GET', '/v1/trust')).json().entries).toHaveLength(12);
  });
});

describe('the built Watchtower', () => {
  it('is served by the server, with a content policy, next to the API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hussh-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Watchtower test</title>');
    writeFileSync(join(dir, 'assets', 'a.js'), 'export {};');
    const web = await start({ webDir: dir });
    try {
      const page = await web.app.inject({ url: '/' });
      expect(page.body).toContain('Watchtower test');
      expect(page.headers['content-security-policy']).toContain("default-src 'self'");
      expect((await web.app.inject({ url: '/assets/a.js' })).statusCode).toBe(200);
      expect((await web.app.inject({ url: '/healthz' })).json()).toEqual({ ok: true });
      expect((await web.app.inject({ url: '/v1/cases' })).statusCode).toBe(401);
    } finally {
      await web.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
