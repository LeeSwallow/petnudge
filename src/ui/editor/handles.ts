import type { Box } from '../../domain/character/pack';
import type { BoxHandle } from '../../domain/character/clips';

// The corner handles of a touch box on the frame canvas, in screen pixels.

export const HANDLE = 6;
// A press this close outside a handle still takes it.
export const REACH = 2;
// A box needs this much to keep a middle (HANDLE wide, past both handles' reach) to move it by.
const MIN_SIDE = 3 * HANDLE + 2 * REACH;

export type Handle = [Exclude<BoxHandle, 'move'>, number, number];

// The handles sit inside the corners, so a box on the canvas edge keeps them.
// None on a box too small to leave a middle.
export const handlesOf = ([x0, y0, x1, y1]: Box, zoom: number): Handle[] => {
  const [x, y, w, h] = [x0 * zoom, y0 * zoom, (x1 - x0) * zoom, (y1 - y0) * zoom];
  if (Math.min(w, h) < MIN_SIDE) return [];
  return [['nw', x, y], ['ne', x + w - HANDLE, y], ['sw', x, y + h - HANDLE], ['se', x + w - HANDLE, y + h - HANDLE]];
};

export const onHandle = ([hx, hy]: [number, number], sx: number, sy: number) => sx >= hx - REACH && sx < hx + HANDLE + REACH && sy >= hy - REACH && sy < hy + HANDLE + REACH;
