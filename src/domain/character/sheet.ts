import { bounds, blank, type Pixels } from './pixels';
import { CANVAS_LIMITS, partBox, type CharacterDraft } from './parts';

// Cutting a sprite sheet into frames (#26): the user picks a grid, each cell
// becomes a frame picture. Pure pixels; the import dialog drives it.

export type SheetGrid = { cellW: number; cellH: number; x0: number; y0: number; gapX: number; gapY: number };
export type SheetCell = { col: number; row: number; pixels: Pixels; empty: boolean };

// A grid of `cols` x `rows` cells that fills the sheet inside the margins.
export const gridFromCounts = (
  sheet: { w: number; h: number },
  cols: number,
  rows: number,
  margin: { x0?: number; y0?: number; gapX?: number; gapY?: number } = {}
): SheetGrid => {
  const { x0 = 0, y0 = 0, gapX = 0, gapY = 0 } = margin;
  return {
    cellW: Math.max(1, Math.floor((sheet.w - x0 - gapX * (cols - 1)) / cols)),
    cellH: Math.max(1, Math.floor((sheet.h - y0 - gapY * (rows - 1)) / rows)),
    x0, y0, gapX, gapY
  };
};

// How many cells sliceSheet would cut, without cutting them (a fine grid on a
// big sheet is millions of cells).
export const cellCount = (sheet: { w: number; h: number }, grid: SheetGrid): number => {
  const along = (size: number, start: number, cell: number, gap: number) => (cell < 1 || start + cell > size ? 0 : Math.floor((size - start - cell) / (cell + gap)) + 1);
  return along(sheet.w, grid.x0, grid.cellW, grid.gapX) * along(sheet.h, grid.y0, grid.cellH, grid.gapY);
};

// Row by row, col by col. A cell that does not fit whole in the sheet is dropped.
export const sliceSheet = (sheet: Pixels, grid: SheetGrid): SheetCell[] => {
  const { cellW, cellH, x0, y0, gapX, gapY } = grid;
  if (cellW < 1 || cellH < 1) return [];
  const out: SheetCell[] = [];
  for (let row = 0; y0 + row * (cellH + gapY) + cellH <= sheet.h; row++) {
    for (let col = 0; x0 + col * (cellW + gapX) + cellW <= sheet.w; col++) {
      const pixels = blank(cellW, cellH);
      const sx = x0 + col * (cellW + gapX);
      const sy = y0 + row * (cellH + gapY);
      for (let y = 0; y < cellH; y++) pixels.data.set(sheet.data.subarray((sy + y) * sheet.w + sx, (sy + y) * sheet.w + sx + cellW), y * cellW);
      out.push({ col, row, pixels, empty: !bounds(pixels) });
    }
  }
  return out;
};

// The y just below the ground row, as buildPack's feetY: the lowest drawn foot,
// else the lowest drawn part, else the first idle frame's bottom, else the canvas bottom.
export const groundOf = (draft: CharacterDraft): number => {
  const boxes = draft.parts.flatMap((part) => {
    const box = partBox(part);
    return box ? [{ role: part.role, box }] : [];
  });
  const feet = boxes.filter((b) => b.role === 'foot');
  const lowest = (feet.length ? feet : boxes).map((b) => b.box[3]);
  if (lowest.length) return Math.max(...lowest);
  const idle = draft.clips?.idle?.frames[0];
  return (idle && bounds(idle.pixels)?.[3]) || draft.canvas.h;
};

// Centres the cell sideways and puts its lowest opaque row on `ground - 1`
// (an empty cell: its bottom edge on `ground`). What falls outside is cut.
export const placeOnCanvas = (cell: Pixels, canvas: { w: number; h: number }, ground: number): Pixels => {
  const out = blank(canvas.w, canvas.h);
  const dx = Math.floor((canvas.w - cell.w) / 2);
  const dy = ground - (bounds(cell)?.[3] ?? cell.h);
  for (let y = 0; y < cell.h; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= canvas.h) continue;
    for (let x = 0; x < cell.w; x++) {
      const tx = x + dx;
      if (tx >= 0 && tx < canvas.w) out.data[ty * canvas.w + tx] = cell.data[y * cell.w + x];
    }
  }
  return out;
};

// The canvas that holds a cell: the current one when it fits, else only the
// too-small sides grown to a multiple of 8; null when that passes the limits.
export const suggestCanvas = (cellW: number, cellH: number, canvas: { w: number; h: number }): { w: number; h: number } | null => {
  const fit = (need: number, have: number, [, hi]: readonly [number, number]) => {
    if (need <= have) return have;
    const size = Math.ceil(need / CANVAS_LIMITS.step) * CANVAS_LIMITS.step;
    return size <= hi ? size : null;
  };
  const w = fit(cellW, canvas.w, CANVAS_LIMITS.w);
  const h = fit(cellH, canvas.h, CANVAS_LIMITS.h);
  return w === null || h === null ? null : { w, h };
};
