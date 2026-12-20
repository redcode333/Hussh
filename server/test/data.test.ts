import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { open, seal } from '../src/crypto.ts';
import { loadConfig } from '../src/config.ts';
import { createContext } from '../src/services/context.ts';
import { dialect, event, print, start, type Server } from './helpers.ts';

let server: Server;
beforeAll(async () => {
  server = await start();
});
afterAll(async () => server.stop());

const rows = () => server.ctx.store.raw('SELECT * FROM events ORDER BY seq');
const verify = async () => (await server.admin('GET', '/v1/audit/verify')).json() as { ok: boolean; count: number; firstBrokenId: string | null; brokenAnchor: string | null };

describe(`raw data is refused (${dialect})`, () => {
  const fakeKey = ['AK', 'IA', 'FAKEFAKEFAKEFAKE'].join('');

  it.each([
    ['a key in the preview', { maskedPreview: `use ${fakeKey}` }],
    ['an email as the app name', { destination: { app: 'demo.user@example.test', domain: 'x.test', accountType: 'unknown' } }],
    ['a phone in the reason', { reason: 'call 9876500000' }],
    ['a key in an unknown field name', { [fakeKey]: 1 }],
    ['a key where a fingerprint belongs', { findings: [{ type: 'jwt', severity: 'high', fingerprint: fakeKey }] }],
  ])('refuses %s with 422 and audits it without the data', async (_name, over) => {
    const laptop = await server.device();
    const reply = await laptop.send({ ...event(), ...over });
    expect(reply.statusCode).toBe(422);
    expect(reply.json()).toMatchObject({ code: 'raw_data_refused' });
    const last = (await rows()).at(-1) as { type: string; payload: string };
    expect(last.type).toBe('refused');
    expect(last.payload).toContain('raw data refused');
    expect(JSON.stringify(await rows()) + reply.body).not.toMatch(new RegExp(`${fakeKey}|demo\\.user|9876500000`));
  });

  it('accepts a masked preview, an internal AI domain and structure names', async () => {
    const laptop = await server.device();
    const reply = await laptop.send(event({
      maskedPreview: 'SELECT * FROM invoices -- key [KEY_1] for [EMAIL_1] via /api/refunds',
      destination: { app: 'Local model', domain: 'llm.corp', accountType: 'company' },
    }));
    expect(reply.statusCode).toBe(201);
  });

  it('does not accept fingerprints of guessable values', async () => {
    const laptop = await server.device();
    for (const type of ['phone', 'email', 'card', 'codename']) {
      const reply = await laptop.send(event({ findings: [{ type, severity: 'medium', fingerprint: 'a'.repeat(64) }] }));
      expect(reply.json()).toMatchObject({ code: 'fingerprint_not_allowed' });
    }
  });

  it('names bad fields without echoing values', async () => {
    const laptop = await server.device();
    const reply = await laptop.send({ ...event(), band: 'purple-value' });
    expect(reply.statusCode).toBe(400);
    expect(reply.body).toContain('band');
    expect(reply.body).not.toContain('purple-value');
  });
});

describe(`fingerprints at rest (${dialect})`, () => {
  it('a database dump without the master key cannot match a known hostname', async () => {
    const host = 'payments-db-01.int.corp';
    const sent = print(server.ctx.salt, 'internal-host', host);
    const laptop = await server.device();
    expect((await laptop.send(event({ findings: [{ type: 'internal-host', severity: 'medium', fingerprint: sent }] }))).statusCode).toBe(201);
    await server.admin('PUT', '/v1/assets', { name: 'dump-test', criticality: 1, pieces: [{ name: 'db', kind: 'host', fingerprints: [sent] }] });

    const tables = ['meta', 'devices', 'events', 'notices', 'assets', 'shares', 'cases', 'case_events', 'trust', 'sightings'];
    const dump = JSON.stringify(await Promise.all(tables.map((t) => server.ctx.store.raw(`SELECT * FROM ${t}`))));
    // What someone with the dump can compute: the salt is there, the HMAC key is not.
    expect(dump).toContain(server.ctx.salt);
    expect(dump).not.toContain(sent);
    expect(dump).not.toContain(host);
    expect(dump).not.toContain(server.ctx.orgKey.toString('hex'));
    expect(dump).not.toContain(server.ctx.orgKey.toString('base64url'));
    await expect(createContext(server.ctx.store, 'x9-another-master-key-entirely-7Qp2', server.ctx.anchorPath)).rejects.toThrow(/does not match/);
  });

  it('seals with AES-GCM and rejects tampering', () => {
    const sealed = seal('master-one', Buffer.from('k'));
    expect(open('master-one', sealed).toString()).toBe('k');
    expect(() => open('master-two', sealed)).toThrow();
  });
});

