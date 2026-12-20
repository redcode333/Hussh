import type { Glass } from './glass.ts';

export interface Size { width: number; height: number }
export interface Rect extends Size { x: number; y: number }

/** Room around the island for its shadow. */
export const MARGIN = { x: 48, top: 22, bottom: 72 };

export const windowSize = (island: Size, glass: Glass = 'none'): Size =>
  glass === 'none'
    ? { width: Math.ceil(island.width) + MARGIN.x * 2, height: Math.ceil(island.height) + MARGIN.top + MARGIN.bottom }
    : { width: Math.ceil(island.width), height: Math.ceil(island.height) };

/** Top centre of a display's work area. */
export const topCentre = (workArea: Rect, size: Size): Rect => ({
  x: workArea.x + Math.round((workArea.width - size.width) / 2),
  y: workArea.y,
  ...size,
});

/**
 * While the island morphs, the window has to hold both the old and the new size.
 * `now` is applied at once, `later` after the animation.
 */
export function planResize(from: Size, to: Size): { now: Size; later: Size | null } {
  const now = { width: Math.max(from.width, to.width), height: Math.max(from.height, to.height) };
  return { now, later: now.width === to.width && now.height === to.height ? null : to };
}

/** Whether a point on screen is over the island itself, not the room around it. */
export function overIsland(point: { x: number; y: number }, window: Rect, island: Size, glass: Glass = 'none'): boolean {
  const left = window.x + Math.round((window.width - island.width) / 2);
  const top = window.y + (glass === 'none' ? MARGIN.top : 0);
  return point.x >= left && point.x < left + island.width && point.y >= top && point.y < top + island.height;
}
