import { describe, expect, it } from 'vitest';
import { blank, hexToPixel, type Pixels } from './pixels';
import { cellCount, gridFromCounts, groundOf, placeOnCanvas, sliceSheet, suggestCanvas } from './sheet';
import type { CharacterDraft } from './parts';

const RED = hexToPixel('#ff0000');

// Every pixel a distinct opaque colour, so a copy mistake shows.
const numbered = (w: number, h: number): Pixels => {
  const px = blank(w, h);
  for (let i = 0; i < px.data.length; i++) px.data[i] = (0xff000000 | (i + 1)) >>> 0;
  return px;
};

describe('sliceSheet', () => {
  it('slices a grid', () => {
    const sheet = numbered(12, 8);
    const cells = sliceSheet(sheet, gridFromCounts(sheet, 3, 2));
    expect(cells).toHaveLength(6);
    expect(cells.every((c) => c.pixels.w === 4 && c.pixels.h === 4)).toBe(true);
    const last = cells[5];
    expect([last.col, last.row]).toEqual([2, 1]);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(last.pixels.data[y * 4 + x]).toBe(sheet.data[(4 + y) * 12 + 8 + x]);
  });

  it('stitches back to the source', () => {
    const sheet = numbered(12, 9);
    const grid = gridFromCounts(sheet, 3, 2, { x0: 1, y0: 1, gapX: 1, gapY: 1 });
    expect(grid).toMatchObject({ cellW: 3, cellH: 3 });
    const back = blank(12, 9);
    for (const c of sliceSheet(sheet, grid)) {
      const sx = grid.x0 + c.col * (grid.cellW + grid.gapX);
      const sy = grid.y0 + c.row * (grid.cellH + grid.gapY);
      for (let y = 0; y < grid.cellH; y++) for (let x = 0; x < grid.cellW; x++) back.data[(sy + y) * 12 + sx + x] = c.pixels.data[y * grid.cellW + x];
    }
    for (const c of sliceSheet(sheet, grid)) {
      const sx = grid.x0 + c.col * (grid.cellW + grid.gapX);
      const sy = grid.y0 + c.row * (grid.cellH + grid.gapY);
      for (let y = 0; y < grid.cellH; y++) for (let x = 0; x < grid.cellW; x++) expect(back.data[(sy + y) * 12 + sx + x]).toBe(sheet.data[(sy + y) * 12 + sx + x]);
    }
    expect(back.data.filter((p) => p)).toHaveLength(54);
  });

  it('drops partial cells', () => {
    const sheet = numbered(10, 8);
    expect(sliceSheet(sheet, { cellW: 4, cellH: 4, x0: 0, y0: 0, gapX: 0, gapY: 0 })).toHaveLength(4);
  });

  it('marks empty cells', () => {
    const sheet = blank(8, 4);
    sheet.data[1] = RED;
    const cells = sliceSheet(sheet, gridFromCounts(sheet, 2, 1));
    expect(cells.map((c) => c.empty)).toEqual([false, true]);
  });
});

describe('cellCount', () => {
  it('counts the cells sliceSheet would cut, without cutting', () => {
    const sheet = blank(100, 50);
    for (const grid of [
      { cellW: 10, cellH: 10, x0: 0, y0: 0, gapX: 0, gapY: 0 },
      { cellW: 30, cellH: 20, x0: 5, y0: 3, gapX: 2, gapY: 4 },
      { cellW: 1, cellH: 1, x0: 0, y0: 0, gapX: 0, gapY: 0 },
      { cellW: 200, cellH: 10, x0: 0, y0: 0, gapX: 0, gapY: 0 },
      { cellW: 10, cellH: 10, x0: 95, y0: 0, gapX: 0, gapY: 0 }
    ]) expect(cellCount(sheet, grid)).toBe(sliceSheet(sheet, grid).length);
  });
});

describe('placeOnCanvas', () => {
  it('stands on the ground', () => {
    const cell = blank(4, 4);
    for (let x = 0; x < 4; x++) cell.data[2 * 4 + x] = RED;
    const out = placeOnCanvas(cell, { w: 48, h: 48 }, 40);
    expect(out.data[39 * 48 + 22]).toBe(RED);
    expect(out.data[39 * 48 + 25]).toBe(RED);
    expect(out.data[39 * 48 + 21]).toBe(0);
    expect(out.data[39 * 48 + 26]).toBe(0);
    expect(out.data.filter((p) => p).length).toBe(4);
  });

  it('puts an empty cell with its bottom edge on the ground', () => {
    const out = placeOnCanvas(blank(4, 4), { w: 48, h: 48 }, 40);
    expect(out.data.every((p) => !p)).toBe(true);
  });
});

describe('suggestCanvas', () => {
  it('grows only what is too small, or gives up', () => {
    expect(suggestCanvas(100, 60, { w: 96, h: 112 })).toEqual({ w: 104, h: 112 });
    expect(suggestCanvas(170, 60, { w: 96, h: 112 })).toBeNull();
    expect(suggestCanvas(40, 40, { w: 96, h: 112 })).toEqual({ w: 96, h: 112 });
  });
});

describe('groundOf', () => {
  const base = { canvas: { w: 48, h: 64 }, parts: [] } as unknown as CharacterDraft;
  it('falls back to the canvas bottom', () => {
    expect(groundOf(base)).toBe(64);
  });
  it('uses the idle clip frame 0 bounds', () => {
    const pixels = blank(48, 64);
    pixels.data[50 * 48 + 3] = RED;
    const draft = { ...base, clips: { idle: { frames: [{ pixels, ms: 100, hit: {} }], loopFrom: 0 } } } as CharacterDraft;
    expect(groundOf(draft)).toBe(51);
  });
  it('prefers the lowest foot over a lower body part', () => {
    const part = (id: string, role: string, y: number) => {
      const pixels = blank(48, 64);
      pixels.data[y * 48 + 5] = RED;
      return { id, label: id, role, pixels };
    };
    const draft = { ...base, parts: [part('body', 'body', 60), part('foot', 'foot', 50)] } as unknown as CharacterDraft;
    expect(groundOf(draft)).toBe(51);
  });
});