describe('configuration', () => {
  const good = {
    SERVER_MASTER_KEY: 'q7Zk2Lm9Xc4Tn8Vb1Rw6Yp3Hd5Ja0Sg2F',
    ADMIN_PASSWORD_HASH: `$2b$04$${'a'.repeat(53)}`,
    ENROLMENT_CODE: 'demo-enrolment-code',
  };

  it('accepts a strong set', () => {
    expect(loadConfig(good).PORT).toBe(8080);
  });

  it.each([undefined, 'short', 'a'.repeat(64), 'change-me-change-me-change-me-12345678'])(
    'refuses the master key %s',
    (key) => {
      expect(() => loadConfig({ ...good, SERVER_MASTER_KEY: key })).toThrow(/SERVER_MASTER_KEY/);
    },
  );
});

describe(`audit chain (${dialect})`, () => {
  const bypass = async (sql: string) => {
    const pg = dialect === 'postgres';
    await server.ctx.store.raw(pg ? 'ALTER TABLE events DISABLE TRIGGER ALL' : 'DROP TRIGGER IF EXISTS events_no_update');
    if (!pg) await server.ctx.store.raw('DROP TRIGGER IF EXISTS events_no_delete');
    await server.ctx.store.raw(sql);
    if (pg) await server.ctx.store.raw('ALTER TABLE events ENABLE TRIGGER ALL');
  };

  it('blocks updates and deletes', async () => {
    await expect(server.ctx.store.raw("UPDATE events SET payload = '{}'")).rejects.toThrow(/append-only/);
    await expect(server.ctx.store.raw('DELETE FROM events')).rejects.toThrow(/append-only/);
  });

  it('stays whole under concurrent writes', async () => {
    const laptop = await server.device();
    const replies = await Promise.all(Array.from({ length: 20 }, () => laptop.send(event())));
    expect(new Set(replies.map((r) => r.statusCode))).toEqual(new Set([201]));
    expect(await verify()).toMatchObject({ ok: true, firstBrokenId: null });
  });

  it('runs writes one at a time, even when one is slow', async () => {
    const order: string[] = [];
    const task = (name: string, ms: number) => () =>
      new Promise<void>((done) => {
        order.push(`start ${name}`);
        setTimeout(() => {
          order.push(`end ${name}`);
          done();
        }, ms);
      });
    await Promise.all([server.ctx.lock(task('slow', 30)), server.ctx.lock(task('fast', 1))]);
    expect(order).toEqual(['start slow', 'end slow', 'start fast', 'end fast']);
  });

  it('reports the first tampered row', async () => {
    const [, second] = (await rows()) as { id: string; payload: string }[];
    await bypass("UPDATE events SET payload = '{\"score\":0}' WHERE seq = 2");
    expect(await verify()).toMatchObject({ ok: false, firstBrokenId: second?.id });
    await bypass(`UPDATE events SET payload = '${second?.payload}' WHERE seq = 2`);
    expect(await verify()).toMatchObject({ ok: true });
  });

  it('notices that the newest rows were removed', async () => {
    const { count } = await verify();
    await bypass(`DELETE FROM events WHERE seq = ${count}`);
    expect(await verify()).toMatchObject({ ok: false, count: count - 1, firstBrokenId: null });
  });
});
