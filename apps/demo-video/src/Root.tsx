import { AbsoluteFill, Composition, Still } from 'remotion';
import { captionMinimums } from './data/captions.ts';
import { baseTimeline, duration, FPS, frames, snapToBeats, type Version } from './data/timeline.ts';
import generated from './generated/media.json';
import { C } from './theme.ts';
import { Video, type VideoProps } from './Video.tsx';
import { loadFont as hanken } from '@remotion/google-fonts/HankenGrotesk';
import { TYPE } from './theme.ts';

/** Written by scripts/prepare.mjs from what is in demo/. */
const media = generated as unknown as {
  recordings: Record<string, number>;
  music: Record<Version, { file: string; beats: number[]; bpm: number }> | null;
  handle: string | null;
};

const HANKEN = hanken('normal', { weights: ['500'], subsets: ['latin'] }).fontFamily;

export function timelineFor(version: Version) {
  return snapToBeats(baseTimeline(version), media.music?.[version].beats ?? [], captionMinimums(version));
}

/** The two display-font candidates for ref2, on one frame, to pick the closer one. */
function FontTest() {
  const row = (family: string, label: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 40 }}>
      <div style={{ fontFamily: family, fontWeight: 500, letterSpacing: '-0.045em', fontSize: 220, color: C.white }}>for agents · Raw</div>
      <div style={{ fontFamily: 'monospace', color: C.mint, fontSize: 28 }}>{label}</div>
    </div>
  );
  return (
    <AbsoluteFill style={{ background: '#000', justifyContent: 'center', padding: 80, gap: 40 }}>
      {row(TYPE.ref2.family, 'Instrument Sans 500')}
      {row(HANKEN, 'Hanken Grotesk 500')}
    </AbsoluteFill>
  );
}

export function Root() {
  return (
    <>
      {(['ref1', 'ref2'] as const).map((version) => {
        const timeline = timelineFor(version);
        const props: VideoProps = { version, timeline, recordings: media.recordings, music: media.music?.[version] ?? null, handle: media.handle };
        return (
          <Composition
            key={version}
            id={`hussh-demo-${version}`}
            component={Video}
            durationInFrames={frames(duration(timeline))}
            fps={FPS}
            width={1920}
            height={1080}
            defaultProps={props}
          />
        );
      })}
      <Still id="font-test" component={FontTest} width={1920} height={1080} />
    </>
  );
}
