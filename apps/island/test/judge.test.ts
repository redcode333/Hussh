import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGuard, type GuardEvent, type JudgeLabel } from '../src/main/logic/guard/controller.ts';
import type { ForegroundWindow } from '../src/main/logic/guard/destinations.ts';
import { createClipVault, type Clipping } from '../src/main/logic/guard/vault.ts';
import { register } from '../src/main/logic/server-client.ts';
import { createSync } from '../src/main/logic/sync.ts';
import { fakeLlm, GOOD_KEY } from '../../../server/test/fake-llm.ts';
import { ENROLMENT, start } from '../../../server/test/helpers.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import { aesSealer } from './sealer.ts';

const window_ = (processName: string, title: string): ForegroundWindow => ({ name: processName, path: `C:\\x\\${processName}.exe`, title });
const notepad = window_('notepad', 'notes - Notepad');
const chatgpt = window_('chrome', 'ChatGPT - Google Chrome');
// Invented, and longer than the 200 characters the judge starts at.
const DEAL = 'Please tighten this note. We intend to buy the DEMO logistics company early next spring, the board has '
  + 'agreed the offer in principle, and nobody outside the deal team may hear of it before the announcement. Make it sound calm.';
const LABEL: JudgeLabel = { category: 'acquisition', confidence: 0.92 };

let dir: string;
let store: LocalStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hussh-judge-'));
  store = openStore(join(dir, 'hussh.db'));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A judge whose answer the test gives when it wants to. */
function setup(detectsPaste = true) {
  const os = { clip: { text: '' } as Clipping, front: notepad as ForegroundWindow | 'self', now: 1_000 };
  const events: GuardEvent[] = [];
  const asked: string[] = [];
  let answer: (labels: JudgeLabel[]) => void = () => {};
  let fail: () => void = () => {};
  const guard = createGuard({
    clipboard: { read: async () => os.clip, write: async (c) => void (os.clip = c) },
    foreground: async () => os.front,
    store,
    vault: createClipVault(store, aesSealer()),
    rules: () => ({ bands: { warn: 26, clean: 51, hold: 80 }, holdUnknownTools: false, fingerprintSalt: 'salt', trust: [] }),
    report: (event) => void events.push(event),
    judge: (text) => {
      asked.push(text);
      return new Promise((resolve, reject) => {
        answer = resolve;
        fail = () => reject(new Error('unreachable'));
      });
    },
    detectsPaste,
    now: () => os.now,
    changed: () => {},
  });
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return {
    guard, os, events, asked,
    async answer(labels: JudgeLabel[]) {
      answer(labels);
      await settle();
    },
    async fail() {
      fail();
      await settle();
    },
    async copy(text: string) {
      os.clip = { text };
      await guard.tick();
    },
    async focus(front: ForegroundWindow) {
      os.front = front;
      await guard.tick();
    },
  };
}

