import { describe, expect, it } from 'vitest';
import { dims, initialState, moodFor, reduce, type Action, type State } from '../src/renderer/state.ts';
import type { Status } from '../src/shared/types.ts';
import { clip, status, doneFile } from './view.ts';

const run = (...actions: Action[]): State => actions.reduce(reduce, initialState);
const push = (over: Partial<Status>): Action => ({ type: 'status', status: status(over) });
const caught = push({ clip: clip(), surface: { seq: 1, kind: 'caught' } });
const flash = (kind: 'pasted' | 'filled', score = 0): Action => push({ clip: clip(), flash: { seq: 1, kind, count: 2, score } });

describe('what the guard asks to show', () => {
  it('starts as the calm pill', () => {
    expect(dims(initialState)).toEqual({ width: 280, height: 48, radius: 24 });
    expect(moodFor(initialState)).toBe('calm');
  });

  it('shows a sensitive copy as caught, with an alert owl', () => {
    const state = run(caught);
    expect([state.stage, moodFor(state), dims(state).width]).toEqual(['caught', 'alert', 470]);
  });

  it('opens the clipboard tab for the AI tool, and closes it again on leaving', () => {
    const open = run(caught, push({ clip: clip({ tool: 'ChatGPT' }), surface: { seq: 2, kind: 'clipboard' } }));
    expect(open).toMatchObject({ stage: 'open', tab: 'clip' });
    expect(reduce(open, push({ surface: { seq: 3, kind: 'leave' } })).stage).toBe('pill');
  });

  it('does not close what the person opened', () => {
    const state = run({ type: 'expand' }, push({ surface: { seq: 1, kind: 'leave' } }));
    expect(state.stage).toBe('open');
  });

  it('does not act twice on the same request', () => {
    expect(run(caught, { type: 'collapse' }, caught).stage).toBe('pill');
  });

  it('is happy after a clean paste for a while, then calm', () => {
    const done = run(caught, flash('pasted'));
    expect([done.stage, moodFor(done), dims(done).width]).toEqual(['pill', 'happy', 300]);
    expect(moodFor(reduce(done, { type: 'revert' }))).toBe('calm');
  });

  it('is not happy about a paste that left a secret in', () => {
    expect(moodFor(run(flash('pasted', 95)))).toBe('worried');
  });

  it('shushes while held, and worries about a Whispers case', () => {
    expect(moodFor(run(push({ clip: clip({ tool: 'x' }), held: true })))).toBe('shush');
    expect(moodFor(initialState, true)).toBe('worried');
    expect(moodFor(run(caught), true)).toBe('alert');
  });

  it('shows a notice on the pill', () => {
    const shown = run(push({ notice: { id: '1', message: 'Use the company tool.', createdAt: '' } }));
    expect([dims(shown).width, moodFor(shown)]).toEqual([470, 'alert']);
  });
});

describe('the clipboard tab’s owl', () => {
  it.each([['hold', 'worried'], ['clean', 'alert'], ['warn', 'shush'], ['allow', 'happy']] as const)('band %s: %s', (band, mood) => {
    const state = run(push({ clip: clip({ band }) }), { type: 'expand' }, { type: 'tab', tab: 'clip' });
    expect(moodFor(state)).toBe(mood);
  });
});

describe('drop zone', () => {
  const on = (drop: Status['drop']) => reduce(reduce(initialState, { type: 'dragin' }), { type: 'status', status: status({ drop }) });
  const done = (after: number) => on({ phase: 'done', file: doneFile({ after }), recent: [] });

  it('gives the owl a mood for each state', () => {
    expect(moodFor(on({ phase: 'empty', recent: [] }))).toBe('calm');
    expect(moodFor(on({ phase: 'scanning', name: 'a.txt', progress: 0, waiting: 0, recent: [] }))).toBe('alert');
    expect(moodFor(done(20))).toBe('happy');
    expect(moodFor(done(51))).toBe('worried');
  });

  it('takes the sizes of the design', () => {
    expect(dims(on({ phase: 'empty', recent: [] }))).toMatchObject({ width: 780, height: 206 });
    expect(dims(on({ phase: 'scanning', name: 'a.txt', progress: 0, waiting: 0, recent: [] })).height).toBe(176);
    expect(dims(done(0)).height).toBeGreaterThanOrEqual(252);
  });
});
