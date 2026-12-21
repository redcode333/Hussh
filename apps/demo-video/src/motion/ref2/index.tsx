// ref2 motion (MOTION-NOTES.md): dot-matrix shots around a flat centre mark, the two-line
// lockup split by a rule, a linear word ticker with faded edges, and a calm end card with
// halftone mist. Our words, colours and art only.
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { blob, Halftone } from '../../components/Halftone.tsx';
import { Owl } from '../../components/Owl.tsx';
import { TAGLINE, URL_TEXT } from '../../data/captions.ts';
import type { Mood } from '../../data/footage.ts';
import { C, MONO, TYPE } from '../../theme.ts';

const T = TYPE.ref2;
const font = { fontFamily: T.family, fontWeight: T.weight, letterSpacing: T.tracking };
const still = (mood: Mood) => [{ at: 0, mood }];

/** Six 0.2 s shots, one idea each, owl at the centre. */
export function DotShots() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const shot = Math.min(5, Math.floor(frame / (0.2 * fps)));
  const t = frame / fps;
  const centre = (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Owl size={170} moods={still('calm')} bob={false} />
    </AbsoluteFill>
  );
  if (shot === 0)
    return (
      <AbsoluteFill style={{ background: C.green }}>
        <Halftone color={C.mint} step={26} field={(x, y) => 0.18 + 0.82 * Math.max(blob(x, y, 0.2 + t * 0.4, 0.25, 0.18), blob(x, y, 0.8 - t * 0.3, 0.75, 0.16), blob(x, y, 0.75, 0.2, 0.08))} />
        {centre}
      </AbsoluteFill>
    );
  if (shot === 1)
    return (
      <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'space-between', padding: '20px 0' }}>
        {[0, 1].map((k) => (
          <svg key={k} width="1920" height="300" viewBox="0 0 1920 300">
            <text x="960" y="250" textAnchor="middle" fontFamily={T.family} fontWeight={600} fontSize={300} letterSpacing="-12" fill="none" stroke={C.mint} strokeWidth={3} strokeDasharray="2 7" strokeLinecap="round">
              Hussh Hussh
            </text>
          </svg>
        ))}
        {centre}
      </AbsoluteFill>
    );
  if (shot === 2)
    return (
      <AbsoluteFill style={{ background: C.ink }}>
        <Halftone color={C.blue} step={20} ring field={(x, y) => { const d = Math.hypot((x - 0.5) * 1.78, y - 0.5); return 0.6 * Math.max(0, Math.sin(d * 26 - t * 8)) * (d > 0.22 ? 1 : 0); }} />
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 120, fontFamily: T.family, fontSize: 260, color: C.mint, fontWeight: 400 }}>
          <span>{'{'}</span>
          <Owl size={170} moods={still('calm')} bob={false} />
          <span>{'}'}</span>
        </AbsoluteFill>
      </AbsoluteFill>
    );
  if (shot === 3) {
    const labels = ['API key', 'email', 'card number', 'phone', 'PAN', '.env'];
    return (
      <AbsoluteFill style={{ background: C.green }}>
        <svg width="1920" height="1080" style={{ position: 'absolute' }}>
          {labels.map((l, i) => {
            const y = 300 + i * 96;
            const grow = Math.min(1, Math.max(0, (t - 0.6 - i * 0.012) / 0.12));
            return <line key={l} x1="1060" y1="540" x2={1060 + (1380 - 1060) * grow} y2={540 + (y - 540) * grow} stroke={C.mint} strokeWidth={3} strokeDasharray="2 9" strokeLinecap="round" />;
          })}
          {Array.from({ length: 9 }, (_, i) => <line key={i} x1={200} y1={420 + i * 30} x2={860} y2={420 + i * 30} stroke={C.mint} strokeOpacity={0.5} strokeWidth={3} strokeDasharray="2 9" strokeLinecap="round" />)}
        </svg>
        {labels.map((l, i) => (
          <div key={l} style={{ position: 'absolute', left: 1400, top: 300 + i * 96 - 22, fontFamily: MONO, fontSize: 34, color: C.white }}>{l}</div>
        ))}
        {centre}
      </AbsoluteFill>
    );
  }
  if (shot === 4)
    return (
      <AbsoluteFill style={{ background: C.ink }}>
        <Halftone color={C.mint} step={22} field={(x, y) => { const col = Math.floor(x * 24); const h = 0.25 + 0.6 * Math.abs(Math.sin(col * 1.7 + t * 3)); return Math.abs(x - 0.5) < 0.09 ? 0 : 1 - y > 1 - h ? 0 : y > 1 - h ? 0.9 : 0; }} />
        {centre}
      </AbsoluteFill>
    );
  return (
    <AbsoluteFill style={{ background: C.green }}>
      <Halftone color={C.mint} step={24} field={(x, y) => { const d = Math.hypot((x - 0.5) * 1.78, y - 0.5); return 1 - Math.abs(d - (0.2 + (t - 1.0) * 0.8)) * 6; }} />
      {centre}
    </AbsoluteFill>
  );
}

