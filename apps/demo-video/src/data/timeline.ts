// The exact timeline of both versions (STORYBOARD.md), and snapping it to the music's beats.
// Pure data and functions, tested in timeline.test.ts.

export type Version = 'ref1' | 'ref2';
export const FPS = 30;

export interface Segment {
  id: string;
  start: number;
  end: number;
}

/** Crux scenes, the same in both versions. Lengths in seconds, in order. */
export const CRUX = [
  ['c1-install', 3.2],
  ['c2-setup', 4.0],
  ['c3-clipboard', 6.4],
  ['c4-judge', 4.0],
  ['c5-words', 3.2],
  ['c6-drop', 5.0],
  ['c7-agent', 4.0],
  ['c8-watchtower', 6.2],
] as const;

const INTRO: Record<Version, [string, number][]> = {
  // ref1: typed lines need typing time (32 characters/s) plus 1.2 s to read.
  ref1: [['i1-burst', 1.0], ['i1-line1', 2.7], ['i1-line2', 2.45], ['i1-logo', 1.85]],
  ref2: [['i2-dots', 1.2], ['i2-lockup', 2.4], ['i2-ticker', 1.6], ['i2-logo', 1.8]],
};
const OUTRO: Record<Version, [string, number][]> = {
  ref1: [['o1-line', 2.4], ['o1-stack', 1.5], ['o1-card', 2.0], ['o1-end', 3.1]],
  ref2: [['o2-lockup', 1.6], ['o2-ticker', 1.6], ['o2-end', 3.8]],
};

export function baseTimeline(version: Version): Segment[] {
  const out: Segment[] = [];
  let t = 0;
  for (const [id, length] of [...INTRO[version], ...CRUX, ...OUTRO[version]]) {
    out.push({ id, start: round(t), end: round(t + length) });
    t += length;
  }
  return out;
}

/**
 * Moves every boundary, and the end, to the nearest beat within maxShift seconds, unless that
 * would make a segment shorter than its minimum (by default 0.8 s for flash shots, 3 s for a
 * crux scene, else 1.3 s; `minimums` adds what captions need). With no beats it is unchanged.
 */
export function snapToBeats(segments: Segment[], beats: number[], minimums: Record<string, number> = {}, maxShift = 0.25): Segment[] {
  const minimum = (id: string) =>
    Math.max(minimums[id] ?? 0, id.endsWith('burst') || id.endsWith('dots') ? 0.8 : id.startsWith('c') ? 3.0 : 1.3);
  if (beats.length === 0) return segments.map((s) => ({ ...s }));
  const out = segments.map((s) => ({ ...s }));
  for (let i = 0; i < out.length; i++) {
    const target = out[i].end;
    const beat = beats.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    if (Math.abs(beat - target) > maxShift) continue;
    const okHere = beat - out[i].start >= minimum(out[i].id);
    const next = out[i + 1];
    const okNext = !next || next.end - beat >= minimum(next.id);
    if (!okHere || !okNext) continue;
    out[i].end = round(beat);
    if (next) next.start = round(beat);
  }
  return out;
}

export const duration = (segments: Segment[]) => segments[segments.length - 1].end;
export const frames = (seconds: number) => Math.round(seconds * FPS);
const round = (n: number) => Math.round(n * 1000) / 1000;
