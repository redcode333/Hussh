/**
 * The clipboard guard as a pure state machine. It knows hashes, never text: the
 * controller holds the text and carries out the effects.
 *
 * One rule drives the clipboard: the cleaned text is on it while an AI tool is in
 * front, and the original everywhere else.
 */
import type { Severity } from '@hussh/engine';
import type { AccountType, Exposure } from '../../../shared/types.ts';

export const ORIGINAL_MS = 60_000;
/** Time for the target app to read the clipboard after the paste keys go down. */
export const AFTER_PASTE_MS = 400;

export interface Dest {
  /** Identifies the tool, so that it is announced and recorded once per copy. */
  key: string;
  name: string;
  domain: string;
  accountType: AccountType;
  exposure: Exposure;
}

export interface Held {
  id: string;
  originalHash: string;
  maskedHash: string;
  severity: Severity;
  expiresAt: number;
  /** Values put back into a copy made from an AI tool. */
  filled: number;
}

export interface GuardState {
  /** Hash of the text on the clipboard, as last seen or written. */
  current: string;
  held: Held | null;
  /** The AI tool in front, if any. */
  dest: Dest | null;
  pausedUntil: number | null;
  /** The original is allowed in the AI tool until then. */
  originalUntil: number | null;
  /** "Copy cleaned": keep the cleaned text even outside AI tools. */
  keepCleaned: boolean;
  announced: string[];
  recorded: string[];
  /** Whether paste keys can be seen. Without that, the swap counts as the paste. */
  detectsPaste: boolean;
}

export type Input =
  | { type: 'copy'; hash: string; held: Held | null; now: number }
  | { type: 'focus'; dest: Dest | null }
  | { type: 'paste'; now: number }
  | { type: 'choose'; maskedHash: string }
  | { type: 'keep-cleaned' }
  | { type: 'allow-original'; now: number }
  | { type: 'pause'; until: number }
  | { type: 'tick'; now: number };

export type Effect =
  | { type: 'write'; which: 'original' | 'masked' }
  | { type: 'caught' }
  | { type: 'alert'; surface: 'clipboard' | 'caught' }
  | { type: 'leave' }
  | { type: 'pasted' }
  | { type: 'filled'; count: number }
  | { type: 'forget' };

export const initialGuard = (detectsPaste: boolean): GuardState => ({
  current: '', held: null, dest: null, pausedUntil: null, originalUntil: null,
  keepCleaned: false, announced: [], recorded: [], detectsPaste,
});

const serious = (held: Held): boolean => held.severity !== 'low';

/** Bring the clipboard in line with the rule, and say what that means. */
function settle(state: GuardState, effects: Effect[]): { state: GuardState; effects: Effect[] } {
  const { held, dest } = state;
  if (!held) return { state, effects };
  const swappable = held.maskedHash !== held.originalHash;
  const cleaned = swappable && state.originalUntil === null && (dest !== null || state.keepCleaned);
  const wanted = cleaned ? held.maskedHash : held.originalHash;
  let next = state;
  if (wanted !== state.current) {
    effects.push({ type: 'write', which: cleaned ? 'masked' : 'original' });
    next = { ...next, current: wanted };
  }
  if (dest && cleaned && serious(held)) {
    if (!next.detectsPaste && !next.recorded.includes(dest.key)) {
      effects.push({ type: 'pasted' });
      next = { ...next, recorded: [...next.recorded, dest.key] };
    }
    if (held.filled === 0 && !next.announced.includes(dest.key)) {
      const surface = held.severity === 'medium' ? 'caught' : 'clipboard';
      effects.push({ type: 'alert', surface });
      next = { ...next, announced: [...next.announced, dest.key] };
    }
  }
  return { state: next, effects };
}

const dropped = { held: null, originalUntil: null, keepCleaned: false, announced: [], recorded: [] } satisfies Partial<GuardState>;

export function step(state: GuardState, input: Input): { state: GuardState; effects: Effect[] } {
  switch (input.type) {
    case 'copy': {
      if (state.pausedUntil !== null) return { state, effects: [] };
      const next: GuardState = { ...state, ...dropped, current: input.hash, held: input.held };
      const effects: Effect[] = [];
      if (input.held?.filled) effects.push({ type: 'filled', count: input.held.filled });
      else if (input.held && serious(input.held) && !state.dest) effects.push({ type: 'caught' });
      return settle(next, effects);
    }
    case 'focus': {
      if (input.dest?.key === state.dest?.key) return { state: { ...state, dest: input.dest }, effects: [] };
      const result = settle({ ...state, dest: input.dest, originalUntil: null }, []);
      if (state.dest && !input.dest) result.effects.push({ type: 'leave' });
      return result;
    }
    case 'paste': {
      const { held, dest } = state;
      if (!held || !dest) return { state, effects: [] };
      if (state.originalUntil !== null) {
        return { state: { ...state, originalUntil: Math.min(state.originalUntil, input.now + AFTER_PASTE_MS) }, effects: [] };
      }
      if (state.recorded.includes(dest.key)) return { state, effects: [] };
      return { state: { ...state, recorded: [...state.recorded, dest.key] }, effects: [{ type: 'pasted' }] };
    }
    case 'choose':
      return state.held ? settle({ ...state, held: { ...state.held, maskedHash: input.maskedHash } }, []) : { state, effects: [] };
    case 'keep-cleaned':
      return settle({ ...state, keepCleaned: true, originalUntil: null }, []);
    case 'allow-original':
      return state.held
        ? settle({ ...state, keepCleaned: false, originalUntil: input.now + ORIGINAL_MS }, [])
        : { state, effects: [] };
    case 'pause': {
      // Give the clipboard back before looking away.
      const effects: Effect[] = [];
      if (state.held && state.current !== state.held.originalHash) effects.push({ type: 'write', which: 'original' });
      if (state.held) effects.push({ type: 'forget' });
      const current = state.held ? state.held.originalHash : state.current;
      return { state: { ...state, ...dropped, current, pausedUntil: input.until }, effects };
    }
    case 'tick': {
      if (state.pausedUntil !== null) {
        // Forget what was last seen, so that whatever is there now gets scanned.
        return { state: input.now >= state.pausedUntil ? { ...state, pausedUntil: null, current: '' } : state, effects: [] };
      }
      if (state.held && input.now >= state.held.expiresAt) {
        // The original is gone: what is on the clipboard stays as it is.
        return { state: { ...state, ...dropped }, effects: [{ type: 'forget' }] };
      }
      if (state.originalUntil !== null && input.now >= state.originalUntil) return settle({ ...state, originalUntil: null }, []);
      return { state, effects: [] };
    }
  }
}
