import alert from '../../../../design/assets/owl-alert.svg?raw';
import calm from '../../../../design/assets/owl-calm.svg?raw';
import happy from '../../../../design/assets/owl-happy.svg?raw';
import shush from '../../../../design/assets/owl-shush.svg?raw';
import worried from '../../../../design/assets/owl-worried.svg?raw';
import type { Mood } from './state.ts';

const ART: Record<Mood, string> = { alert, calm, happy, shush, worried };

/** Shh. The art is this repo's own SVG, inlined so that CSS can animate the eyes. */
export function Owl({ mood, size }: { mood: Mood; size: number }) {
  return (
    <span
      className={`owl owl-${mood}`}
      style={{ width: size, height: size }}
      data-mood={mood}
      dangerouslySetInnerHTML={{ __html: ART[mood] }}
    />
  );
}