/** Corner arrow inside a halftone circle. */
function Arrow({ corner }: { corner: 'tr' | 'bl' }) {
  const tr = corner === 'tr';
  return (
    <div style={{ position: 'absolute', [tr ? 'right' : 'left']: 40, [tr ? 'top' : 'bottom']: 40, width: 300, height: 300 }}>
      <Halftone width={300} height={300} step={14} color={C.green} ring field={(x, y) => { const d = Math.hypot(x - 0.5, y - 0.5); return d < 0.26 ? 0 : 1.1 - d * 1.6; }} />
      <svg width="300" height="300" style={{ position: 'absolute' }}>
        <path d={tr ? 'M110 190 L190 110 M130 110 L190 110 L190 170' : 'M190 110 L110 190 M110 130 L110 190 L170 190'} stroke={C.mint} strokeWidth={5} fill="none" />
      </svg>
    </div>
  );
}

/** Two lines: the first left and high, the second right and low, a rule and the owl between. */
export function Lockup({ top, bottom, accent, accentColor = C.amber, size = 150 }: { top: string; bottom: string; accent: string; accentColor?: string; size?: number }) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const drift = 1 + 0.02 * (frame / Math.max(1, durationInFrames));
  const parts = top.split(accent);
  const style = { ...font, fontSize: size, color: C.white, lineHeight: 1, whiteSpace: 'nowrap' as const };
  void fps;
  return (
    <AbsoluteFill style={{ background: C.ink, transform: `scale(${drift})` }}>
      <Arrow corner="tr" />
      <Arrow corner="bl" />
      <div style={{ ...style, position: 'absolute', left: 90, top: 150 }}>
        {parts[0]}
        <span style={{ color: accentColor }}>{accent}</span>
        {parts[1]}
      </div>
      <div style={{ position: 'absolute', left: 80, right: 80, top: 540, height: 4, display: 'flex', alignItems: 'center', gap: 40 }}>
        <div style={{ flex: 1, height: 4, background: C.green }} />
        <div style={{ marginTop: -6 }}>
          <Owl size={150} moods={still('calm')} bob={false} />
        </div>
        <div style={{ flex: 1, height: 4, background: C.green }} />
      </div>
      <div style={{ ...style, position: 'absolute', right: 90, top: 740, textAlign: 'right' }}>{bottom}</div>
    </AbsoluteFill>
  );
}

/** A vertical ticker of words scrolling linearly past the owl, faded at both ends. */
export function Ticker({ words, caption, mood = 'calm' }: { words: string[]; caption?: string; mood?: Mood }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pitch = 108;
  const y0 = (frame / fps) * 250;
  const loop = words.length * pitch;
  const rows = [];
  for (let k = -2; k < 14; k++) {
    const raw = k * pitch - (y0 % loop);
    const y = 540 + raw - 4 * pitch;
    if (y < -pitch || y > 1080 + pitch) continue;
    if (Math.abs(y - 540) < 100) continue;
    const word = words[((k % words.length) + words.length) % words.length];
    const d = Math.abs(y - 540) / 540;
    const color = d < 0.3 ? C.white : d < 0.55 ? C.mint : '#7E8A87';
    rows.push(<div key={k} style={{ ...font, position: 'absolute', left: 0, right: 0, top: y - 50, textAlign: 'center', fontSize: 92, color, opacity: Math.max(0, 1 - d * 1.15) }}>{word}</div>);
  }
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Halftone color={C.green} step={20} ring field={(x, y) => { const side = Math.abs(x - 0.5) * 2; return side < 0.42 ? 0 : (side - 0.42) * 1.6 * (0.7 + 0.3 * Math.sin(y * 9 + frame / fps * 2)); }} />
      {rows}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Owl size={150} moods={still(mood)} bob={false} />
      </AbsoluteFill>
      {caption && (
        <div style={{ ...font, position: 'absolute', left: 0, right: 0, bottom: 70, textAlign: 'center', fontSize: 62, color: C.white }}>
          <span style={{ background: C.ink, padding: '6px 26px', borderRadius: 14 }}>{caption}</span>
        </div>
      )}
    </AbsoluteFill>
  );
}

/** Green field with halftone mist; owl in the middle; name, tagline and (at the end) the link. */
export function LogoField({ moods, tagAt, url, mist = 'centre' }: { moods: { at: number; mood: Mood }[]; tagAt: number; url?: boolean; mist?: 'centre' | 'corners' }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const tag = interpolate(t, [tagAt, tagAt + 0.3], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.green }}>
      <Halftone
        color={C.mint}
        step={22}
        field={(x, y) =>
          mist === 'corners'
            ? Math.max(blob(x, y, 1.02 - t * 0.02, -0.05 + t * 0.02, 0.38), blob(x, y, -0.02 + t * 0.02, 1.05 - t * 0.02, 0.42))
            : (() => { const d = Math.hypot((x - 0.5) * 1.78, y - 0.5); return 1 - Math.abs(d - (0.28 + t * 0.35)) * 5; })()
        }
      />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Owl size={220} moods={moods} blinks={moods.length > 1 ? [moods[1].at + 0.3] : []} />
        <div style={{ ...font, fontWeight: 600, fontSize: 130, color: C.white, marginTop: 10, lineHeight: 1 }}>Hussh</div>
        <div style={{ ...font, fontWeight: 400, fontSize: 48, color: C.mint, marginTop: 22, opacity: tag }}>{TAGLINE}</div>
        {url && <div style={{ fontFamily: MONO, fontSize: 30, color: C.white, marginTop: 22, opacity: tag }}>{URL_TEXT}</div>}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
