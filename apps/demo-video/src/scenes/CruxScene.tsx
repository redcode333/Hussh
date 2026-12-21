import { AbsoluteFill, Easing, interpolate, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { Backdrop } from '../components/Backdrop.tsx';
import { Footage } from '../components/Footage.tsx';
import { Owl } from '../components/Owl.tsx';
import { CRUX_CAPTIONS } from '../data/captions.ts';
import type { Plan } from '../data/footage.ts';
import type { Version } from '../data/timeline.ts';
import { C, TYPE } from '../theme.ts';

/** How long the opening caption card holds before the footage comes in. */
export const CARD = 0.6;
const FOOTAGE_W = 1640;

/**
 * One crux scene: a caption card, then the real footage rises in while the caption settles
 * into a bar under it, with the owl showing the scene's mood.
 */
export function CruxScene({ id, plan, seconds, version }: { id: string; plan: Plan; seconds: number; version: Version }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const type = TYPE[version];
  const lines = CRUX_CAPTIONS.filter((c) => c.segment === id);
  const line = [...lines].reverse().find((c) => c.at <= t) ?? lines[0];
  const lineFade = line.at > 0 ? interpolate(t, [line.at, line.at + 0.3], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;

  const ease = Easing.bezier(0.22, 1, 0.36, 1);
  const settle = interpolate(t, [CARD - 0.05, CARD + 0.4], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  const cardIn = interpolate(t, [0, 0.22], [0, 1], { extrapolateRight: 'clamp', easing: ease });
  const rise = interpolate(t, [CARD, CARD + 0.5], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });

  const captionTop = interpolate(settle, [0, 1], [540, 990]);
  const fontSize = interpolate(settle, [0, 1], [76, 44]);
  const owlSize = interpolate(settle, [0, 1], [132, 82]);
  const moods = plan.moods.map((m) => ({ at: m.at + CARD, mood: m.mood }));

  return (
    <AbsoluteFill>
      <Backdrop />
      <Sequence from={Math.round(CARD * fps)} layout="none">
        <div
          style={{
            position: 'absolute', left: (1920 - FOOTAGE_W) / 2, top: 34,
            opacity: rise, transform: `translateY(${(1 - rise) * 80}px) scale(${0.95 + 0.05 * rise})`, transformOrigin: '50% 0%',
          }}
        >
          <Footage plan={plan} width={FOOTAGE_W} seconds={seconds - CARD} />
        </div>
      </Sequence>
      <div
        style={{
          position: 'absolute', left: 0, right: 0, top: captionTop, transform: 'translateY(-50%)',
          display: 'flex', justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: 22 - 6 * settle,
            padding: `${10 * settle}px ${34 * settle}px ${10 * settle}px ${14 * settle}px`,
            borderRadius: 999,
            background: `rgba(18,20,23,${0.9 * settle})`,
            boxShadow: settle > 0 ? `0 14px 40px rgba(18,20,23,${0.25 * settle})` : undefined,
            opacity: cardIn,
            transform: `translateY(${(1 - cardIn) * 24}px)`,
          }}
        >
          <Owl size={owlSize} moods={moods} />
          <div
            style={{
              fontFamily: type.family, fontWeight: type.weight, letterSpacing: type.tracking, fontSize,
              color: settle > 0.5 ? C.white : C.ink, whiteSpace: 'nowrap', opacity: lineFade,
            }}
          >
            <Highlight text={line.text} />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** Placeholders such as [KEY_1] and .env in mint, the way the app shows masked values. */
function Highlight({ text }: { text: string }) {
  const parts = text.split(/(\[[A-Z_0-9]+\]|\.env)/);
  return (
    <>
      {parts.map((p, i) =>
        /^\[|^\.env$/.test(p) ? (
          <span key={i} style={{ color: C.mint, background: 'rgba(31,122,102,0.55)', borderRadius: 8, padding: '0 8px' }}>{p}</span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
