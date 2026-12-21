import { Img, useCurrentFrame, useVideoConfig } from 'remotion';
import alert from '../../../../design/assets/owl-alert.svg';
import calm from '../../../../design/assets/owl-calm.svg';
import happy from '../../../../design/assets/owl-happy.svg';
import shush from '../../../../design/assets/owl-shush.svg';
import worried from '../../../../design/assets/owl-worried.svg';
import type { Mood } from '../data/footage.ts';

const ART: Record<Mood, string> = { alert, calm, happy, shush, worried };
/** Moods whose eyes are open, so a blink shows (DESIGN.md: blink when alert). */
const OPEN: Mood[] = ['alert', 'worried'];

export interface OwlProps {
  size: number;
  /** Mood changes in seconds from the start of the current sequence; the first is the start mood. */
  moods: { at: number; mood: Mood }[];
  /** Extra blinks, seconds. Open-eyed moods also blink every 4.2 s. */
  blinks?: number[];
  bob?: boolean;
  /** Seconds from the start: the owl pops in with a squash. */
  enterAt?: number;
}

/** Shh the owl: mood art from design/assets, with bob, blink and a squash-and-stretch on every mood change. */
export function Owl({ size, moods, blinks = [], bob = true, enterAt }: OwlProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const current = [...moods].reverse().find((m) => m.at <= t) ?? moods[0];

  // Squash then stretch, about 280 ms, after each change (and on entry).
  const changes = [...moods.slice(1).map((m) => m.at), ...(enterAt === undefined ? [] : [enterAt])];
  let squash = 0;
  for (const at of changes) {
    const u = (t - at) / 0.3;
    if (u >= 0 && u < 1) squash = Math.sin(u * 2 * Math.PI) * (1 - u);
  }
  let appear = 1;
  if (enterAt !== undefined) {
    const u = (t - enterAt) / 0.22;
    appear = u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3;
  }

  const bobY = bob ? Math.sin((2 * Math.PI * t) / 2.6) * size * 0.025 : 0;
  const blinkTimes = [...blinks];
  if (OPEN.includes(current.mood)) for (let b = current.at + 1.2; b < t + 1; b += 4.2) blinkTimes.push(b);
  let lid = 0;
  for (const b of blinkTimes) {
    const u = (t - b) / 0.16;
    if (u >= 0 && u <= 1) lid = Math.max(lid, 1 - Math.abs(2 * u - 1));
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        position: 'relative',
        transform: `translateY(${bobY}px) scale(${appear * (1 + 0.12 * squash)}, ${appear * (1 - 0.1 * squash)})`,
        transformOrigin: '50% 92%',
      }}
    >
      <Img src={ART[current.mood]} style={{ width: size, height: size }} />
      {lid > 0 && OPEN.includes(current.mood) && (
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', inset: 0, width: size, height: size }}>
          <defs>
            <clipPath id="eyes">
              <circle cx="35" cy="45" r="15.5" />
              <circle cx="65" cy="45" r="15.5" />
            </clipPath>
          </defs>
          <rect x="18" y="29" width="64" height={32 * lid} fill="#2E8C77" clipPath="url(#eyes)" />
        </svg>
      )}
    </div>
  );
}
