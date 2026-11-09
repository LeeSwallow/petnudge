import { describe, expect, it } from 'vitest';
import { buildPack } from '../../domain/character/buildPack';
import { autoHit, type Clip } from '../../domain/character/clips';
import { blank, crop, hexToPixel, type Pixels } from '../../domain/character/pixels';
import { fromTemplate } from '../../domain/character/standard';
import { composeSheet } from './preview';

const W = 96;
const H = 112;
const rectOn = (x0: number, y0: number, x1: number, y1: number, color: string): Pixels => {
  const px = blank(W, H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.data[y * W + x] = hexToPixel(color);
  return px;
};
const frame = (pixels: Pixels) => ({ pixels, ms: 120, hit: autoHit(pixels) });

describe('editor preview', () => {
  it('lays every built layer on the sheet where pack.cells puts it', () => {
    const d = fromTemplate('lila');
    const art: Record<string, Pixels> = { body: rectOn(30, 40, 66, 100, '#ff0000'), head: rectOn(34, 20, 62, 48, '#ffff00') };
    const parts = d.parts.map((p) => (art[p.id] ? { ...p, pixels: art[p.id] } : p));
    const patted: Clip = { frames: [frame(rectOn(10, 20, 40, 100, '#00ff00')), frame(rectOn(20, 20, 50, 100, '#0000ff'))], loopFrom: 0 };
    const built = buildPack({ ...d, parts, clips: { patted } });
    const sheet = composeSheet(built);
    const [x, y] = built.pack.cells['pose.patted.0'];
    expect(crop(sheet, x, y, W, H).data).toEqual(patted.frames[0].pixels.data);
    for (const { name, pixels } of built.layers) {
      const [cx, cy] = built.pack.cells[name];
      expect(crop(sheet, cx, cy, W, H).data, name).toEqual(pixels.data);
    }
    expect(sheet.w).toBe(built.layers.length * W);
    expect(sheet.h).toBe(H);
  });
});
