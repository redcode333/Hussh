import { describe, expect, it } from 'vitest';
import { baseTimeline, CRUX, duration, snapToBeats } from './timeline.ts';
import { CAPTIONS, captionMinimums } from './captions.ts';

describe('timeline', () => {
  it('runs 40 to 60 seconds in both versions, with no gaps', () => {
    for (const v of ['ref1', 'ref2'] as const) {
      const t = baseTimeline(v);
      expect(duration(t)).toBeGreaterThanOrEqual(40);
      expect(duration(t)).toBeLessThanOrEqual(60);
      t.slice(1).forEach((s, i) => expect(s.start).toBe(t[i].end));
    }
  });

  it('shares the same crux in both versions', () => {
    const crux = (v: 'ref1' | 'ref2') => baseTimeline(v).filter((s) => s.id.startsWith('c')).map((s) => s.end - s.start);
    expect(crux('ref1')).toEqual(crux('ref2'));
    expect(crux('ref1').length).toBe(CRUX.length);
  });

  it('snaps boundaries to beats within a quarter second and keeps segment minimums', () => {
    const base = baseTimeline('ref2');
    const beats = Array.from({ length: 120 }, (_, i) => 0.13 + i * 0.48);
    const snapped = snapToBeats(base, beats);
    snapped.forEach((s, i) => {
      expect(Math.abs(s.end - base[i].end)).toBeLessThanOrEqual(0.25);
      expect(s.end - s.start).toBeGreaterThan(0.79);
    });
    const onBeat = snapped.filter((s) => beats.some((b) => Math.abs(b - s.end) < 0.001)).length;
    expect(onBeat).toBeGreaterThan(snapped.length / 2);
    snapped.slice(1).forEach((s, i) => expect(s.start).toBe(snapped[i].end));
  });

  it('leaves the timeline alone with no beats', () => {
    expect(snapToBeats(baseTimeline('ref1'), [])).toEqual(baseTimeline('ref1'));
  });

  it('keeps every caption on screen for at least 1.2 s after it is fully shown', () => {
    const beats = Array.from({ length: 140 }, (_, i) => 0.21 + i * 0.41);
    for (const v of ['ref1', 'ref2'] as const) for (const t of [baseTimeline(v), snapToBeats(baseTimeline(v), beats, captionMinimums(v))]) {
      for (const c of CAPTIONS[v]) {
        const seg = t.find((s) => s.id === c.segment);
        if (!seg) throw new Error(`No segment ${c.segment}`);
        const shown = seg.start + c.at + c.reveal(c.text);
        const gone = c.until === undefined ? seg.end : seg.start + c.until;
        expect(gone - shown, `${v} ${c.text}`).toBeGreaterThanOrEqual(1.2);
      }
    }
  });
});
