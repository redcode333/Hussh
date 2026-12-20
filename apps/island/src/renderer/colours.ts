import type { Band } from '@hussh/engine';

export const riskColour = (score: number): string =>
  score >= 80 ? '#C2412D' : score >= 51 ? '#D98A1F' : score >= 26 ? '#B7952A' : '#1F7A66';

/** By the policy's bands, which decide what the number means. */
export const BANDS: Record<Band, { colour: string; words: string }> = {
  hold: { colour: '#C2412D', words: 'would be blocked' },
  clean: { colour: '#D98A1F', words: 'needs cleaning' },
  warn: { colour: '#B7952A', words: 'warning only' },
  allow: { colour: '#1F7A66', words: 'safe to paste' },
};
