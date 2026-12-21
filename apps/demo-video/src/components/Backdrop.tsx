import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';

/** The island's backdrop (DESIGN.md): warm paper with three soft colour blobs drifting over 16 s, a little brighter for video. */
export function Backdrop() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = (2 * Math.PI * frame) / (fps * 16);
  const blob = (color: string, x: number, y: number, r: number, phase: number) =>
    `radial-gradient(circle at ${x + 6 * Math.sin(p + phase)}% ${y + 5 * Math.cos(p * 0.8 + phase)}%, ${color} 0%, ${color}00 ${r}%)`;
  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#E9E8E4',
        backgroundImage: [blob('#8FD6BF', 18, 28, 42, 0), blob('#F7BE80', 82, 22, 38, 2), blob('#9DBCF5', 62, 86, 46, 4)].join(','),
      }}
    />
  );
}
