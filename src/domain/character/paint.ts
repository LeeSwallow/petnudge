import type { Pixels } from './pixels';

// The pixel tools that touch up a frame (#26), after Pixelorama and Piskel
// (their behaviour only). Each answers a new picture and leaves the one given
// as it was. A colour is a pixel (0xAABBGGRR); 0 erases. Points outside the
// picture are skipped. `mirror.x` draws the same again mirrored about the
// middle of the picture: x' = w - 1 - x.

export type Point = [number, number];
export type Mirror = { x?: boolean };

// Bresenham: every pixel from one end to the other, both ends in.
export const linePoints = ([x0, y0]: Point, [x1, y1]: Point): Point[] => {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  const out: Point[] = [];
  let [x, y, err] = [x0, y0, dx + dy];
  for (;;) {
    out.push([x, y]);
    if (x === x1 && y === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
};

// A 1px line without the corner of an L: front to back, a point is dropped
// when the last kept point and the next one are one diagonal step apart.
export const pixelPerfect = (points: Point[]): Point[] => {
  if (points.length < 3) return [...points];
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [lx, ly] = out[out.length - 1];
    const [nx, ny] = points[i + 1];
    if (Math.abs(nx - lx) === 1 && Math.abs(ny - ly) === 1) continue;
    out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
};

const copy = (px: Pixels): Pixels => ({ w: px.w, h: px.h, data: px.data.slice() });
const inside = (px: Pixels, [x, y]: Point) => x >= 0 && y >= 0 && x < px.w && y < px.h;
const mirrored = (px: Pixels, [x, y]: Point): Point => [px.w - 1 - x, y];

export const stamp = (px: Pixels, points: Point[], color: number, mirror?: Mirror): Pixels => {
  const out = copy(px);
  for (const p of points) {
    for (const [x, y] of mirror?.x ? [p, mirrored(px, p)] : [p]) if (inside(px, [x, y])) out.data[y * px.w + x] = color;
  }
  return out;
};

// Fills in place: 'area' the 4-connected pixels of the colour at `at`, 'all' every pixel of it.
const fillInto = (out: Pixels, [x, y]: Point, color: number, mode: 'area' | 'all') => {
  if (!inside(out, [x, y])) return;
  const { w, data } = out;
  const from = data[y * w + x];
  if (from === color) return;
  if (mode === 'all') {
    for (let i = 0; i < data.length; i++) if (data[i] === from) data[i] = color;
    return;
  }
  const stack = [y * w + x];
  while (stack.length) {
    const i = stack.pop()!;
    if (data[i] !== from) continue;
    data[i] = color;
    const cx = i % w;
    if (cx > 0) stack.push(i - 1);
    if (cx < w - 1) stack.push(i + 1);
    if (i >= w) stack.push(i - w);
    if (i + w < data.length) stack.push(i + w);
  }
};

export const fill = (px: Pixels, at: Point, color: number, mode: 'area' | 'all', mirror?: Mirror): Pixels => {
  const out = copy(px);
  fillInto(out, at, color, mode);
  if (mirror?.x) fillInto(out, mirrored(px, at), color, mode);
  return out;
};

// The box between two corners (either way round), its outline or filled.
export const rect = (px: Pixels, [ax, ay]: Point, [bx, by]: Point, color: number, filled: boolean, mirror?: Mirror): Pixels => {
  const [x0, x1, y0, y1] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)];
  const points: Point[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) if (filled || x === x0 || x === x1 || y === y0 || y === y1) points.push([x, y]);
  }
  return stamp(px, points, color, mirror);
};

export const pick = (px: Pixels, at: Point): number => (inside(px, at) ? px.data[at[1] * px.w + at[0]] : 0);

// ---------- a stroke ----------
// What the pointer has done so far, as the picture it makes over the frame as
// it was when the stroke began: the canvas keeps no pixels of its own between
// moves, so a corner taken back leaves nothing behind.
export type StrokeKind = 'pencil' | 'eraser' | 'line' | 'rect';
export type Stroke = {
  kind: StrokeKind;
  base: Pixels;
  color: number; // 0 erases
  mirror?: Mirror;
  perfect: boolean; // pencil and eraser: no L corners
  filled: boolean; // rect: filled, not an outline
  points: Point[]; // the pixels passed (pencil, eraser) or the pixel pressed (line, rect: the first)
  to: Point; // where the pointer is now
};

export const startStroke = (s: Omit<Stroke, 'points' | 'to'>, at: Point): Stroke => ({ ...s, points: [at], to: at });

// The pointer moved to `at`: a freehand stroke gathers the pixels between, a line or box just moves its end.
export const moveStroke = (s: Stroke, at: Point): Stroke => {
  if (at[0] === s.to[0] && at[1] === s.to[1]) return s;
  const freehand = s.kind === 'pencil' || s.kind === 'eraser';
  return { ...s, points: freehand ? [...s.points, ...linePoints(s.to, at).slice(1)] : s.points, to: at };
};

export const renderStroke = (s: Stroke): Pixels => {
  if (s.kind === 'line') return stamp(s.base, linePoints(s.points[0], s.to), s.color, s.mirror);
  if (s.kind === 'rect') return rect(s.base, s.points[0], s.to, s.color, s.filled, s.mirror);
  return stamp(s.base, s.perfect ? pixelPerfect(s.points) : s.points, s.color, s.mirror);
};
