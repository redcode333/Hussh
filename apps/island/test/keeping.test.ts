import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClipVault, type ClipData } from '../src/main/logic/guard/vault.ts';
import { createOutbox, RETRY_MS } from '../src/main/logic/outbox.ts';
import { ServerError } from '../src/main/logic/server-client.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import { aesSealer } from './sealer.ts';

let dir: string;
let store: LocalStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hussh-keep-'));
  store = openStore(join(dir, 'hussh.db'));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const data: ClipData = { original: { text: 'password=not-a-real-pass' }, map: { '[SECRET_1]': 'not-a-real-pass' } };
const onDisk = () => readFileSync(join(dir, 'hussh.db')).toString('latin1');

describe('vault', () => {
  it('encrypts what it keeps and gives it back', () => {
    const vault = createClipVault(store, aesSealer());
    vault.save('a', data, 1000);
    expect(vault.load('a', 999)).toEqual(data);
    expect(onDisk()).not.toContain('not-a-real-pass');
  });

  it('drops entries when their time is up, also from the file', () => {
    const vault = createClipVault(store, aesSealer());
    vault.save('a', data, 1000);
    vault.save('b', { ...data, map: { '[EMAIL_1]': 'demo.user@example.test' } }, 5000);
    expect(vault.placeholders(1000)).toEqual({ '[EMAIL_1]': 'demo.user@example.test' });
    expect(vault.load('a', 1000)).toBeNull();
    expect(store.clips().map((c) => c.id)).toEqual(['b']);
  });

  it('skips what another key sealed', () => {
    createClipVault(store, aesSealer()).save('a', data, 1000);
    expect(createClipVault(store, aesSealer()).placeholders(0)).toEqual({});
  });

  it('keeps everything in memory when there is no key store', () => {
    const vault = createClipVault(store, { ...aesSealer(), available: () => false });
    vault.save('a', data, 1000);
    expect(vault.load('a', 1)).toEqual(data);
    expect(store.clips()).toEqual([]);
  });
});

describe('offline queue', () => {
  function queue(answers: (number | 'ok' | 'offline')[]) {
    const sent: string[] = [];
    let now = 0;
    const outbox = createOutbox(store, async (body) => {
      const answer = answers.shift() ?? 'ok';
      if (answer === 'offline') throw new TypeError('fetch failed');
      if (answer !== 'ok') throw new ServerError('refused', answer);
      sent.push((body as { n: string }).n);
    }, () => now);
    return { outbox, sent, at: async (t: number) => { now = t; await outbox.flush(); } };
  }

  it('sends in order, and waits longer after each failure', async () => {
    const q = queue(['offline', 'offline', 'ok', 'ok']);
    q.outbox.add({ n: '1' });
    q.outbox.add({ n: '2' });
    await q.at(0);
    await q.at(RETRY_MS - 1);
    expect(q.outbox.size()).toBe(2);
    await q.at(RETRY_MS); // fails again
    await q.at(RETRY_MS * 2);
    expect(q.sent).toEqual([]);
    await q.at(RETRY_MS * 3);
    expect(q.sent).toEqual(['1', '2']);
    expect(q.outbox.size()).toBe(0);
  });

  it('drops what the server will never accept, and keeps what it may', async () => {
    const q = queue([422, 401, 'ok']);
    q.outbox.add({ n: 'bad' });
    q.outbox.add({ n: 'good' });
    await q.at(0);
    expect(q.outbox.size()).toBe(1);
    await q.at(RETRY_MS);
    expect(q.sent).toEqual(['good']);
  });

  it('survives a restart', async () => {
    queue(['offline']).outbox.add({ n: 'kept' });
    store.close();
    store = openStore(join(dir, 'hussh.db'));
    const q = queue([]);
    await q.at(0);
    expect(q.sent).toEqual(['kept']);
  });
});
