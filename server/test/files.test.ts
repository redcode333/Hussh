import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { event, start, type Server } from './helpers.ts';

let server: Server;
beforeEach(async () => {
  server = await start();
});
afterEach(async () => {
  await server.stop();
});

const file = { type: 'csv', size: '<100KB' as const, before: 100, counts: { email: 8, 'aws-access-key': 1 } };
const cleanedFile = () => event({
  kind: 'file', action: 'cleaned', score: 20, file,
  destination: { app: 'Drop zone', domain: '', accountType: 'unknown' },
  findings: [{ type: 'table-name', severity: 'low' }],
});

describe('a cleaned file', () => {
  it('is recorded and shown in the log', async () => {
    const device = await server.device();
    expect((await device.send(cleanedFile())).statusCode).toBe(201);
    const log = (await server.admin('GET', '/v1/audit/events')).json() as { events: { type: string; data: Record<string, unknown> }[] };
    expect(log.events.find((e) => e.type === 'event')?.data).toMatchObject({ kind: 'file', destination: 'Drop zone', file });
  });

  it('has not reached an AI tool, so it is no paste, no exposure and no Whispers piece', async () => {
    const pieces = [{ name: 'ledger', kind: 'table', pattern: 'demo_ledger' }];
    await server.admin('PUT', '/v1/assets', { name: 'payment-engine', criticality: 3, pieces });
    const device = await server.device();
    await device.send({ ...cleanedFile(), maskedPreview: 'demo_ledger' });
    expect((await server.admin('GET', '/v1/stats')).json()).toMatchObject({ total: 0, cleaned: 0, exposure: 0 });
    expect((await server.admin('GET', '/v1/assets')).json().assets[0].furthest).toBeNull();
    const summary = await server.app.inject({
      url: `/v1/me/summary?since=${new Date(0).toISOString()}`, headers: device.headers,
    });
    expect(summary.json()).toMatchObject({ pastes: 0, cleaned: 0, exposure: null });
  });

  it('takes only counts of known shapes, and nothing by name', async () => {
    const device = await server.device();
    const bad = [
      { ...file, name: 'customers.csv' },
      { ...file, type: 'customers.csv' },
      { ...file, size: '123456' },
      { ...file, counts: { 'Demo Customer': 1 } },
      { ...file, counts: { email: -1 } },
    ];
    for (const next of bad) expect((await device.send({ ...cleanedFile(), file: next })).statusCode).toBe(400);
    // The field belongs to a file the person cleaned, not to anything that was sent.
    expect((await device.send({ ...cleanedFile(), kind: 'paste' })).statusCode).toBe(400);
    expect((await device.send({ ...cleanedFile(), action: 'held' })).statusCode).toBe(400);
  });
});

describe('files cleaned', () => {
  it('are counted on their own, for security and for the laptop', async () => {
    const device = await server.device();
    await device.send(cleanedFile());
    await device.send({ ...cleanedFile(), action: 'allowed' });
    expect((await server.admin('GET', '/v1/stats')).json()).toMatchObject({ filesCleaned: 1, total: 0, cleaned: 0 });
    const summary = await server.app.inject({ url: `/v1/me/summary?since=${new Date(0).toISOString()}`, headers: device.headers });
    expect(summary.json()).toMatchObject({ filesCleaned: 1, pastes: 0 });
  });
});
