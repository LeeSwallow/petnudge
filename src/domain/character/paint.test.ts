import { describe, expect, it } from 'vitest';
import { fill, linePoints, moveStroke, pick, pixelPerfect, rect, renderStroke, stamp, startStroke, type Point } from './paint';
import { blank, type Pixels } from './pixels';

const RED = 0xff0000ff;
const BLUE = 0xffff0000;

// The points drawn in a picture, as [x, y], in reading order.
const drawn = (px: Pixels, color?: number): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i < px.data.length; i++) if (color === undefined ? px.data[i] : px.data[i] === color) out.push([i % px.w, Math.floor(i / px.w)]);
  return out;
};

// A w×h picture with `color` at each point.
const with_ = (w: number, h: number, points: Point[], color = BLUE) => {
  const px = blank(w, h);
  for (const [x, y] of points) px.data[y * w + x] = color;
  return px;
};

describe('linePoints', () => {
  it('steps from one end to the other, both ends in', () => {
    const line = linePoints([0, 0], [3, 1]);
    expect(line).toHaveLength(4);
    expect(line[0]).toEqual([0, 0]);
    expect(line.at(-1)).toEqual([3, 1]);
  });
  it('is one point for the same ends, and runs backwards too', () => {
    expect(linePoints([2, 2], [2, 2])).toEqual([[2, 2]]);
    expect(linePoints([0, 2], [0, 0])).toEqual([[0, 2], [0, 1], [0, 0]]);
  });
});

describe('pixelPerfect', () => {
  it('drops the corner of an L', () => {
    expect(pixelPerfect([[0, 0], [1, 0], [1, 1], [2, 1]])).toEqual([[0, 0], [1, 1], [2, 1]]);
  });
  it('keeps a straight line and a diagonal as they are', () => {
    expect(pixelPerfect([[0, 0], [1, 0], [2, 0]])).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(pixelPerfect([[0, 0], [1, 1], [2, 2]])).toEqual([[0, 0], [1, 1], [2, 2]]);
  });
});

describe('stamp', () => {
  it('puts the colour on each point, skipping those outside', () => {
    expect(drawn(stamp(blank(4, 4), [[1, 1], [9, 9], [-1, 0]], RED))).toEqual([[1, 1]]);
  });
  it('mirrors left to right about the middle', () => {
    expect(drawn(stamp(blank(8, 4), [[1, 2]], RED, { x: true }))).toEqual([[1, 2], [6, 2]]);
  });
  it('erases with colour 0', () => {
    expect(drawn(stamp(with_(3, 1, [[0, 0], [1, 0]]), [[1, 0]], 0))).toEqual([[0, 0]]);
  });
});

describe('fill', () => {
  // A 5×5 square outline with a blue dot outside it, at (6, 0).
  const RING: Point[] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [4, 1], [0, 2], [4, 2], [0, 3], [4, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4]];
  const ring = () => with_(7, 6, [...RING, [6, 0]]);

  it("'area' fills only the inside the outline closes", () => {
    const out = fill(ring(), [2, 2], RED, 'area');
    expect(drawn(out, RED)).toHaveLength(9);
    expect(drawn(out, RED).every(([x, y]) => x >= 1 && x <= 3 && y >= 1 && y <= 3)).toBe(true);
  });
  it("'area' goes 4-connected only: a diagonal gap does not leak", () => {
    const px = with_(3, 3, [[1, 0], [0, 1]]);
    expect(drawn(fill(px, [0, 0], RED, 'area'), RED)).toEqual([[0, 0]]);
  });
  it("'all' recolours the same colour everywhere, apart or not", () => {
    const out = fill(ring(), [0, 0], RED, 'all');
    expect(drawn(out, RED)).toHaveLength(RING.length + 1);
    expect(drawn(out, BLUE)).toEqual([]);
  });
  it('mirrors: the mirrored spot is filled as well', () => {
    const px = with_(8, 3, [[2, 0], [2, 1], [2, 2], [5, 0], [5, 1], [5, 2]]);
    const out = fill(px, [0, 0], RED, 'area', { x: true });
    expect(drawn(out, RED)).toEqual([[0, 0], [1, 0], [6, 0], [7, 0], [0, 1], [1, 1], [6, 1], [7, 1], [0, 2], [1, 2], [6, 2], [7, 2]]);
  });
  it('outside the picture changes nothing', () => {
    expect(drawn(fill(ring(), [9, 9], RED, 'area'), RED)).toEqual([]);
  });
});

