import { detect, type CompanyList } from '@hussh/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLlm, GOOD_KEY } from './fake-llm.ts';
import { event, start, type Server } from './helpers.ts';

const TERMS = [
  { term: 'Northwind Labs', category: 'customer' },
  { term: 'Project Falcon', category: 'project' },
  { term: 'Bluebird' },
];
const SECRET_WORDS = /northwind|falcon|bluebird/i;

let server: Server;
beforeEach(async () => {
  server = await start();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.stop();
});

const add = async (terms: object[] = TERMS) => server.admin('POST', '/v1/company-words', { terms });
const list = async () => (await server.admin('GET', '/v1/company-words')).json() as { version: number; updatedAt: string | null; terms: { term: string; category: string | null }[] };
const policy = async (device: Awaited<ReturnType<Server['device']>>, etag?: string) =>
  server.app.inject({ url: '/v1/policy', headers: { ...device.headers, ...(etag ? { 'if-none-match': etag } : {}) } });

describe('company words', () => {
  it('are added, listed, updated and removed by an admin', async () => {
    expect(await list()).toEqual({ version: 0, updatedAt: null, terms: [] });
    expect((await add()).json()).toMatchObject({ added: 3, skipped: [] });
    const first = await list();
    expect(first.version).toBe(1);
    expect(Date.parse(first.updatedAt!)).not.toBeNaN();
    expect(first.terms.map((t) => t.term)).toEqual(['Bluebird', 'Northwind Labs', 'Project Falcon']);

    // The same term written another way is the same term.
    expect((await add([{ term: 'NORTHWIND-LABS', category: 'project' }])).json()).toMatchObject({ added: 0 });
    expect((await list()).terms).toContainEqual({ term: 'NORTHWIND-LABS', category: 'project' });
    await server.admin('POST', '/v1/company-words/remove', { terms: ['northwind labs'] });
    expect((await list()).terms.map((t) => t.term)).toEqual(['Bluebird', 'Project Falcon']);
  });

  it('says which terms it cannot match', async () => {
    const reply = (await add([{ term: 'AI' }, { term: 'one two three four' }, { term: '--' }, { term: 'Nimbus' }])).json() as { skipped: string[] };
    expect(reply).toMatchObject({ added: 1, skipped: ['AI', 'one two three four', '--'] });
  });

  it('are only for admins', async () => {
    const device = await server.device();
    for (const [method, url] of [['GET', '/v1/company-words'], ['POST', '/v1/company-words'], ['POST', '/v1/company-words/remove']] as const) {
      expect((await server.app.inject({ method, url, headers: device.headers, payload: { terms: [] } })).statusCode).toBe(401);
    }
  });

  it('are stored encrypted, and never written to the audit log or the console', async () => {
    const printed: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation((...args) => void printed.push(args));
    await add();
    const { db, t } = server.ctx.store;
    const stored = JSON.stringify([await db.select().from(t.meta), await db.select().from(t.events)]);
    expect(stored).not.toMatch(SECRET_WORDS);
    expect((await server.admin('GET', '/v1/audit/events')).body).not.toMatch(SECRET_WORDS);
    expect(JSON.stringify(printed)).not.toMatch(SECRET_WORDS);
  });

  it('reach a laptop only as a salted-hash list, with the policy, when it changes', async () => {
    const device = await server.device();
    const before = await policy(device);
    expect((before.json() as { companyList: { hashes: string[] } }).companyList.hashes).toEqual([]);
    const etag = String(before.headers['etag']);
    expect((await policy(device, etag)).statusCode).toBe(304);

    await add();
    const after = await policy(device, etag);
    expect(after.statusCode).toBe(200);
    expect(after.body).not.toMatch(SECRET_WORDS);
    const { companyList } = after.json() as { companyList: CompanyList & { version: number } };
    expect(companyList.version).toBe(1);
    expect(detect('the northwind_labs call about ProjectFalcon', { companyList }).map((f) => f.category)).toEqual(['customer', 'project']);
  });

  it('are masked by the server too, in case a laptop has an old list', async () => {
    const llm = await fakeLlm();
    try {
      await add();
      await server.admin('PUT', '/v1/settings/judge', { provider: 'gemini', model: '', baseUrl: llm.url, apiKey: GOOD_KEY, enabled: true });
      const device = await server.device();
      await server.app.inject({ method: 'POST', url: '/v1/judge', headers: device.headers, payload: { maskedText: 'We will buy Northwind Labs for Project Falcon.' } });
      const sent = JSON.stringify(llm.calls.at(-1)?.body);
      expect(sent).toContain('We will buy [CUSTOMER_1] for [PROJECT_1].');
      expect(sent).not.toMatch(SECRET_WORDS);

      await device.send(event({ maskedPreview: 'notes on Bluebird', reason: 'for Northwind Labs' }));
      const log = (await server.admin('GET', '/v1/audit/events')).body;
      expect(log).toContain('notes on [NAME_1]');
      expect(log).not.toMatch(SECRET_WORDS);
    } finally {
      await llm.stop();
    }
  });
});
