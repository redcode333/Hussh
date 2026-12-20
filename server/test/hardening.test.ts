import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/crypto.ts';
import { dialect, ENROLMENT, event, print, start, type Server } from './helpers.ts';

let server: Server;
beforeAll(async () => {
  server = await start();
});
afterAll(async () => server.stop());

interface CaseView { id: string; pseudonymousUser: string; destination: string; kind: string; assets: string[] }
const cases = async (user: string) =>
  ((await server.admin('GET', '/v1/cases')).json().cases as CaseView[]).filter((c) => c.pseudonymousUser === user);
const held = (domain = 'chatgpt.com') =>
  event({ action: 'held', band: 'hold', score: 95, destination: { app: 'x', domain, accountType: 'personal' } });

describe(`pseudonyms (${dialect})`, () => {
  it('are assigned by the server, per device and OS user', async () => {
    const [a, b] = [await server.device('DEMO-a'), await server.device('DEMO-b')];
    expect(a.pseudonym).toMatch(/^u-[0-9a-f]{12}$/);
    expect(a.pseudonym).not.toBe(b.pseudonym);
    await a.send(held());
    expect(await cases(a.pseudonym)).toHaveLength(1);
    expect(await cases(b.pseudonym)).toHaveLength(0);
  });

  it('cannot be chosen by the client', async () => {
    const laptop = await server.device();
    const reply = await laptop.send({ ...event(), pseudonymousUser: 'u-someone-else' });
    expect(reply.statusCode).toBe(400);
    expect(await cases('u-someone-else')).toHaveLength(0);
  });

  it('needs the hashed OS user name, not the name itself', async () => {
    const reply = await server.app.inject({
      method: 'POST', url: '/v1/devices/register',
      payload: { enrolmentCode: ENROLMENT, deviceName: 'x', osUserHash: 'asha' },
    });
    expect(reply.statusCode).toBe(400);
  });
});

describe(`case grouping (${dialect})`, () => {
  it('joins later events of the day to one case per destination and kind', async () => {
    const laptop = await server.device();
    for (const domain of ['chatgpt.com', 'chatgpt.com', 'chatgpt.com', 'claude.ai']) await laptop.send(held(domain));
    const found = await cases(laptop.pseudonym);
    expect(found.map((c) => c.destination).sort()).toEqual(['chatgpt.com', 'claude.ai']);
    const big = found.find((c) => c.destination === 'chatgpt.com');
    expect((await server.admin('GET', `/v1/cases/${big?.id}`)).json().timeline).toHaveLength(3);
  });

  it('puts two assets reaching one tool on one Whispers case', async () => {
    for (const name of ['one', 'two']) {
      await server.admin('PUT', '/v1/assets', { name, criticality: 2, pieces: [{ name: 't', kind: 'table', pattern: `demo_${name}` }] });
    }
    const laptop = await server.device();
    await laptop.send(event({ maskedPreview: 'from demo_one' }));
    await laptop.send(event({ maskedPreview: 'from demo_two' }));
    expect((await cases(laptop.pseudonym)).map((c) => [c.kind, c.assets])).toEqual([['whispers', ['one', 'two']]]);
  });
});

describe(`notices (${dialect})`, () => {
  it('delivers a nudge to that laptop only, and other actions deliver nothing', async () => {
    const [a, b] = [await server.device(), await server.device()];
    const notices = async (laptop: typeof a) =>
      (await server.app.inject({ url: '/v1/notices', headers: laptop.headers })).json().notices as { message: string }[];
    await a.send(held());
    const [found] = await cases(a.pseudonym);
    await server.admin('POST', `/v1/cases/${found?.id}/actions`, { action: 'request-key-rotation' });
    expect(await notices(a)).toEqual([]);
    await server.admin('POST', `/v1/cases/${found?.id}/actions`, { action: 'nudge', note: 'Please use the company tool.' });
    expect(await notices(a)).toMatchObject([{ message: 'Please use the company tool.' }]);
    expect(await notices(b)).toEqual([]);
    expect((await server.app.inject('/v1/notices')).statusCode).toBe(401);
  });
});

describe(`anchors (${dialect})`, () => {
  const verify = async () => (await server.admin('GET', '/v1/audit/verify')).json() as { ok: boolean; brokenAnchor: string | null };

  it('writes one anchor a day outside the database', async () => {
    const laptop = await server.device();
    await laptop.send(event());
    await laptop.send(event());
    const { anchors } = (await server.admin('GET', '/v1/audit/anchors')).json() as { anchors: { date: string; hash: string }[] };
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.date).toBe(new Date().toISOString().slice(0, 10));
    expect(await verify()).toMatchObject({ ok: true, brokenAnchor: null });
  });

  it('catches a chain rebuilt from scratch, which the database alone cannot', async () => {
    const store = server.ctx.store;
    const pg = dialect === 'postgres';
    await store.raw(pg ? 'ALTER TABLE events DISABLE TRIGGER ALL' : 'DROP TRIGGER IF EXISTS events_no_update');
    const rows = await store.raw('SELECT * FROM events ORDER BY seq');
    let prevHash = '0'.repeat(64);
    for (const row of rows as Record<string, string | number>[]) {
      const payload = row['seq'] === 1 ? '{}' : String(row['payload']);
      const hash = createHash('sha256')
        .update(prevHash + canonicalJson({ seq: row['seq'], id: row['id'], type: row['type'], deviceId: row['device_id'], receivedAt: row['received_at'], payload }))
        .digest('hex');
      await store.raw(`UPDATE events SET payload = '${payload}', prev_hash = '${prevHash}', hash = '${hash}' WHERE seq = ${row['seq']}`);
      prevHash = hash;
    }
    await store.raw(`UPDATE meta SET value = '${JSON.stringify({ count: rows.length, hash: prevHash })}' WHERE key = 'head'`);
    expect(await verify()).toMatchObject({ ok: false, brokenAnchor: new Date().toISOString().slice(0, 10) });
  });

  it('fails on an unreadable anchor file', async () => {
    const saved = readFileSync(server.config.ANCHOR_PATH, 'utf8');
    writeFileSync(server.config.ANCHOR_PATH, '');
    appendFileSync(server.config.ANCHOR_PATH, 'not json\n');
    expect(await verify()).toMatchObject({ ok: false, brokenAnchor: 'unreadable' });
    writeFileSync(server.config.ANCHOR_PATH, saved);
  });

  it('keeps device and user names out of everything but the investigation', async () => {
    const laptop = await server.device('DEMO-ravi-thinkpad');
    await laptop.send(held());
    const [found] = await cases(laptop.pseudonym);
    const seen = (await server.admin('GET', '/v1/cases')).body + (await server.admin('GET', `/v1/cases/${found?.id}`)).body;
    expect(seen).not.toContain('DEMO-ravi-thinkpad');
    const opened = await server.admin('POST', `/v1/cases/${found?.id}/actions`, { action: 'open-investigation', note: 'DEMO: follow up' });
    expect(opened.json().identity.devices).toMatchObject([{ name: 'DEMO-ravi-thinkpad' }]);
  });
});

describe('print helper', () => {
  it('fingerprints hosts for the other suites', () => {
    expect(print('salt', 'internal-host', 'a.int')).toMatch(/^[0-9a-f]{64}$/);
  });
});
