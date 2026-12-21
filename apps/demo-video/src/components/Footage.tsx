import { AbsoluteFill, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { CROP, CROP_DEFAULT, REDACT, type Plan } from '../data/footage.ts';
import { C, MONO } from '../theme.ts';

import agentGuard from '../../../../docs/screens/agent-guard.png';
import islandPill from '../../../../docs/screens/island-pill.png';

/** Real screenshots used when a hand recording is missing. */
const SCREENS: Record<string, string> = { 'agent-guard.png': agentGuard, 'island-pill.png': islandPill };

/** Source recordings are the screen above the taskbar: 1920 × 1020. */
export const SRC = { w: 1920, h: 1020 };

/** Real footage in a rounded frame with a soft shadow and a slow push-in. */
export function Footage({ plan, width, seconds }: { plan: Plan; width: number; seconds: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const height = Math.round((width * CROP_DEFAULT.h) / CROP_DEFAULT.w);
  const push = 1 + 0.04 * Math.min(1, frame / (seconds * fps));

  let inner;
  if (plan.kind === 'video') {
    inner = plan.clips.map((c, i) => {
      const crop = CROP[c.file] ?? CROP_DEFAULT;
      const scale = width / crop.w;
      return (
      <Sequence key={i} from={Math.round(c.start * fps)} durationInFrames={Math.max(1, Math.round(c.length * fps))} layout="none">
        <div style={{ position: 'absolute', left: 0, top: 0, width: SRC.w, height: SRC.h, transform: `scale(${scale}) translate(${-crop.x}px, ${-crop.y}px)`, transformOrigin: '0 0' }}>
          <OffthreadVideo
            src={staticFile(`recordings/${c.file}`)}
            trimBefore={Math.round(c.from * fps)}
            trimAfter={Math.round(c.to * fps)}
            playbackRate={c.rate}
            muted
            style={{ width: SRC.w, height: SRC.h }}
          />
          {(REDACT[c.file] ?? []).map((b, j) => (
            <div
              key={j}
              style={{
                position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: 8,
                background: 'rgba(226, 233, 230, 0.94)', backdropFilter: 'blur(18px)',
              }}
            />
          ))}
        </div>
      </Sequence>
      );
    });
  } else if (plan.kind === 'screenshot') {
    const src = SCREENS[plan.file];
    if (!src) throw new Error(`No screenshot ${plan.file}`);
    inner = (
      <AbsoluteFill style={{ background: C.paper, alignItems: 'center', justifyContent: plan.file === 'island-pill.png' ? 'flex-start' : 'center', paddingTop: 40 }}>
        <Img src={src} style={{ maxWidth: '78%', maxHeight: '78%', width: plan.file === 'island-pill.png' ? '42%' : undefined, borderRadius: 18 }} />
      </AbsoluteFill>
    );
  } else {
    inner = (
      <AbsoluteFill style={{ background: '#2A2D31', alignItems: 'center', justifyContent: 'center', color: '#F4D9A8', fontFamily: MONO, fontSize: 30, textAlign: 'center', padding: 80 }}>
        RECORDING PENDING
        <div style={{ fontSize: 22, color: '#C9CCD1', marginTop: 16 }}>{plan.note}</div>
      </AbsoluteFill>
    );
  }

  return (
    <div
      style={{
        width, height, borderRadius: 24, overflow: 'hidden', position: 'relative', background: C.paper,
        boxShadow: '0 30px 80px rgba(18,20,23,0.22), 0 4px 14px rgba(18,20,23,0.10)',
        border: '1px solid rgba(255,255,255,0.8)',
      }}
    >
      <div style={{ position: 'absolute', inset: 0, transform: `scale(${push})`, transformOrigin: '50% 30%' }}>{inner}</div>
    </div>
  );
}
