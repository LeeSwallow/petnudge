import { describe, expect, it } from 'vitest';
import { autoHit, clipFromCells, clipProblems, DEFAULT_MS, dragBox, duplicateFrame, frameAt, HIT_COLORS, hitToAll, isHitName, moveFrame, removeFrame, setFrameMs, setHit, setLoopFrom, type Clip, type ClipFrame } from './clips';
import { blank, hexToPixel, type Pixels } from './pixels';

const rectOn = (w: number, h: number, [x0, y0, x1, y1]: [number, number, number, number]): Pixels => {
  const px = blank(w, h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.data[y * w + x] = hexToPixel('#336699');
  return px;
};

describe('autoHit', () => {
  it('splits the outline 40/30/30 into head, chest and belly', () => {
    expect(autoHit(rectOn(8, 10, [1, 0, 7, 10]))).toEqual({ head: [[1, 0, 7, 4]], chest: [[1, 4, 7, 7]], belly: [[1, 7, 7, 10]] });
  });

  it('rounds the head and chest down, the belly takes the rest', () => {
    // 7 rows: head floor(2.8) = 2, chest floor(2.1) = 2, belly 3
    expect(autoHit(rectOn(8, 10, [1, 0, 7, 7]))).toEqual({ head: [[1, 0, 7, 2]], chest: [[1, 2, 7, 4]], belly: [[1, 4, 7, 7]] });
    // 30 rows: whole numbers, not 30 * 0.3 = 8.999…
    expect(autoHit(rectOn(8, 40, [0, 5, 8, 35]))).toEqual({ head: [[0, 5, 8, 17]], chest: [[0, 17, 8, 26]], belly: [[0, 26, 8, 35]] });
  });

  it('gives nothing for an empty picture', () => {
    expect(autoHit(blank(8, 10))).toEqual({});
  });

  it('keeps a head on a one-pixel-high picture and drops empty boxes', () => {
    expect(autoHit(rectOn(8, 10, [2, 5, 4, 6]))).toEqual({ head: [[2, 5, 4, 6]] });
  });
});

describe('clipProblems', () => {
  const canvas = { w: 48, h: 48 };
  const frame = (extra: Partial<ClipFrame> = {}): ClipFrame => ({ pixels: rectOn(48, 48, [10, 10, 20, 20]), ms: DEFAULT_MS, hit: { head: [[10, 10, 20, 14]] }, ...extra });
  const clip = (extra: Partial<Clip> = {}): Clip => ({ frames: [frame(), frame()], loopFrom: 0, ...extra });
  const codes = (c: Clip) => clipProblems('patted', c, canvas).map((p) => p.code);

  it('passes a good clip', () => {
    expect(codes(clip())).toEqual([]);
    expect(codes(clip({ loopFrom: 1 }))).toEqual([]);
  });

  it('refuses a clip without frames', () => {
    expect(codes(clip({ frames: [] }))).toEqual(['clip']);
  });

  it('refuses a frame of another size', () => {
    expect(codes(clip({ frames: [frame(), frame({ pixels: rectOn(40, 48, [0, 0, 4, 4]) })] }))).toEqual(['clip']);
  });

  it('refuses a frame time out of range', () => {
    expect(codes(clip({ frames: [frame({ ms: 10 }), frame()] }))).toEqual(['clip']);
  });

  it('refuses a loop that starts past the last frame', () => {
    expect(codes(clip({ loopFrom: 2 }))).toEqual(['clip']);
  });

  it('refuses a hit box outside the frame', () => {
    expect(codes(clip({ frames: [frame({ hit: { head: [[40, 0, 50, 4]] } }), frame()] }))).toEqual(['clip']);
  });

  it('refuses an unknown action', () => {
    expect(clipProblems('dance', clip(), canvas).map((p) => p.code)).toEqual(['clip']);
  });
});

describe('clip editing', () => {
  const canvas = { w: 48, h: 48 };
  // Frame i is told apart by its time: 100 + i.
  const clip = (n: number, loopFrom = 0): Clip => ({
    frames: Array.from({ length: n }, (_, i) => ({ pixels: rectOn(48, 48, [i, 0, i + 1, 1]), ms: 100 + i, hit: { head: [[i, 0, i + 1, 1]] } })),
    loopFrom
  });
  const order = (c: Clip) => c.frames.map((f) => f.ms - 100);

  it('clipFromCells stands each cell on the ground with its own touch boxes, looping from the start', () => {
    const cell = rectOn(4, 4, [0, 0, 4, 3]);
    const made = clipFromCells([cell, cell], canvas, 40);
    expect(made.loopFrom).toBe(0);
    expect(made.frames.map((f) => [f.pixels.w, f.pixels.h, f.ms])).toEqual([[48, 48, DEFAULT_MS], [48, 48, DEFAULT_MS]]);
    expect(made.frames[0].hit).toEqual(autoHit(made.frames[0].pixels));
    expect(made.frames[0].hit.head?.[0]).toEqual([22, 37, 26, 38]);
    expect(clipFromCells([cell], canvas, 40, 200).frames[0].ms).toBe(200);
  });

  it('moveFrame takes a frame out and puts it at the new place', () => {
    expect(order(moveFrame(clip(4), 0, 2))).toEqual([1, 2, 0, 3]);
    expect(order(moveFrame(clip(4), 3, 0))).toEqual([3, 0, 1, 2]);
    const c = clip(3);
    expect(moveFrame(c, 1, 1)).toBe(c);
  });

  it('duplicateFrame puts a copy right after, touch boxes too (not shared)', () => {
    const c = clip(3);
    const twice = duplicateFrame(c, 1);
    expect(order(twice)).toEqual([0, 1, 1, 2]);
    expect(twice.frames[2].hit).toEqual(c.frames[1].hit);
    expect(twice.frames[2].hit).not.toBe(c.frames[1].hit);
    expect(twice.frames[2].hit.head).not.toBe(c.frames[1].hit.head);
  });

  it('removeFrame keeps the loop start on the same frame and within range', () => {
    expect(removeFrame(clip(4, 2), 0)).toMatchObject({ loopFrom: 1 });
    expect(order(removeFrame(clip(4, 2), 0))).toEqual([1, 2, 3]);
    expect(removeFrame(clip(4, 3), 3).loopFrom).toBe(2);
    expect(removeFrame(clip(4, 1), 2).loopFrom).toBe(1);
    expect(removeFrame(clip(1), 0)).toEqual({ frames: [], loopFrom: 0 });
  });

  it('setFrameMs sets one frame or all, clamped to the limits in whole ms', () => {
    expect(setFrameMs(clip(3), 'all', 10).frames.map((f) => f.ms)).toEqual([20, 20, 20]);
    expect(setFrameMs(clip(3), 1, 9000).frames.map((f) => f.ms)).toEqual([100, 5000, 102]);
    expect(setFrameMs(clip(2), 0, 150.6).frames[0].ms).toBe(151);
  });

  it('setLoopFrom stays on a frame', () => {
    expect(setLoopFrom(clip(3), 2).loopFrom).toBe(2);
    expect(setLoopFrom(clip(3), 7).loopFrom).toBe(2);
    expect(setLoopFrom(clip(3), -1).loopFrom).toBe(0);
  });

  it('keeps the walk facing', () => {
    const walk = { ...clip(2), facing: 'left' as const };
    expect(duplicateFrame(walk, 0).facing).toBe('left');
    expect(removeFrame(walk, 0).facing).toBe('left');
  });
});

describe('touch boxes', () => {
  const canvas = { w: 20, h: 10 };
  const clip = (n: number): Clip => ({
    frames: Array.from({ length: n }, (_, i) => ({ pixels: rectOn(20, 10, [i, 0, i + 1, 1]), ms: 100, hit: { head: [[i, 0, i + 2, 2]] } })),
    loopFrom: 0
  });

  it('dragBox moves the whole box, kept inside the canvas', () => {
    expect(dragBox([2, 2, 6, 5], 'move', 3, 1, canvas)).toEqual([5, 3, 9, 6]);
    expect(dragBox([2, 2, 6, 5], 'move', -9, -9, canvas)).toEqual([0, 0, 4, 3]);
    expect(dragBox([2, 2, 6, 5], 'move', 99, 99, canvas)).toEqual([16, 7, 20, 10]);
  });

  it('dragBox moves one corner, never past the canvas nor the other side (at least 1×1)', () => {
    expect(dragBox([2, 2, 6, 5], 'se', 2, 3, canvas)).toEqual([2, 2, 8, 8]);
    expect(dragBox([2, 2, 6, 5], 'se', -10, -10, canvas)).toEqual([2, 2, 3, 3]);
    expect(dragBox([2, 2, 6, 5], 'se', 99, 99, canvas)).toEqual([2, 2, 20, 10]);
    expect(dragBox([2, 2, 6, 5], 'nw', -5, -5, canvas)).toEqual([0, 0, 6, 5]);
    expect(dragBox([2, 2, 6, 5], 'nw', 10, 10, canvas)).toEqual([5, 4, 6, 5]);
    expect(dragBox([2, 2, 6, 5], 'ne', 1, -1, canvas)).toEqual([2, 1, 7, 5]);
    expect(dragBox([2, 2, 6, 5], 'sw', -1, 1, canvas)).toEqual([1, 2, 6, 6]);
  });

  it('setHit sets one area of one frame, [] takes the area out; the rest is left alone', () => {
    const c = clip(2);
    const set = setHit(c, 1, 'chest', [[0, 0, 3, 3]]);
    expect(set.frames[1].hit).toEqual({ head: [[1, 0, 3, 2]], chest: [[0, 0, 3, 3]] });
    expect(set.frames[0]).toBe(c.frames[0]);
    expect(c.frames[1].hit).toEqual({ head: [[1, 0, 3, 2]] });
    expect(setHit(c, 0, 'head', []).frames[0].hit).toEqual({});
    expect(setHit(c, 5, 'head', [])).toBe(c);
  });

  it('hitToAll puts frame i\'s boxes on every frame, each its own copy', () => {
    const all = hitToAll(clip(3), 1);
    expect(all.frames.map((f) => f.hit)).toEqual([0, 1, 2].map(() => ({ head: [[1, 0, 3, 2]] })));
    expect(all.frames[0].hit.head).not.toBe(all.frames[2].hit.head);
    expect(all.frames[0].hit.head[0]).not.toBe(all.frames[2].hit.head[0]);
    expect(all.frames.map((f) => f.pixels)).toEqual(clip(3).frames.map((f) => f.pixels));
  });

  it('names areas head, chest, belly or a short camelCase name, each built-in with its own colour', () => {
    expect(['head', 'tail', 'leftEar2'].map(isHitName)).toEqual([true, true, true]);
    expect(['', 'Tail', '2ear', 'left-ear', 'a'.repeat(17)].map(isHitName)).toEqual([false, false, false, false, false]);
    expect(new Set(Object.values(HIT_COLORS)).size).toBe(3);
  });
});

describe('frameAt', () => {
  const clip = (ms: number[], loopFrom: number): Clip => ({ frames: ms.map((t) => ({ pixels: blank(1, 1), ms: t, hit: {} })), loopFrom });

  it('plays the start once, then repeats the loop', () => {
    const c = clip([100, 100, 100], 1);
    expect([0, 150, 250, 350].map((t) => frameAt(c, t))).toEqual([0, 1, 2, 1]);
  });

  it('repeats the whole clip when it all loops, and starts at 0 before time 0', () => {
    const c = clip([100, 50], 0);
    expect([-10, 99, 100, 149, 150, 260].map((t) => frameAt(c, t))).toEqual([0, 0, 1, 1, 0, 1]);
  });

  it('answers 0 for a clip without frames', () => {
    expect(frameAt(clip([], 0), 500)).toBe(0);
  });
});