describe('context judge', () => {
  it('asks only after a paste, never holds it, and records what it heard', async () => {
    const t = setup();
    await t.copy(DEAL);
    expect(t.guard.watchingPaste()).toBe(true);
    await t.focus(chatgpt);
    expect(t.asked).toEqual([]);
    await t.guard.paste(); // returns although the judge has not answered
    expect(t.os.clip.text).toBe(DEAL);
    expect(t.asked).toEqual([DEAL]);
    expect(t.events).toEqual([]);

    await t.answer([LABEL]);
    expect(t.events).toMatchObject([{ kind: 'paste', action: 'allowed', score: 60, band: 'clean', findings: [], judge: [LABEL] }]);
    expect(t.guard.view().judged).toEqual({ title: 'Looks like an acquisition', score: 60, tool: 'ChatGPT' });
    expect(t.guard.view().surface).toMatchObject({ kind: 'caught' });
    expect(store.summary(t.os.now)).toMatchObject({ pastes: 1, exposure: 60 });
  });

  it('asks once per copy, and records once per tool', async () => {
    const t = setup();
    await t.copy(DEAL);
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.guard.paste();
    await t.answer([LABEL]);
    await t.guard.paste();
    expect(t.asked).toHaveLength(1);
    expect(t.events).toHaveLength(1);
  });

  it('adds nothing for a weak label, or when the judge cannot be reached', async () => {
    const t = setup();
    await t.copy(DEAL);
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.answer([{ category: 'legal', confidence: 0.5 }]);
    expect(t.events).toEqual([]);
    expect(t.guard.view().judged).toBeNull();

    await t.copy(`${DEAL} Again.`);
    await t.guard.paste();
    await t.fail();
    expect(t.events).toEqual([]);
  });

  it('leaves out short text, serious findings and pastes outside AI tools', async () => {
    const t = setup();
    await t.copy('We buy them in spring.');
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.copy(`${DEAL} password=not-a-real-pass`);
    await t.guard.paste();
    await t.focus(notepad);
    await t.copy(`${DEAL} Once more.`);
    await t.guard.paste();
    expect(t.asked).toEqual([]);
  });

  it('sends only masked text, and raises a medium paste to 60 with the label', async () => {
    const t = setup();
    await t.copy(`${DEAL} Reply to demo.user@example.test`);
    await t.focus(chatgpt);
    await t.guard.paste();
    expect(t.asked).toEqual([`${DEAL} Reply to [EMAIL_1]`]);
    expect(t.events).toEqual([]);
    await t.answer([LABEL]);
    expect(t.events).toMatchObject([{ action: 'cleaned', score: 60, findings: [{ type: 'email' }], judge: [LABEL] }]);
    expect(t.guard.view().clip).toMatchObject({ score: 60, band: 'clean' });
  });

  it('still records a medium paste when the judge says nothing', async () => {
    const t = setup();
    await t.copy(`${DEAL} Reply to demo.user@example.test`);
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.fail();
    expect(t.events).toMatchObject([{ action: 'cleaned', score: 0 }]);
    expect(t.events[0]).not.toHaveProperty('judge');
  });

  it('records what is waiting for the judge when the app quits', async () => {
    const t = setup();
    await t.copy(`${DEAL} Reply to demo.user@example.test`);
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.guard.stop();
    expect(t.events).toHaveLength(1);
    await t.answer([LABEL]);
    expect(t.events).toHaveLength(1);
  });

  it('asks at the swap where paste keys cannot be seen', async () => {
    const t = setup(false);
    await t.copy(DEAL);
    await t.focus(chatgpt);
    expect(t.asked).toEqual([DEAL]);
  });

  it('forgets the label at the next copy', async () => {
    const t = setup();
    await t.copy(DEAL);
    await t.focus(chatgpt);
    await t.guard.paste();
    await t.answer([LABEL]);
    await t.copy('lunch at one?');
    expect(t.guard.view().judged).toBeNull();
  });
});

describe('against a real server', () => {
  it('gets the label back for a masked paste, and the event is accepted with it', async () => {
    const llm = await fakeLlm();
    const server = await start();
    try {
      await server.admin('PUT', '/v1/settings/judge', { provider: 'gemini', model: '', baseUrl: llm.url, apiKey: GOOD_KEY, enabled: true });
      await server.app.listen({ port: 0, host: '127.0.0.1' });
      const base = `http://127.0.0.1:${(server.app.server.address() as { port: number }).port}`;
      const { token } = await register(base, { enrolmentCode: ENROLMENT, deviceName: 'DEMO-laptop', osUserHash: 'ab'.repeat(32) });
      const sync = createSync({ store, connection: () => ({ base, token }), now: Date.now });

      const t = setup();
      await t.copy(`${DEAL} Reply to demo.user@example.test`);
      await t.focus(chatgpt);
      await t.guard.paste();
      const labels = await sync.judge(t.asked[0]!);
      expect(labels).toMatchObject([{ category: 'acquisition' }]);
      await t.answer(labels);
      await expect(sync.send(t.events[0])).resolves.toBeUndefined();
    } finally {
      await server.stop();
      await llm.stop();
    }
  });
});
