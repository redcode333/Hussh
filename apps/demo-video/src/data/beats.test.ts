import { describe, expect, it } from 'vitest';
import { detectBeats } from './beats.ts';

/** A drum-like click track: a short decaying noise burst on every beat, plus quiet noise. */
function clicks(bpm: number, seconds: number, firstBeat: number, sampleRate = 22050): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 2 - 1;
  for (let i = 0; i < out.length; i++) out[i] = 0.02 * noise();
  for (let t = firstBeat; t < seconds; t += 60 / bpm) {
    const start = Math.round(t * sampleRate);
    for (let i = 0; i < 1200 && start + i < out.length; i++) out[start + i] += 0.8 * Math.exp(-i / 200) * noise();
  }
  return out;
}

describe('detectBeats', () => {
  it('finds the tempo and the beat positions of a steady track', () => {
    const map = detectBeats(clicks(124, 20, 0.31), 22050);
    expect(Math.abs(map.bpm - 124)).toBeLessThan(1);
    const expected = 0.31;
    const nearest = map.beats.reduce((a, b) => (Math.abs(b - expected) < Math.abs(a - expected) ? b : a));
    expect(Math.abs(nearest - expected)).toBeLessThan(0.03);
    // The grid stays in step to the end.
    const last = map.beats[map.beats.length - 1];
    const k = Math.round((last - expected) / (60 / 124));
    expect(Math.abs(last - (expected + (k * 60) / 124))).toBeLessThan(0.05);
  });

  it('returns bars as every fourth beat', () => {
    const map = detectBeats(clicks(100, 16, 0.5), 22050);
    expect(map.bars.length).toBeGreaterThan(3);
    expect(Math.abs(map.bars[1] - map.bars[0] - (4 * 60) / 100)).toBeLessThan(0.05);
  });

  it('refuses a track too short to read', () => {
    expect(() => detectBeats(clicks(120, 2, 0.1), 22050)).toThrow(/too short/);
  });
});
