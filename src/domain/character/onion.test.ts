import { describe, expect, it } from 'vitest';
import type { Clip } from './clips';
import { blank } from './pixels';
import { onionFrames } from './onion';

const frames = (n: number): Clip => ({ frames: Array.from({ length: n }, () => ({ pixels: blank(1, 1), ms: 100, hit: {} })), loopFrom: 0 });

describe('onionFrames', () => {
  it('shows nothing before the first frame', () => {
    expect(onionFrames(frames(5), 0, { before: 2, after: 0 })).toEqual([]);
  });

  it('fades with distance, nearest first, the frames before then after', () => {
    expect(onionFrames(frames(5), 3, { before: 2, after: 1, alpha: 0.3 })).toEqual([
      { index: 2, tint: 'prev', alpha: 0.3 },
      { index: 1, tint: 'prev', alpha: 0.15 },
      { index: 4, tint: 'next', alpha: 0.3 }
    ]);
  });

  it('does not wrap around the loop and leaves out frames past the ends', () => {
    const clip = { ...frames(3), loopFrom: 1 };
    expect(onionFrames(clip, 2, { before: 3, after: 3 }).map((f) => f.index)).toEqual([1, 0]);
    expect(onionFrames(clip, 0, { before: 1, after: 3 }).map((f) => [f.index, f.tint])).toEqual([[1, 'next'], [2, 'next']]);
  });

  it('defaults to 30%', () => {
    expect(onionFrames(frames(2), 1, { before: 1, after: 0 })).toEqual([{ index: 0, tint: 'prev', alpha: 0.3 }]);
  });
});