describe('rect', () => {
  it('outlines 3×3 in 8 pixels, fills it in 9, from either corner', () => {
    expect(drawn(rect(blank(5, 5), [1, 1], [3, 3], RED, false))).toHaveLength(8);
    expect(drawn(rect(blank(5, 5), [3, 3], [1, 1], RED, true))).toHaveLength(9);
  });
});

describe('pick', () => {
  it('reads the colour at a point, 0 outside', () => {
    const px = with_(2, 2, [[1, 1]]);
    expect(pick(px, [1, 1])).toBe(BLUE);
    expect(pick(px, [0, 0])).toBe(0);
    expect(pick(px, [5, 0])).toBe(0);
  });
});

describe('the picture given', () => {
  it('is never changed: every tool answers a new one', () => {
    const px = with_(4, 4, [[0, 0], [1, 1]]);
    const before = px.data.slice();
    const outs = [stamp(px, [[2, 2]], RED, { x: true }), fill(px, [3, 3], RED, 'area'), fill(px, [0, 0], RED, 'all'), rect(px, [0, 0], [3, 3], RED, true)];
    expect(px.data).toEqual(before);
    for (const out of outs) expect(out).not.toBe(px);
  });
});

describe('stroke', () => {
  const base = blank(8, 8);
  const at = (px: Pixels, x: number, y: number) => px.data[y * px.w + x];
  const spec = { base, color: 5, perfect: true, filled: false };

  it('a pencil stroke gathers the pixels between moves and drops the corner of an L', () => {
    let s = startStroke({ ...spec, kind: 'pencil' }, [1, 1]);
    s = moveStroke(s, [2, 1]);
    s = moveStroke(s, [2, 2]);
    expect([at(renderStroke(s), 1, 1), at(renderStroke(s), 2, 1), at(renderStroke(s), 2, 2)]).toEqual([5, 0, 5]);
    expect(renderStroke({ ...s, perfect: false }).data.filter(Boolean)).toHaveLength(3);
  });
  it('a line follows the pointer from its first pixel and never leaves the old end behind', () => {
    let s = startStroke({ ...spec, kind: 'line' }, [0, 0]);
    s = moveStroke(s, [6, 0]);
    s = moveStroke(s, [0, 3]);
    expect(renderStroke(s).data.filter(Boolean)).toHaveLength(4);
    expect(at(renderStroke(s), 6, 0)).toBe(0);
  });
  it('a box is an outline or filled, from the pixel pressed', () => {
    const s = moveStroke(startStroke({ ...spec, kind: 'rect' }, [1, 1]), [3, 3]);
    expect(renderStroke(s).data.filter(Boolean)).toHaveLength(8);
    expect(renderStroke({ ...s, filled: true }).data.filter(Boolean)).toHaveLength(9);
  });
  it('leaves the picture it started from as it was, and mirrors when asked', () => {
    const s = startStroke({ ...spec, kind: 'pencil', mirror: { x: true } }, [1, 2]);
    expect(renderStroke(s).data.filter(Boolean)).toHaveLength(2);
    expect(base.data.some(Boolean)).toBe(false);
  });
  it('moving to the same pixel changes nothing', () => {
    const s = startStroke({ ...spec, kind: 'pencil' }, [1, 1]);
    expect(moveStroke(s, [1, 1])).toBe(s);
  });
});
