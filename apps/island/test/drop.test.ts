import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detect } from '@hussh/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as demo from '../../../fixtures/make-files.ts';
import { start } from '../../../server/test/helpers.ts';
import { createDropZone, type FileEvent } from '../src/main/logic/files/drop.ts';
import { FILL_BACK } from '../src/main/logic/files/clean.ts';
import { createScanner } from '../src/main/logic/files/scanner.ts';
import { createGuard } from '../src/main/logic/guard/controller.ts';
import type { ForegroundWindow } from '../src/main/logic/guard/destinations.ts';
import { createClipVault, type Clipping } from '../src/main/logic/guard/vault.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import type { DropView } from '../src/shared/drop.ts';
import { aesSealer } from './sealer.ts';

const WORKER = new URL('../src/main/logic/files/worker.ts', import.meta.url);

let dir: string;
let store: LocalStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hussh-drop-'));
  store = openStore(join(dir, 'hussh.db'));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const os = { clip: { text: '' } as Clipping, front: { name: 'notepad', path: 'C:\\x\\notepad.exe', title: 'notes' } as ForegroundWindow };
  const rules = () => ({ bands: { warn: 26, clean: 51, hold: 80 }, holdUnknownTools: false, fingerprintSalt: 'salt', trust: [] });
  const guard = createGuard({
    clipboard: { read: async () => os.clip, write: async (c) => void (os.clip = c) },
    foreground: async () => os.front,
    store,
    vault: createClipVault(store, aesSealer()),
    rules,
    report: () => {},
    detectsPaste: true,
    now: Date.now,
    changed: () => {},
  });
  const events: FileEvent[] = [];
  const views: DropView[] = [];
  const drop = createDropZone({
    scan: createScanner(WORKER),
    placeholders: guard.placeholders,
    reserve: guard.reserve,
    rules,
    report: (event) => void events.push(event),
    cleanedOne: (ts) => store.addFile(ts),
    now: Date.now,
    changed: () => void views.push(drop.view()),
  });
  const file = (name: string, content: string | Uint8Array): string => {
    const path = join(dir, name);
    writeFileSync(path, content);
    return path;
  };
  return { guard, os, drop, events, views, file };
}

const done = (view: DropView) => {
  if (view.phase !== 'done') throw new Error(`expected a cleaned file, got ${JSON.stringify(view)}`);
  return view.file;
};

