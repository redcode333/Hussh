import { detect } from '@hussh/engine';
import { describe, expect, it } from 'vitest';
import { dims, initialState, moodFor, reduce, riskFor, type Action, type State } from '../src/renderer/state.ts';

const run = (...actions: Action[]): State => actions.reduce(reduce, initialState);
const text = 'mail demo.user@example.test password=not-a-real-pass';
const analyzed = (asCopy = false, t = text): Action => ({ type: 'analyzed', text: t, findings: detect(t), asCopy });

describe('transitions and sizes', () => {
  it('starts as the calm pill', () => {
    expect(dims(initialState)).toEqual({ width: 280, height: 48, radius: 24 });
    expect(moodFor(initialState)).toBe('calm');
  });

  it.each([
    ['home', 214, 'calm'], ['clip', 360, 'calm'], ['drop', 206, 'calm'], ['agents', 274, 'shush'],
  ] as const)('opens %s at its height and mood', (tab, height, mood) => {
    const state = run({ type: 'expand' }, { type: 'tab', tab });
    expect(dims(state)).toEqual({ width: 780, height, radius: 34 });
    expect(moodFor(state)).toBe(mood);
  });

  it('shows a sensitive copy as caught, then review opens the clipboard tab', () => {
    const caught = run(analyzed(true));
    expect([caught.stage, moodFor(caught), dims(caught).width]).toEqual(['caught', 'alert', 470]);
    expect(reduce(caught, { type: 'review' })).toMatchObject({ stage: 'open', tab: 'clip' });
  });

  it('ignores a copy with nothing to hide', () => {
    expect(run(analyzed(true, 'hello there')).stage).toBe('pill');
  });

  it('reverts the safe pill when told the 4 seconds are over', () => {
    const done = run(analyzed(), { type: 'committed', hidden: 2, score: 0 });
    expect([done.stage, moodFor(done), dims(done).width, done.clip]).toEqual(['pill', 'happy', 300, null]);
    expect(moodFor(reduce(done, { type: 'revert' }))).toBe('calm');
  });

  it('shows a notice on the pill and clears it', () => {
    const notice = { id: '1', message: 'Use the company tool.', createdAt: '' };
    const shown = run({ type: 'status', paused: false, notice });
    expect([dims(shown).width, moodFor(shown)]).toEqual([470, 'alert']);
    expect(dims(reduce(shown, { type: 'status', paused: false, notice: null })).width).toBe(280);
  });
});

describe('risk and owl mood', () => {
  it.each([
    [95, 'worried'], [80, 'worried'], [79, 'alert'], [51, 'alert'], [50, 'shush'], [26, 'shush'], [25, 'happy'],
  ])('a clipboard score of %i makes the owl %s', (score, mood) => {
    const state = { ...run(analyzed(), { type: 'expand' }, { type: 'tab', tab: 'clip' }) };
    expect(moodFor(state, score)).toBe(mood);
  });

  it('hides everything by default and rises when an item is left visible', () => {
    const hidden = run(analyzed());
    expect(riskFor(hidden)).toMatchObject({ score: 0, asCopied: 95 });
    const shown = reduce(hidden, { type: 'toggle', index: 1 });
    expect(riskFor(shown).score).toBe(95);
    expect(moodFor({ ...shown, stage: 'open', tab: 'clip' })).toBe('worried');
  });

  it('scores a company tool lower', () => {
    const state = run(analyzed(false, 'mail demo.user@example.test'), { type: 'toggle', index: 0 }, { type: 'destination', destination: 'company' });
    expect(riskFor(state).score).toBe(20);
  });
});
