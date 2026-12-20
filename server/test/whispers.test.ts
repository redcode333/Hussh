import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchesPattern } from '../src/services/whispers.ts';
import { dialect, event, print, start, type Server } from './helpers.ts';

let server: Server;
const host = 'payments-db-01.int.corp';

beforeAll(async () => {
  server = await start();
  await server.admin('PUT', '/v1/assets', {
    name: 'payment-engine',
    criticality: 3,
    pieces: [
      { name: 'db host', kind: 'host', fingerprints: [print(server.ctx.salt, 'internal-host', host)] },
      { name: 'ledger table', kind: 'table', fingerprints: [print(server.ctx.salt, 'table-name', 'ledger_entries')] },
      { name: 'refund endpoint', kind: 'endpoint', pattern: '/api/refunds' },
      { name: 'settlement tables', kind: 'table', pattern: 'settlement_*' },
      { name: 'auth', kind: 'auth', pattern: 'payments-auth.ts' },
    ],
  });
});
afterAll(async () => server.stop());

const cases = async () => (await server.admin('GET', '/v1/cases')).json().cases as { pseudonymousUser: string; destination: string; shared: number; total: number; score: number; kind: string; status: string; id: string }[];
const table = () => event({ findings: [{ type: 'table-name', severity: 'low', fingerprint: print(server.ctx.salt, 'table-name', 'ledger_entries') }] });
const preview = (maskedPreview: string) => event({ maskedPreview });
const four = () => [
  table(),
  preview('POST /api/refunds'),
  preview('select 1 from settlement_batches'),
  preview('see payments-auth.ts'),
];

describe(`Whispers (${dialect})`, () => {
  it('opens a case when 4 of 5 pieces reach one tool, not before', async () => {
    const laptop = await server.device();
    const [first, second, third, fourth] = four().map((e) => ({ ...e, pseudonymousUser: 'u-four' }));
    for (const e of [first, second, third]) await laptop.send(e ?? {});
    expect(await cases()).toEqual([]);
    await laptop.send(fourth ?? {});
    expect(await cases()).toMatchObject([
      { kind: 'whispers', pseudonymousUser: 'u-four', destination: 'chatgpt.com', shared: 4, total: 5, score: 76, status: 'open' },
    ]);
  });

  it('counts each destination separately', async () => {
    const laptop = await server.device();
    const events = four().map((e, i) => ({
      ...e,
      pseudonymousUser: 'u-split',
      destination: { app: 'x', domain: i < 2 ? 'claude.ai' : 'poe.com', accountType: 'personal' as const },
    }));
    for (const e of events) await laptop.send(e);
    expect((await cases()).filter((c) => c.pseudonymousUser === 'u-split')).toEqual([]);
  });

  it('counts a masked host only when it was allowed through', async () => {
    const laptop = await server.device();
    const hostFinding = { type: 'internal-host', severity: 'medium' as const, fingerprint: print(server.ctx.salt, 'internal-host', host) };
    const send = async (user: string, action: 'cleaned' | 'allowed') => {
      for (const e of four().slice(0, 3)) await laptop.send({ ...e, pseudonymousUser: user });
      await laptop.send(event({ pseudonymousUser: user, action, findings: [hostFinding] }));
      return (await cases()).filter((c) => c.pseudonymousUser === user);
    };
    expect(await send('u-cleaned', 'cleaned')).toEqual([]);
    expect(await send('u-allowed', 'allowed')).toMatchObject([{ shared: 4 }]);
  });

  it('does not reopen a case marked expected, and reopens a closed one on news', async () => {
    const laptop = await server.device();
    const run = async (user: string, action: string) => {
      for (const e of four()) await laptop.send({ ...e, pseudonymousUser: user });
      const found = (await cases()).find((c) => c.pseudonymousUser === user);
      await server.admin('POST', `/v1/cases/${found?.id}/actions`, { action });
      await laptop.send(event({ pseudonymousUser: user, findings: [{ type: 'internal-host', severity: 'medium', fingerprint: print(server.ctx.salt, 'internal-host', host) }] }));
      return (await cases()).find((c) => c.pseudonymousUser === user)?.status;
    };
    expect(await run('u-expected', 'mark-expected')).toBe('closed');
    expect(await run('u-closed', 'close')).toBe('open');
  });

  it.each([
    ['settlement_*', 'from settlement_runs', true],
    ['/api/refunds', 'GET /api/refunds/1', true],
    ['ledger', 'ledgers', false],
    ['a.b', 'axb', false],
  ])('pattern %s against %s', (pattern, text, expected) => {
    expect(matchesPattern(pattern, text)).toBe(expected);
  });
});
