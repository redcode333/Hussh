export const riskColour = (score: number): string =>
  score >= 80 ? '#C2412D' : score >= 51 ? '#D98A1F' : score >= 26 ? '#B7952A' : '#1F7A66';

export const riskWords = (score: number): string =>
  score >= 80 ? 'would be blocked' : score >= 51 ? 'needs cleaning' : score >= 26 ? 'warning only' : 'safe to paste';
