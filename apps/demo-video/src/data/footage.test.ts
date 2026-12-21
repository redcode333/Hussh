import { describe, expect, it } from 'vitest';
import { FOOTAGE, MAX_RATE, plan } from './footage.ts';
import { CRUX } from './timeline.ts';

const recorded = { 'setup-island.mp4': 9.2, 'clipboard.mp4': 18.4, 'company-words.mp4': 13.3, 'drop-zone.mp4': 19.9, 'watchtower.mp4': 16.3 };

describe('footage plan', () => {
  it('has footage, a screenshot or a pending note for every crux scene', () => {
    for (const [id] of CRUX) {
      const p = plan(id, 3, {});
      expect(['screenshot', 'pending']).toContain(p.kind);
      expect(FOOTAGE[id]).toBeDefined();
    }
  });

  it('fits the clips into the time with one rate, never slower than real time', () => {
    const p = plan('c3-clipboard', 5.8, recorded);
    if (p.kind !== 'video') throw new Error('expected video');
    const end = p.clips[p.clips.length - 1];
    expect(end.start + end.length).toBeCloseTo(5.8, 5);
    expect(p.rate).toBeGreaterThanOrEqual(1);
    expect(p.rate).toBeLessThanOrEqual(MAX_RATE);
  });

  it('places mood changes at the moment they happen in the recording', () => {
    const p = plan('c3-clipboard', 5.8, recorded);
    if (p.kind !== 'video') throw new Error('expected video');
    const happy = p.moods.find((m) => m.mood === 'happy');
    // 8.5 s in the source: 2.1 s of the first clip plus 4.1 s of the second, sped up.
    expect(happy?.at).toBeCloseTo((2.1 + 4.1) / p.rate, 5);
  });

  it('prefers a fuller option when its hand recording exists', () => {
    const p = plan('c2-setup', 3.4, { ...recorded, 'setup-judge.mp4': 4 });
    expect(p.kind === 'video' && p.clips.map((c) => c.file)).toEqual(['setup-island.mp4', 'setup-judge.mp4']);
  });

  it('refuses footage that would need more than the maximum speed-up', () => {
    expect(() => plan('c4-judge', 3.4, { 'judge.mp4': 30 })).toThrow(/trim the recording/);
  });

  it('uses the real screenshot when a hand recording is missing, and marks the judge scene pending', () => {
    expect(plan('c7-agent', 3.4, recorded).kind).toBe('screenshot');
    expect(plan('c4-judge', 3.4, recorded).kind).toBe('pending');
  });
});
