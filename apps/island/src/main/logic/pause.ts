export const PAUSE_MS = 15 * 60 * 1000;

export const pauseFrom = (now: number): number => now + PAUSE_MS;
export const isPaused = (pausedUntil: number | null, now: number): boolean => pausedUntil !== null && now < pausedUntil;
