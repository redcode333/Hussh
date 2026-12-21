import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useVideoConfig } from 'remotion';
import { CAPTIONS, FEATURES } from './data/captions.ts';
import { plan } from './data/footage.ts';
import { frames, type Segment, type Version } from './data/timeline.ts';
import { EndLine, FlashBurst, LogoReveal, ProfileCard, TypedLine, WordStack } from './motion/ref1/index.tsx';
import { DotShots, LogoField, Lockup, Ticker } from './motion/ref2/index.tsx';
import { CARD, CruxScene } from './scenes/CruxScene.tsx';

export interface VideoProps {
  version: Version;
  timeline: Segment[];
  recordings: Record<string, number>;
  music: { file: string } | null;
  handle: string | null;
  [key: string]: unknown;
}

const text = (version: Version, segment: string) => CAPTIONS[version].find((c) => c.segment === segment)?.text ?? '';

function Part({ id, version, seconds, recordings, handle }: { id: string; version: Version; seconds: number; recordings: Record<string, number>; handle: string | null }) {
  if (id.startsWith('c')) return <CruxScene id={id} version={version} seconds={seconds} plan={plan(id, seconds - CARD, recordings)} />;
  switch (id) {
    case 'i1-burst':
      return <FlashBurst />;
    case 'i1-line1':
    case 'i1-line2':
    case 'o1-line':
      return <TypedLine text={text(version, id)} />;
    case 'i1-logo':
      return <LogoReveal moods={[{ at: 0, mood: 'calm' }, { at: 0.45, mood: 'alert' }]} />;
    case 'o1-stack':
      return <WordStack />;
    case 'o1-card':
      return <ProfileCard handle={handle} />;
    case 'o1-end':
      return <EndLine />;
    case 'i2-dots':
      return <DotShots />;
    case 'i2-lockup':
      return <Lockup top="People paste secrets" bottom="into AI tools every day." accent="secrets" />;
    case 'i2-ticker':
      return <Ticker words={['API keys', 'Emails', 'Card numbers', 'Codenames', 'Customer files', '.env']} caption={text(version, id)} />;
    case 'i2-logo':
      return <LogoField moods={[{ at: 0, mood: 'calm' }, { at: 0.5, mood: 'alert' }]} tagAt={0.2} />;
    case 'o2-lockup':
      return <Lockup top="Raw secrets" bottom="never leave the laptop." accent="secrets" accentColor="#A8E3D3" size={170} />;
    case 'o2-ticker':
      return <Ticker words={FEATURES} mood="happy" />;
    case 'o2-end':
      return <LogoField moods={[{ at: 0, mood: 'happy' }]} tagAt={0.3} url mist="corners" />;
    default:
      throw new Error(`No part ${id}`);
  }
}

export function Video({ version, timeline, recordings, music, handle }: VideoProps) {
  const { durationInFrames, fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: '#121417' }}>
      {timeline.map((s) => (
        <Sequence key={s.id} name={s.id} from={frames(s.start)} durationInFrames={frames(s.end) - frames(s.start)}>
          <Part id={s.id} version={version} seconds={s.end - s.start} recordings={recordings} handle={handle} />
        </Sequence>
      ))}
      {music && (
        <Audio
          src={staticFile(music.file)}
          volume={(f) => interpolate(f, [0, 6, durationInFrames - Math.round(0.8 * fps), durationInFrames], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })}
        />
      )}
    </AbsoluteFill>
  );
}
