import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENROLMENT, start, type Server } from '../../../server/test/helpers.ts';
import { createDropZone, type FileEvent } from '../src/main/logic/files/drop.ts';
import { createScanner } from '../src/main/logic/files/scanner.ts';
import { createGuard, type GuardEvent } from '../src/main/logic/guard/controller.ts';
import type { ForegroundWindow } from '../src/main/logic/guard/destinations.ts';
import { createClipVault, type Clipping } from '../src/main/logic/guard/vault.ts';
import { register } from '../src/main/logic/server-client.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import { createSync } from '../src/main/logic/sync.ts';
import { aesSealer } from './sealer.ts';

const window_ = (name: string, title: string): ForegroundWindow => ({ name, path: `C:\\x\\${name}.exe`, title });
const notepad = window_('notepad', 'notes - Notepad');
const chatgpt = window_('chrome', 'ChatGPT - Google Chrome');
const WORDS = /northwind|falcon/i;
// Longer than the 200 characters the judge starts at.
const TEXT = `Please tighten this note about Northwind Labs and Project Falcon. ${'We would like it to sound calm and clear. '.repeat(5)}`;

let server: Server;
let dir: string;
let store: LocalStore;
let base: string;
let token: string;
beforeEach(async () => {
  server = await start();
  base = await server.app.listen({ host: '127.0.0.1', port: 0 });
  ({ token } = await register(base, { enrolmentCode: ENROLMENT, deviceName: 'DEMO-pc', osUserHash: 'cd'.repeat(32) }));
  dir = mkdtempSync(join(tmpdir(), 'hussh-words-'));
  store = openStore(join(dir, 'hussh.db'));
});
afterEach(async () => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
  await server.stop();
});

const addWords = () => server.admin('POST', '/v1/company-words', {
  terms: [{ term: 'Northwind Labs', category: 'customer' }, { term: 'Project Falcon', category: 'project' }],
});

function laptop() {
  const sync = createSync({ store, connection: () => ({ base, token }), now: Date.now });
  const os = { clip: { text: '' } as Clipping, front: notepad as ForegroundWindow | 'self' };
  const events: (GuardEvent | FileEvent)[] = [];
  const asked: string[] = [];
  const guard = createGuard({
    clipboard: { read: async () => os.clip, write: async (c) => void (os.clip = c) },
    foreground: async () => os.front,
    store,
    vault: createClipVault(store, aesSealer()),
    rules: () => ({ ...sync.policy(), trust: sync.trust() }),
    report: (event) => void events.push(event),
    judge: async (text) => {
      asked.push(text);
      return [];
    },
    detectsPaste: true,
    now: Date.now,
    changed: () => {},
  });
  const drop = createDropZone({
    scan: createScanner(new URL('../src/main/logic/files/worker.ts', import.meta.url)),
    placeholders: guard.placeholders,
    reserve: guard.reserve,
    rules: () => sync.policy(),
    report: (event) => void events.push(event),
    cleanedOne: () => {},
    now: Date.now,
    changed: () => {},
  });
  const copy = async (text: string) => {
    os.front = notepad;
    os.clip = { text };
    await guard.tick();
  };
  const toAi = async () => {
    os.front = chatgpt;
    await guard.tick();
  };
  return { sync, guard, drop, os, events, asked, copy, toAi };
}

describe('company words on a laptop', () => {
  it('arrive with the policy, and are kept for when the server is away', async () => {
    const t = laptop();
    await t.sync.refreshRules();
    await t.copy('about Northwind Labs');
    await t.toAi();
    expect(t.os.clip.text).toBe('about Northwind Labs');

    await addWords();
    await t.sync.refreshRules();
    await t.copy('now about northwind-labs and ProjectFalcon');
    await t.toAi();
    expect(t.os.clip.text).toBe('now about [CUSTOMER_1] and [PROJECT_1]');
    expect(JSON.stringify(t.sync.policy())).not.toMatch(WORDS);

    const restarted = createSync({ store, connection: () => null, now: Date.now });
    expect(restarted.policy().companyList?.hashes.length).toBeGreaterThan(0);
  });

  it('is the same object until it changes, so that it is compiled once', async () => {
    const t = laptop();
    await addWords();
    await t.sync.refreshRules();
    expect(t.sync.policy().companyList).toBe(t.sync.policy().companyList);
  });

  it('are masked before anything goes to the judge or to security', async () => {
    const t = laptop();
    await addWords();
    await t.sync.refreshRules();
    await t.copy(TEXT);
    await t.toAi();
    await t.guard.paste();
    expect(t.asked[0]).toContain('[CUSTOMER_1] and [PROJECT_1]');
    expect(JSON.stringify([t.asked, t.events])).not.toMatch(WORDS);
  });

  it('are masked in a file, and in the name of the clean copy', async () => {
    const t = laptop();
    await addWords();
    await t.sync.refreshRules();
    const path = join(dir, 'Northwind Labs - project_falcon.csv');
    writeFileSync(path, 'customer,total\nNorthwind Labs,7\n');
    await t.drop.add([path]);
    const [copy] = readdirSync(dir).filter((n) => n.includes('.hussh.'));
    expect(copy).toBe('[CUSTOMER_1] - [PROJECT_1].hussh.csv');
    expect(readFileSync(join(dir, copy!), 'utf8')).toBe('customer,total\n[CUSTOMER_1],7\n');
    expect(JSON.stringify(t.events)).not.toMatch(WORDS);
  });

  it('make a copy under a masked name even when the content has nothing', async () => {
    const t = laptop();
    await addWords();
    await t.sync.refreshRules();
    const path = join(dir, 'falcon notes for Northwind Labs.txt');
    writeFileSync(path, 'nothing here');
    await t.drop.add([path]);
    expect(readdirSync(dir)).toContain('falcon notes for [CUSTOMER_1].hussh.txt');
  });
});
