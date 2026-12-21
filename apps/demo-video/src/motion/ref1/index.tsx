// ref1 motion (MOTION-NOTES.md): the owl locked at frame centre while shots flash around it,
// a decelerating cut rate, lines typed at 32 characters a second with a caret, a word stack
// drifting up, and a hard stop on the held line. Our words, colours and art only.
import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import agentGuard from '../../../../../docs/screens/agent-guard.png';
import caught from '../../../../../docs/screens/clipboard-caught.png';
import dropZone from '../../../../../docs/screens/drop-zone.png';
import pill from '../../../../../docs/screens/island-pill.png';
import watchtower from '../../../../../docs/screens/watchtower.png';
import { Owl } from '../../components/Owl.tsx';
import { CPS, FEATURES, TAGLINE, URL_TEXT } from '../../data/captions.ts';
import type { Mood } from '../../data/footage.ts';
import { C, MONO, TYPE } from '../../theme.ts';

const T = TYPE.ref1;
const font = { fontFamily: T.family, fontWeight: T.weight, letterSpacing: T.tracking };

/** Frames per shot: fast, then slowing (the reference goes from 4 to 27 frames at 60 fps). */
const HOLDS = [2, 2, 2, 3, 3, 3, 3, 4, 4, 4];
const SHOTS: ({ bg: string } | { img: string; x: number; y: number; zoom: number })[] = [
  { bg: C.ink },
  { img: pill, x: 50, y: 50, zoom: 2.4 },
  { bg: C.mint },
  { img: caught, x: 30, y: 40, zoom: 2.2 },
  { bg: C.green },
  { img: dropZone, x: 25, y: 45, zoom: 2.0 },
  { bg: C.amber },
  { img: agentGuard, x: 60, y: 55, zoom: 2.0 },
  { bg: C.blue },
  { img: watchtower, x: 40, y: 22, zoom: 2.6 },
];

export function FlashBurst() {
  const frame = useCurrentFrame();
  let i = 0;
  let start = 0;
  while (i < HOLDS.length - 1 && frame >= start + HOLDS[i]) start += HOLDS[i++];
  const shot = SHOTS[i];
  const local = (frame - start) / HOLDS[i];
  return (
    <AbsoluteFill style={{ background: 'bg' in shot ? shot.bg : C.paper, overflow: 'hidden' }}>
      {'img' in shot && (
        <Img
          src={shot.img}
          style={{
            position: 'absolute', left: '50%', top: '50%', width: 1920,
            transform: `translate(-${shot.x}%, -${shot.y}%) scale(${shot.zoom * (1.06 - 0.06 * local)})`,
            transformOrigin: `${shot.x}% ${shot.y}%`,
          }}
        />
      )}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ borderRadius: '50%', background: 'rgba(255,255,255,0.92)', padding: 18, boxShadow: '0 0 0 6px rgba(168,227,211,0.6)' }}>
          <Owl size={190} moods={[{ at: 0, mood: 'calm' }]} bob={false} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** The caret: mint, as tall as the capitals; blinks after typing, then goes. */
function Caret({ t, done, hideAfter }: { t: number; done: number; hideAfter?: number }) {
  if (hideAfter !== undefined && t > done + hideAfter) return null;
  const on = t < done || Math.floor((t - done) / 0.27) % 2 === 0;
  return <span style={{ display: 'inline-block', width: 5, height: '0.82em', marginLeft: 6, background: C.mint, opacity: on ? 1 : 0, transform: 'translateY(0.08em)' }} />;
}

