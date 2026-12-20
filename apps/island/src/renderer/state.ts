import { score, type Finding } from '@hussh/engine';
import { destinationFor } from '../main/logic/commit-destination.ts';
import { maskable, visible } from '../shared/findings.ts';
import type { AccountType, Notice } from '../shared/types.ts';

export type Tab = 'home' | 'clip' | 'drop' | 'agents';
export type Mood = 'calm' | 'alert' | 'shush' | 'happy' | 'worried';

export interface Clip {
  text: string;
  findings: Finding[];
  hidden: ReadonlySet<number>;
}

export interface State {
  stage: 'pill' | 'caught' | 'open';
  tab: Tab;
  clip: Clip | null;
  destination: AccountType;
  /** The last copy, while the pill says so: items hidden and the risk that went with it. */
  done: { hidden: number; score: number } | null;
  notice: Notice | null;
  paused: boolean;
}

export type Action =
  | { type: 'expand' } | { type: 'collapse' } | { type: 'tab'; tab: Tab } | { type: 'review' }
  | { type: 'analyzed'; text: string; findings: Finding[]; asCopy: boolean }
  | { type: 'toggle'; index: number } | { type: 'destination'; destination: AccountType }
  | { type: 'committed'; hidden: number; score: number } | { type: 'revert' } | { type: 'clear' }
  | { type: 'status'; paused: boolean; notice: Notice | null };

export const initialState: State = {
  stage: 'pill', tab: 'home', clip: null, destination: 'personal', done: null, notice: null, paused: false,
};

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'expand': return { ...state, stage: 'open', tab: 'home', done: null };
    case 'collapse': return { ...state, stage: 'pill' };
    case 'tab': return { ...state, tab: action.tab };
    case 'review': return { ...state, stage: 'open', tab: 'clip' };
    case 'analyzed': {
      const items = maskable(action.findings).length;
      // Everything is hidden until the person says otherwise.
      const clip = { text: action.text, findings: action.findings, hidden: new Set(Array.from({ length: items }, (_, i) => i)) };
      if (!action.asCopy) return { ...state, clip };
      return items > 0 ? { ...state, clip, stage: 'caught' } : state;
    }
    case 'toggle': {
      if (!state.clip) return state;
      const hidden = new Set(state.clip.hidden);
      if (!hidden.delete(action.index)) hidden.add(action.index);
      return { ...state, clip: { ...state.clip, hidden } };
    }
    case 'destination': return { ...state, destination: action.destination };
    case 'committed': return { ...state, stage: 'pill', clip: null, done: { hidden: action.hidden, score: action.score } };
    case 'revert': return { ...state, done: null };
    case 'clear': return { ...state, clip: null };
    case 'status': return { ...state, paused: action.paused, notice: action.notice };
  }
}

/** Risk if the text were sent now, and as it was copied. */
export function riskFor({ clip, destination }: State): { score: number; asCopied: number } {
  const to = destinationFor(destination);
  if (!clip) return { score: 0, asCopied: 0 };
  return {
    score: score(visible(clip.findings, clip.hidden), to).score,
    asCopied: score(clip.findings, to).score,
  };
}

const showsNotice = (state: State): boolean => state.stage === 'pill' && state.notice !== null;

const riskMood = (risk: number): Mood => (risk >= 80 ? 'worried' : risk >= 51 ? 'alert' : risk >= 26 ? 'shush' : 'happy');

export function moodFor(state: State, risk = riskFor(state).score): Mood {
  if (state.stage === 'caught' || showsNotice(state)) return 'alert';
  if (state.stage === 'pill') return state.done === null ? 'calm' : riskMood(state.done.score);
  if (state.tab === 'agents') return 'shush';
  if (state.tab !== 'clip' || !state.clip) return 'calm';
  return riskMood(risk);
}

const HEIGHTS: Record<Tab, number> = { home: 214, clip: 360, drop: 206, agents: 274 };

export function dims(state: State): { width: number; height: number; radius: number } {
  if (state.stage === 'open') return { width: 780, height: HEIGHTS[state.tab], radius: 34 };
  if (state.stage === 'caught' || showsNotice(state)) return { width: 470, height: 62, radius: 31 };
  return { width: state.done === null ? 280 : 300, height: 48, radius: 24 };
}
