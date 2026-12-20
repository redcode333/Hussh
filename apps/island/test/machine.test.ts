import { describe, expect, it } from 'vitest';
import {
  initialGuard, ORIGINAL_MS, step, type Dest, type Effect, type GuardState, type Held, type Input,
} from '../src/main/logic/guard/machine.ts';

const ai: Dest = { key: 'chatgpt', name: 'ChatGPT', domain: 'chatgpt.com', accountType: 'personal', exposure: 1 };
const other: Dest = { ...ai, key: 'claude', name: 'Claude', domain: 'claude.ai' };
const held = (over: Partial<Held> = {}): Held => ({
  id: 'h1', originalHash: 'original', maskedHash: 'masked', severity: 'critical', expiresAt: 1_000_000, filled: 0, ...over,
});

function run(inputs: Input[], detectsPaste = true) {
  let state: GuardState = initialGuard(detectsPaste);
  const log: Effect[][] = [];
  for (const input of inputs) {
    const next = step(state, input);
    state = next.state;
    log.push(next.effects);
  }
  return { state, log, last: log.at(-1) ?? [] };
}
const types = (effects: Effect[]) => effects.map((e) => (e.type === 'write' ? `write:${e.which}` : e.type));

const copy: Input = { type: 'copy', hash: 'original', held: held(), now: 0 };
const toAi: Input = { type: 'focus', dest: ai };
const toIde: Input = { type: 'focus', dest: null };

describe('the core loop', () => {
  it('copy, AI in front, IDE in front, AI again: swaps and restores', () => {
    const { log, state } = run([copy, toAi, toIde, toAi]);
    expect(log.map(types)).toEqual([['caught'], ['write:masked', 'alert'], ['write:original', 'leave'], ['write:masked']]);
    expect(state.current).toBe('masked');
  });

  it('swaps at once when the copy happens while the AI tool is already in front', () => {
    expect(types(run([toAi, copy]).last)).toEqual(['write:masked', 'alert']);
  });

  it('alerts once per tool, with the tab for serious items and the pill for medium ones', () => {
    const { log } = run([copy, toAi, toIde, toAi, { type: 'focus', dest: other }]);
    const alerts = log.flat().filter((e) => e.type === 'alert');
    expect(alerts).toEqual([{ type: 'alert', surface: 'clipboard' }, { type: 'alert', surface: 'clipboard' }]);
    const medium = run([{ type: 'copy', hash: 'original', held: held({ severity: 'medium' }), now: 0 }, toAi]);
    expect(medium.last).toContainEqual({ type: 'alert', surface: 'caught' });
  });

  it('leaves a low-only copy alone: nothing to swap, nothing to announce', () => {
    const low = held({ severity: 'low', maskedHash: 'original' });
    expect(run([{ type: 'copy', hash: 'original', held: low, now: 0 }, toAi]).log.flat()).toEqual([]);
  });

  it('never writes over a later copy', () => {
    const { last, state } = run([copy, toAi, { type: 'copy', hash: 'harmless', held: null, now: 1 }]);
    expect(types(last)).toEqual([]);
    expect(run([copy, toAi, { type: 'copy', hash: 'harmless', held: null, now: 1 }, toIde]).log.at(-1)).toEqual([{ type: 'leave' }]);
    expect(state.held).toBeNull();
  });
});

describe('paste original with a reason', () => {
  const allow: Input = { type: 'allow-original', now: 100 };

  it('restores the original in the AI tool, then re-masks after 60 s', () => {
    const { log } = run([copy, toAi, allow, { type: 'tick', now: 100 + ORIGINAL_MS - 1 }, { type: 'tick', now: 100 + ORIGINAL_MS }]);
    expect(log.slice(2).map(types)).toEqual([['write:original'], [], ['write:masked']]);
  });

  it('re-masks shortly after one paste, without reporting a second event', () => {
    const { log } = run([copy, toAi, allow, { type: 'paste', now: 5000 }, { type: 'tick', now: 5200 }, { type: 'tick', now: 5500 }]);
    expect(log.slice(3).map(types)).toEqual([[], [], ['write:masked']]);
  });

  it('ends when the person leaves the tool, and coming back is masked', () => {
    const { log } = run([copy, toAi, allow, toIde, toAi]);
    expect(log.slice(3).map(types)).toEqual([['leave'], ['write:masked']]);
  });
});

describe('cleaned pastes', () => {
  it('records the first paste into each tool only', () => {
    const paste: Input = { type: 'paste', now: 1 };
    const { log } = run([copy, toAi, paste, paste, { type: 'focus', dest: other }, paste, toIde, paste]);
    expect(log.map(types).filter((t) => t.includes('pasted'))).toHaveLength(2);
  });

  it('records at the swap where a paste cannot be seen', () => {
    expect(types(run([copy, toAi], false).last)).toEqual(['write:masked', 'pasted', 'alert']);
  });

  it('records a low-only copy as pasted, since its names do arrive', () => {
    const low = held({ severity: 'low', maskedHash: 'original' });
    const { last } = run([{ type: 'copy', hash: 'original', held: low, now: 0 }, toAi, { type: 'paste', now: 1 }]);
    expect(types(last)).toEqual(['pasted']);
  });
});

describe('buttons, toggles and fill back', () => {
  it('keeps the cleaned text outside the AI tool after "Copy cleaned"', () => {
    const { log } = run([copy, { type: 'keep-cleaned' }, toAi, toIde]);
    expect(log.map(types)).toEqual([['caught'], ['write:masked'], ['alert'], ['leave']]);
  });

  it('rewrites the clipboard when what is hidden changes', () => {
    expect(types(run([copy, toAi, { type: 'choose', maskedHash: 'masked-2' }]).last)).toEqual(['write:masked']);
    expect(types(run([copy, { type: 'choose', maskedHash: 'masked-2' }]).last)).toEqual([]);
  });

  it('fills back a copy from the AI tool once the person leaves it', () => {
    // On the clipboard: the reply with placeholders. Its original holds the real values.
    const reply: Input = { type: 'copy', hash: 'masked', held: held({ filled: 2 }), now: 0 };
    const { log } = run([toAi, reply, toIde]);
    expect(log.map(types)).toEqual([[], ['filled'], ['write:original', 'leave']]);
  });
});

describe('expiry and pause', () => {
  it('forgets the original after its time and then leaves the clipboard alone', () => {
    const { log, state } = run([copy, toAi, { type: 'tick', now: 1_000_000 }, toIde]);
    expect(log.slice(2).map(types)).toEqual([['forget'], ['leave']]);
    expect(state.held).toBeNull();
  });

  it('restores on pause, ignores copies while paused, and looks again afterwards', () => {
    const paused = run([copy, toAi, { type: 'pause', until: 500 }]);
    expect(types(paused.last)).toEqual(['write:original', 'forget']);
    const during = run([{ type: 'pause', until: 500 }, copy, toAi]);
    expect(during.log.flat()).toEqual([]);
    expect(during.state.held).toBeNull();
    const after = run([{ type: 'copy', hash: 'x', held: null, now: 0 }, { type: 'pause', until: 500 }, { type: 'tick', now: 500 }]);
    expect(after.state).toMatchObject({ pausedUntil: null, current: '' });
  });
});