/** A line typed beside the owl; the group stays centred as it grows. */
export function TypedLine({ text, mood = 'calm', delay = 0.05, size = 84 }: { text: string; mood?: Mood; delay?: number; size?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - delay;
  const shown = Math.max(0, Math.min(text.length, Math.floor(t * CPS)));
  return (
    <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 30 }}>
        <Owl size={size * 1.35} moods={[{ at: 0, mood }]} />
        {shown > 0 && (
          <div style={{ ...font, fontSize: size, color: C.white, whiteSpace: 'nowrap' }}>
            {text.slice(0, shown)}
            <Caret t={t} done={text.length / CPS} />
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
}

/** Owl: calm, then alert with a blink; "Hussh" types beside it and the tagline fades up. */
export function LogoReveal({ moods, tagAt = 0.2 }: { moods: { at: number; mood: Mood }[]; tagAt?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const name = 'Hussh';
  const shown = Math.max(0, Math.min(name.length, Math.floor((t - 0.05) * CPS)));
  const tag = interpolate(t, [tagAt, tagAt + 0.3], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 34 }}>
        <Owl size={200} moods={moods} blinks={[moods[moods.length - 1].at + 0.3]} />
        <div style={{ ...font, fontWeight: 600, fontSize: 150, color: C.white, minWidth: 420 }}>{name.slice(0, shown)}</div>
      </div>
      <div style={{ ...font, fontWeight: 400, fontSize: 44, color: C.mint, marginTop: 26, opacity: tag, transform: `translateY(${(1 - tag) * 10}px)` }}>{TAGLINE}</div>
    </AbsoluteFill>
  );
}

/** The feature roll-call: a word stack centred on the owl, drifting up, outer words dimmer. */
export function WordStack() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const drift = (frame / fps) * 30;
  const row = 78;
  const above = FEATURES.slice(0, 2);
  const below = FEATURES.slice(2);
  const word = (w: string, offset: number) => (
    <div key={w} style={{ ...font, position: 'absolute', left: 0, right: 0, textAlign: 'center', top: 540 + offset * row - drift - 30, fontSize: 60, color: C.white, opacity: Math.abs(offset) > 1.6 ? 0.55 : 1 }}>
      {w}
    </div>
  );
  return (
    <AbsoluteFill style={{ background: C.green }}>
      {above.map((w, i) => word(w, -(above.length - i) - 0.6))}
      {below.map((w, i) => word(w, i + 1.6))}
      <div style={{ position: 'absolute', left: 960 - 60, top: 540 - 60 - drift + 8 }}>
        <Owl size={120} moods={[{ at: 0, mood: 'happy' }]} bob={false} />
      </div>
    </AbsoluteFill>
  );
}

/** Hussh's own profile card: name, owl avatar, tagline and link. No handle unless demo/handle.txt gives one; no counts. */
export function ProfileCard({ handle }: { handle: string | null }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const enter = interpolate(t, [0, 0.35], [0, 1], { extrapolateRight: 'clamp', easing: (x) => 1 - (1 - x) ** 3 });
  const drift = -t * 22;
  return (
    <AbsoluteFill style={{ background: C.paper, alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          width: 820, borderRadius: 36, overflow: 'hidden', background: C.white,
          boxShadow: '0 40px 100px rgba(18,20,23,0.22)', transform: `translateY(${drift + (1 - enter) * 120}px)`, opacity: enter,
        }}
      >
        <div style={{ height: 200, background: `linear-gradient(120deg, ${C.green}, ${C.mint})` }} />
        <div style={{ padding: '0 48px 44px', position: 'relative' }}>
          <div style={{ position: 'absolute', top: -84, left: 44, width: 168, height: 168, borderRadius: '50%', background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 8px #fff' }}>
            <Owl size={140} moods={[{ at: 0, mood: 'happy' }]} bob={false} />
          </div>
          <div style={{ height: 100 }} />
          <div style={{ ...font, fontWeight: 600, fontSize: 56, color: C.ink }}>Hussh</div>
          {handle && <div style={{ ...font, fontWeight: 400, fontSize: 30, color: '#5E636B', marginTop: 4 }}>{handle}</div>}
          <div style={{ ...font, fontWeight: 400, fontSize: 36, color: C.ink, marginTop: 18 }}>{TAGLINE}</div>
          <div style={{ fontFamily: MONO, fontSize: 28, color: C.green, marginTop: 18 }}>{URL_TEXT}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** The last shot: owl alone, then "Hussh" types beside it, tagline and link below; caret blinks twice, then goes. */
export function EndLine() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const name = 'Hussh';
  const start = 0.4;
  const shown = Math.max(0, Math.min(name.length, Math.floor((t - start) * CPS)));
  const tag = interpolate(t, [0.7, 1.0], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const url = interpolate(t, [1.0, 1.3], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 30 }}>
        <Owl size={180} moods={[{ at: 0, mood: 'happy' }]} enterAt={0} />
        {shown > 0 && (
          <div style={{ ...font, fontWeight: 600, fontSize: 132, color: C.white }}>
            {name.slice(0, shown)}
            <Caret t={t - start} done={name.length / CPS} hideAfter={1.1} />
          </div>
        )}
      </div>
      <div style={{ ...font, fontWeight: 400, fontSize: 46, color: C.mint, marginTop: 24, opacity: tag }}>{TAGLINE}</div>
      <div style={{ fontFamily: MONO, fontSize: 30, color: 'rgba(255,255,255,0.75)', marginTop: 20, opacity: url }}>{URL_TEXT}</div>
    </AbsoluteFill>
  );
}
