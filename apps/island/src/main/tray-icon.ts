/** A tiny owl face drawn in code (teal disc, two white eyes), as BGRA pixels. */
export function trayBitmap(size: number): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const inside = (x: number, y: number, cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      if (!inside(px, py, 0.5, 0.5, 0.48)) continue;
      const eye = inside(px, py, 0.33, 0.42, 0.15) || inside(px, py, 0.67, 0.42, 0.15);
      pixels.set(eye ? [255, 255, 255, 255] : [0x77, 0x8c, 0x2e, 255], (y * size + x) * 4);
    }
  }
  return pixels;
}
