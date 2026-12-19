import { describe, expect, it } from 'vitest';
import { HANDLE, handlesOf, onHandle } from './handles';

describe('box handles', () => {
  it('sit inside the four corners', () => {
    expect(handlesOf([2, 4, 34, 23], 4).map(([h, x, y]) => [h, x, y])).toEqual([['nw', 8, 16], ['ne', 136 - HANDLE, 16], ['sw', 8, 92 - HANDLE], ['se', 136 - HANDLE, 92 - HANDLE]]);
  });
  it('are left out of a box too small to keep a middle', () => {
    expect(handlesOf([0, 0, 32, 19], 1)).toEqual([]);
    expect(handlesOf([0, 0, 32, 19], 2)).not.toEqual([]);
  });
  it('take a press a little outside, not further', () => {
    expect(onHandle([10, 10], 8, 8)).toBe(true);
    expect(onHandle([10, 10], 7, 8)).toBe(false);
  });
});