describe('drop zone', () => {
  it('writes the cleaned copy next to the file and leaves the original alone', async () => {
    const t = setup();
    const path = t.file('customers.csv', demo.csv());
    await t.drop.add([path]);
    const file = done(t.drop.view());
    expect(file).toMatchObject({ name: 'customers.csv', outName: 'customers.hussh.csv', before: 100 });
    expect(file.after).toBeLessThanOrEqual(25);
    expect(file.counts).toContainEqual({ type: 'email', count: 8 });
    expect(t.drop.output(file.id)).toBe(join(dir, 'customers.hussh.csv'));
    expect(readFileSync(path, 'utf8')).toBe(demo.csv());
    expect(readFileSync(join(dir, 'customers.hussh.csv'), 'utf8')).not.toContain('demo.person');
    expect(t.views.some((v) => v.phase === 'scanning')).toBe(true);
  });

  it('never overwrites', async () => {
    const t = setup();
    const path = t.file('notes.txt', demo.notes());
    t.file('notes.hussh.txt', 'mine');
    await t.drop.add([path]);
    await t.drop.add([path]);
    expect(readFileSync(join(dir, 'notes.hussh.txt'), 'utf8')).toBe('mine');
    expect(readdirSync(dir).filter((n) => n.startsWith('notes')).sort())
      .toEqual(['notes.hussh-2.txt', 'notes.hussh-3.txt', 'notes.hussh.txt', 'notes.txt']);
    expect(done(t.drop.view()).outName).toBe('notes.hussh-3.txt');
  });

  it('keeps the last five, and takes several files in turn', async () => {
    const t = setup();
    await t.drop.add([1, 2, 3, 4, 5, 6].map((n) => t.file(`n${n}.txt`, `mail ${demo.email(n)}`)));
    expect(t.drop.view().recent.map((r) => r.name)).toEqual(['n6.txt', 'n5.txt', 'n4.txt', 'n3.txt', 'n2.txt']);
    expect(t.events).toHaveLength(6);
  }, 30_000);

  it('ignores its own cleaned copy dragged back onto it', async () => {
    const t = setup();
    await t.drop.add([t.file('notes.txt', demo.notes())]);
    await t.drop.add([t.drop.output(done(t.drop.view()).id)!]);
    expect(t.events).toHaveLength(1);
    expect(existsSync(join(dir, 'notes.hussh.hussh.txt'))).toBe(false);
  });

  it.each([
    ['photo.png', 'x', /cannot read .png files/i],
    ['bomb.zip', demo.bomb(), /zip bomb/i],
    ['broken.docx', 'not a document', /could not open/i],
  ])('says why it cannot take %s, and writes nothing', async (name, content, reason) => {
    const t = setup();
    await t.drop.add([t.file(name, content)]);
    const view = t.drop.view();
    expect(view).toMatchObject({ phase: 'error', name });
    expect((view as { message: string }).message).toMatch(reason);
    expect(readdirSync(dir).filter((n) => n.includes('.hussh.') && n !== 'hussh.db')).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('refuses a file over 50 MB without reading it', async () => {
    const t = setup();
    const path = t.file('big.log', '');
    truncateSync(path, 50 * 1024 * 1024 + 1);
    await t.drop.add([path]);
    expect(t.drop.view()).toMatchObject({ phase: 'error', message: expect.stringMatching(/larger than 50 MB/) as string });
  });

  it('stops when cancelled, and writes nothing', async () => {
    const t = setup();
    const path = t.file('big.log', `mail ${demo.email(1)} now\n`.repeat(200_000));
    const added = t.drop.add([path, t.file('next.txt', demo.notes())]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    t.drop.cancel();
    await added;
    expect(t.drop.view()).toMatchObject({ phase: 'empty', recent: [] });
    expect(readdirSync(dir).filter((n) => n.includes('.hussh'))).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('sends counts, hashes and scores, and no value', async () => {
    const t = setup();
    await t.drop.add([t.file('customers.csv', demo.csv())]);
    const [event] = t.events;
    expect(event).toMatchObject({
      kind: 'file', action: 'cleaned', destination: { app: 'Drop zone', domain: '', accountType: 'unknown' },
      file: { type: 'csv', size: '<100KB', before: 100, counts: { email: 8, phone: 8, 'secret-assignment': 1 } },
    });
    expect(event!.score).toBeLessThanOrEqual(25);
    const sent = JSON.stringify(event);
    for (const raw of [...demo.RAW, 'customers', 'DEMO Customer', dir]) expect(sent).not.toContain(raw);
    expect(detect(sent).filter((f) => f.severity !== 'low')).toEqual([]);
  });

  it('sends an event the real server accepts', async () => {
    const server = await start();
    try {
      const t = setup();
      await t.drop.add([t.file('bundle.zip', demo.bundle())]);
      expect((await (await server.device()).send(t.events[0]!)).statusCode).toBe(201);
    } finally {
      await server.stop();
    }
  });

  it('fills placeholders from a file back into an AI reply', async () => {
    const t = setup();
    await t.drop.add([t.file('a.txt', `mail ${demo.email(1)}`)]);
    t.os.front = { name: 'chrome', path: 'C:\\x\\chrome.exe', title: 'ChatGPT - Google Chrome' };
    await t.guard.tick();
    t.os.clip = { text: 'Write to [EMAIL_1] today.' };
    await t.guard.tick();
    t.os.front = { name: 'notepad', path: 'C:\\x\\notepad.exe', title: 'notes' };
    await t.guard.tick();
    expect(t.os.clip.text).toBe(`Write to ${demo.email(1)} today.`);
  });

  it('keeps a limited number to fill back, says so, and never reuses a number', async () => {
    const t = setup();
    const many = FILL_BACK + 50;
    await t.drop.add([t.file('many.txt', Array.from({ length: many }, (_, i) => demo.email(i + 1)).join('\n'))]);
    expect(done(t.drop.view()).note ?? '').toContain('only the first 20,000 can be filled back');
    expect(Object.keys(t.guard.placeholders()).length).toBeLessThanOrEqual(FILL_BACK + 1);
    expect(t.guard.placeholders()['[EMAIL_1]']).toBe(demo.email(1));
    await t.drop.add([t.file('one.txt', 'mail other.person@example.test')]);
    expect(readFileSync(join(dir, 'one.hussh.txt'), 'utf8')).toBe(`mail [EMAIL_${many + 1}]`);
    expect(t.events[0]!.findings.length).toBeLessThanOrEqual(500);
  }, 60_000);

  it('numbers placeholders after those already used by a copy', async () => {
    const t = setup();
    t.os.clip = { text: `mail ${demo.email(7)}` };
    await t.guard.tick();
    await t.drop.add([t.file('a.txt', `mail ${demo.email(8)} and ${demo.email(7)}`)]);
    expect(readFileSync(join(dir, 'a.hussh.txt'), 'utf8')).toBe('mail [EMAIL_2] and [EMAIL_1]');
    expect(t.guard.placeholders()).toMatchObject({ '[EMAIL_1]': demo.email(7), '[EMAIL_2]': demo.email(8) });
  });
});

describe('a file with nothing to clean', () => {
  it('gets no copy, and is not counted as cleaned', async () => {
    const t = setup();
    await t.drop.add([t.file('plain.txt', 'an ordinary note about the weather')]);
    const file = done(t.drop.view());
    expect(file.outName).toBeUndefined();
    expect(t.drop.output(file.id)).toBeUndefined();
    expect(readdirSync(dir).filter((n) => n.startsWith('plain'))).toEqual(['plain.txt']);
    expect(t.events[0]).toMatchObject({ action: 'allowed' });
    expect(store.summary(Date.now()).filesCleaned).toBe(0);
  });

  it('counts a cleaned file on this laptop, apart from pastes', async () => {
    const t = setup();
    await t.drop.add([t.file('notes.txt', demo.notes())]);
    expect(store.summary(Date.now())).toMatchObject({ filesCleaned: 1, pastes: 0, exposure: null });
  });
});
