import { describe, expect, it } from 'vitest';
import { autoHit, clipProblems, DEFAULT_MS, type Clip, type ClipFrame } from './clips';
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
