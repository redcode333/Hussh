import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGuard, type GuardEvent } from '../src/main/logic/guard/controller.ts';
import type { ForegroundWindow } from '../src/main/logic/guard/destinations.ts';
import { createClipVault, KEEP_MS, type Clipping } from '../src/main/logic/guard/vault.ts';
import { openStore, type LocalStore } from '../src/main/logic/store.ts';
import type { Rules } from '../src/main/logic/sync.ts';
import { aesSealer } from './sealer.ts';

const window_ = (processName: string, title: string): ForegroundWindow => ({ name: processName, path: `C:\\x\\${processName}.exe`, title });
const notepad = window_('notepad', 'notes - Notepad');
const chatgpt = window_('chrome', 'ChatGPT - Google Chrome');
// A fake value, which no scanner takes for a real key.
const SECRET = 'password=not-a-real-pass';

let dir: string;
let store: LocalStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hussh-guard-'));
  store = openStore(join(dir, 'hussh.db'));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function setup(rules: Partial<Rules> = {}, detectsPaste = true) {
  const os = { clip: { text: '' } as Clipping, front: notepad as ForegroundWindow | 'self', now: 1_000 };
  const events: GuardEvent[] = [];
  const guard = createGuard({
    clipboard: { read: async () => os.clip, write: async (c) => void (os.clip = c) },
    foreground: async () => os.front,
    store,
    vault: createClipVault(store, aesSealer()),
    rules: () => ({ bands: { warn: 26, clean: 51, hold: 80 }, holdUnknownTools: false, fingerprintSalt: 'salt', trust: [], ...rules }),
    report: (event) => void events.push(event),
    detectsPaste,
    now: () => os.now,
    changed: () => {},
  });
  return {
    guard, os, events,
    async copy(text: string, extra: Partial<Clipping> = {}) {
      os.clip = { text, ...extra };
      await guard.tick();
    },
    async focus(front: ForegroundWindow | 'self') {
      os.front = front;
      await guard.tick();
    },
  };
}

