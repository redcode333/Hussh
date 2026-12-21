import { useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * A field of dots whose size follows `field(x, y, t)` (0 to 1, x and y in 0..1). The dot-matrix
 * look of the ref2 version (MOTION-NOTES.md); the shapes and colours are ours.
 */
export function Halftone({
  field,
  color,
  step = 22,
  width = 1920,
  height = 1080,
  ring = false,
}: {
  field: (x: number, y: number, t: number) => number;
  color: string;
  step?: number;
  width?: number;
  height?: number;
  /** Hollow dots where the field is weak, as in the reference's halftone edges. */
  ring?: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const dots = [];
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      const v = Math.max(0, Math.min(1, field(x / width, y / height, t)));
      if (v < 0.06) continue;
      const r = (step / 2) * 0.86 * Math.sqrt(v);
      dots.push(
        ring && v < 0.35 ? (
          <circle key={`${x},${y}`} cx={x} cy={y} r={Math.max(r, 2.2)} fill="none" stroke={color} strokeWidth={1.2} />
        ) : (
          <circle key={`${x},${y}`} cx={x} cy={y} r={r} fill={color} />
        ),
      );
    }
  }
  return (
    <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }}>
      {dots}
    </svg>
  );
}

/** Soft blob of value 1 at (cx, cy) falling to 0 at radius r. */
export const blob = (x: number, y: number, cx: number, cy: number, r: number) => {
  const d = Math.hypot((x - cx) * 1.78, y - cy) / r;
  return d >= 1 ? 0 : (1 - d * d) ** 1.5;
};
