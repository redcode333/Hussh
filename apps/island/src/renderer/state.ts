import type { Band } from '@hussh/engine';
import { NO_AGENT, type AgentView } from '../shared/agent.ts';
import { EMPTY_DROP, type DropView } from '../shared/drop.ts';
import type { Notice, Status } from '../shared/types.ts';

export type Tab = 'home' | 'clip' | 'drop' | 'agents';
export type Mood = 'calm' | 'alert' | 'shush' | 'happy' | 'worried';
type Flash = NonNullable<Status['flash']>;

export interface State {
  stage: 'pill' | 'caught' | 'open';
  tab: Tab;
  /** What the guard holds, as the main process last described it. */
  guard: Omit<Status, 'notice' | 'flash' | 'surface' | 'drop' | 'agent'>;
  drop: DropView;
  agent: AgentView;
  notice: Notice | null;
  /** What just happened, while the pill says so. */
  done: Flash | null;
  /** The island was opened by the guard, so the guard may close it. */
  auto: boolean;
  seen: { flash: number; surface: number };
}

export type Action =
  | { type: 'expand' } | { type: 'collapse' } | { type: 'tab'; tab: Tab } | { type: 'review' }
  | { type: 'status'; status: Status } | { type: 'revert' } | { type: 'dragin' };

export const initialState: State = {
  stage: 'pill', tab: 'home', notice: null, done: null, auto: false, seen: { flash: 0, surface: 0 },
  guard: { pausedUntil: null, clip: null, held: false, companyTool: null, judged: null },
  drop: EMPTY_DROP,
  agent: NO_AGENT,
};

function received(state: State, { notice, flash, surface, drop, agent, ...guard }: Status): State {
  let next: State = { ...state, guard, notice, drop, agent };
  if (surface && surface.seq !== state.seen.surface) {
    next.seen = { ...next.seen, surface: surface.seq };
    if (surface.kind === 'caught' && next.stage === 'pill') next = { ...next, stage: 'caught', done: null };
    if (surface.kind === 'clipboard') {
      next = { ...next, stage: 'open', tab: 'clip', auto: next.stage !== 'open' || next.auto, done: null };
    }
    if (surface.kind === 'leave' && (next.auto || next.stage === 'caught')) next = { ...next, stage: 'pill', auto: false };
  }
  if (flash && flash.seq !== state.seen.flash) {
    next = { ...next, seen: { ...next.seen, flash: flash.seq }, done: flash, stage: 'pill', auto: false };
  }
  // Nothing left to review.
  if (!guard.clip && !guard.judged && next.stage === 'caught') next = { ...next, stage: 'pill' };
  return next;
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'expand': return { ...state, stage: 'open', tab: 'home', done: null, auto: false };
    case 'collapse': return { ...state, stage: 'pill', auto: false };
    case 'tab': return { ...state, tab: action.tab, auto: false };
    case 'review': return { ...state, stage: 'open', tab: 'clip', auto: true };
    case 'status': return received(state, action.status);
    case 'revert': return { ...state, done: null };
    // A file over the island: show where it goes.
    case 'dragin': return { ...state, stage: 'open', tab: 'drop', done: null, auto: false };
  }
}

const BAND_MOOD: Record<Band, Mood> = { hold: 'worried', clean: 'alert', warn: 'shush', allow: 'happy' };
const riskMood = (risk: number): Mood => (risk >= 80 ? 'worried' : risk >= 51 ? 'alert' : risk >= 26 ? 'shush' : 'happy');

const showsNotice = (state: State): boolean => state.stage === 'pill' && state.notice !== null;

/** `whispers`: the server has an open Whispers case about this laptop. */
export function moodFor(state: State, whispers = false): Mood {
  const { guard, done } = state;
  if (showsNotice(state)) return 'alert';
  if (state.stage === 'caught') return guard.held ? 'shush' : 'alert';
  if (state.stage === 'open') {
    if (state.tab === 'drop') {
      const { drop } = state;
      if (drop.phase === 'scanning') return 'alert';
      if (drop.phase === 'done') return drop.file.after >= 51 ? 'worried' : 'happy';
      return 'calm';
    }
    if (state.tab === 'agents') return 'shush';
    if (state.tab === 'clip' && guard.clip) return guard.held ? 'shush' : BAND_MOOD[guard.clip.band];
  }
  if (state.stage === 'pill' && done) {
    if (done.kind === 'original') return 'worried';
    return done.kind === 'pasted' ? riskMood(done.score) : 'happy';
  }
  if (guard.held || (state.stage === 'pill' && state.agent.alert)) return 'shush';
  return whispers && guard.pausedUntil === null ? 'worried' : 'calm';
}

const HEIGHTS: Record<Exclude<Tab, 'drop'>, number> = { home: 214, clip: 360, agents: 274 };

/** The three sizes of the design, with room for recent files and a long list of findings. */
function dropHeight(drop: DropView): number {
  if (drop.phase === 'scanning') return 176;
  if (drop.phase !== 'done') return (drop.phase === 'error' ? 232 : 206) + (drop.recent.length > 0 ? 34 : 0);
  const under = drop.recent.length > 1 ? 34 : 0;
  if (!drop.file.outName) return 222 + under;
  const rows = Math.ceil(drop.file.counts.length / 2);
  return 252 + Math.max(0, rows - 1) * 22 + (drop.file.note ? 20 : 0) + under;
}

export function dims(state: State): { width: number; height: number; radius: number } {
  if (state.stage === 'open') {
    return { width: 780, height: state.tab === 'drop' ? dropHeight(state.drop) : HEIGHTS[state.tab], radius: 34 };
  }
  if (state.stage === 'caught' || showsNotice(state)) return { width: 470, height: 62, radius: 31 };
  return { width: state.done === null ? 280 : 300, height: 48, radius: 24 };
}