describe('clipboard guard', () => {
  it('swaps in the AI tool and gives the original back elsewhere, formatting included', async () => {
    const t = setup();
    await t.copy(SECRET, { html: '<b>demo</b>' });
    expect(t.guard.view().surface).toMatchObject({ kind: 'caught' });
    await t.focus(chatgpt);
    expect(t.os.clip).toEqual({ text: 'password=[SECRET_1]' });
    expect(t.guard.view().surface).toMatchObject({ kind: 'clipboard' });
    await t.focus(notepad);
    expect(t.os.clip).toEqual({ text: SECRET, html: '<b>demo</b>' });
  });

  it('does not count its own window as leaving the AI tool', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await t.focus('self');
    expect(t.os.clip.text).toBe('password=[SECRET_1]');
  });

  it('takes a readback with Windows line endings as its own write', async () => {
    const t = setup();
    await t.copy(`${SECRET}\nsecond line`);
    await t.focus(chatgpt);
    t.os.clip = { text: t.os.clip.text.replace('\n', '\r\n') };
    await t.focus(notepad);
    expect(t.os.clip.text).toBe(`${SECRET}\nsecond line`);
  });

  it('leaves harmless text and non-text clipboards alone', async () => {
    const t = setup();
    await t.copy('lunch at one?');
    await t.focus(chatgpt);
    expect(t.os.clip.text).toBe('lunch at one?');
    await t.copy(SECRET);
    await t.copy(''); // an image or a file
    await t.focus(notepad);
    expect(t.os.clip.text).toBe('');
    expect(t.guard.view().clip).toBeNull();
  });

  it('lists the same placeholders as the preview, and follows the toggles', async () => {
    const t = setup();
    await t.copy(`${SECRET} to demo.user@example.test`);
    await t.focus(chatgpt);
    const clip = t.guard.view().clip!;
    for (const item of clip.items) expect(clip.preview).toContain(item.placeholder);
    await t.guard.setHidden([0]);
    expect(t.os.clip.text).toBe('password=[SECRET_1] to demo.user@example.test');
    expect(t.guard.view().clip).toMatchObject({ score: 50, items: [{ hidden: true }, { hidden: false }] });
  });

  it('records one masked event per tool when the paste keys go down', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    expect(t.events).toEqual([]);
    await t.guard.paste();
    await t.guard.paste();
    expect(t.events).toHaveLength(1);
    expect(t.events[0]).toMatchObject({
      kind: 'paste', action: 'cleaned', score: 0, maskedPreview: 'password=[SECRET_1]',
      destination: { app: 'ChatGPT', domain: 'chatgpt.com', accountType: 'unknown' },
    });
    expect(t.events[0]!.findings[0]!.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(t.events)).not.toContain('not-a-real-pass');
    expect(t.guard.view().flash).toMatchObject({ kind: 'pasted', count: 1 });
    expect(store.summary(t.os.now)).toMatchObject({ pastes: 1, cleaned: 1 });
  });

  it('reports an item left visible as allowed, with only what was visible', async () => {
    const t = setup();
    await t.copy(`${SECRET} to demo.user@example.test`);
    await t.focus(chatgpt);
    await t.guard.setHidden([0]);
    await t.guard.paste();
    expect(t.events[0]).toMatchObject({ action: 'allowed', score: 50, findings: [{ type: 'email' }] });
    expect(t.guard.view().flash).toMatchObject({ kind: 'pasted', count: 1, score: 50 });
  });

  it('records at the swap where paste keys cannot be seen', async () => {
    const t = setup({}, false);
    await t.copy(SECRET);
    await t.focus(chatgpt);
    expect(t.events).toHaveLength(1);
  });

  it('allows the original for a reason, reports it masked, and takes it back', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await expect(t.guard.allowOriginal('   ')).rejects.toThrow('reason');
    await t.guard.allowOriginal('the reviewer needs demo.user@example.test to see it');
    expect(t.os.clip.text).toBe(SECRET);
    expect(t.events).toMatchObject([{ kind: 'exception', action: 'allowed', score: 95, reason: 'the reviewer needs [EMAIL_1] to see it' }]);
    t.os.now += 60_000;
    await t.guard.tick();
    expect(t.os.clip.text).toBe('password=[SECRET_1]');
    expect(t.events).toHaveLength(1);
  });

  it('fills an AI reply back in, and says how many', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await t.copy('Use password=[SECRET_1] in the config.');
    expect(t.guard.view().flash).toMatchObject({ kind: 'filled', count: 1 });
    expect(t.os.clip.text).toBe('Use password=[SECRET_1] in the config.');
    await t.focus(notepad);
    expect(t.os.clip.text).toBe('Use password=not-a-real-pass in the config.');
  });

  it('does not fill placeholders copied outside an AI tool', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.copy('see [SECRET_1]');
    await t.focus(window_('Code', 'x'));
    expect(t.os.clip.text).toBe('see [SECRET_1]');
  });

  it('pauses for real and looks again afterwards', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await t.guard.pause(10_000);
    expect(t.os.clip.text).toBe(SECRET);
    await t.copy('password=not-a-real-other');
    expect(t.os.clip.text).toBe('password=not-a-real-other');
    t.os.now = 10_000;
    await t.guard.tick();
    await t.guard.tick();
    expect(t.os.clip.text).toBe('password=[SECRET_2]');
  });

  it('forgets the original after half an hour', async () => {
    const t = setup();
    await t.copy(SECRET);
    t.os.now += KEEP_MS;
    await t.guard.tick();
    await t.focus(chatgpt);
    expect(t.os.clip.text).toBe(SECRET);
    expect(store.clips()).toEqual([]);
  });

  it('clears an earlier original on time, with nothing else happening', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.copy('lunch at one?');
    expect(store.clips()).toHaveLength(1);
    t.os.now += KEEP_MS;
    await t.guard.tick();
    expect(store.clips()).toEqual([]);
  });

  it('changes nothing while a browser’s address is still being read', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await t.focus({ ...window_('chrome', 'Debug auth error - Google Chrome'), pending: true });
    expect(t.os.clip.text).toBe('password=[SECRET_1]');
    await t.focus(window_('chrome', 'Debug auth error - Google Chrome'));
    expect(t.os.clip.text).toBe(SECRET);
  });

  it('holds unknown tools when the policy says so, and uses the policy bands', async () => {
    const t = setup({ holdUnknownTools: true, bands: { warn: 26, clean: 51, hold: 99 } });
    await t.copy('mail demo.user@example.test');
    await t.focus(chatgpt);
    expect(t.guard.view().clip).toMatchObject({ asCopied: 50, band: 'allow' });
    expect(t.guard.view().held).toBe(false);
    await t.focus(window_('chrome', 'Acme AI workspace'));
    expect(t.guard.view().held).toBe(true);
  });

  it('gives the clipboard back when the app quits', async () => {
    const t = setup();
    await t.copy(SECRET);
    await t.focus(chatgpt);
    await t.guard.stop();
    expect(t.os.clip.text).toBe(SECRET);
  });
});
