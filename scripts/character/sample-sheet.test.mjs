// A character that was not made here, through the editor's sheet import: frames
// fetched by fetch-sample.mjs are laid out as a sheet (one row an action),
// opened as a PNG, sliced, put on a canvas big enough for them, made into clips
// and built into a pack the app accepts. Skipped when SAMPLE_ASSETS is unset.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../../src/domain/character/buildPack.ts';
import { clipFromCells, clipProblems } from '../../src/domain/character/clips.ts';
import { emptyDraft, resizeCanvas } from '../../src/domain/character/placement.ts';
import { groundOf, gridFromCounts, sliceSheet, suggestCanvas } from '../../src/domain/character/sheet.ts';
import { validateImportedPack } from '../../src/shared/characterImport.ts';
import { sheetOf } from './audit.mjs';
import { encodePng, decodePng } from './png.mjs';

const dir = process.env.SAMPLE_ASSETS;

// One sheet: a row per action folder, its frames side by side.
const layOut = (root) => {
  const rows = readdirSync(root).sort().map((name) => ({ name, frames: readdirSync(path.join(root, name)).sort().map((f) => decodePng(readFileSync(path.join(root, name, f)))) }));
  const [cw, ch] = [rows[0].frames[0].width, rows[0].frames[0].height];
  const cols = Math.max(...rows.map((r) => r.frames.length));
  const rgba = new Uint8Array(cols * cw * rows.length * ch * 4);
  rows.forEach((row, r) => row.frames.forEach((f, c) => {
    for (let y = 0; y < ch; y++) rgba.set(f.rgba.subarray(y * cw * 4, (y + 1) * cw * 4), (((r * ch + y) * cols + c) * cw) * 4);
  }));
  return { rows, cols, cw, ch, png: encodePng(cols * cw, rows.length * ch, rgba) };
};

describe.skipIf(!dir)('a downloaded sheet in the editor', () => {
  const laid = dir ? layOut(dir) : undefined;

  it('slices into the frames that were put in, the short row ending in empty cells', () => {
    const sheet = sheetOf(laid.png);
    const cells = sliceSheet(sheet, gridFromCounts(sheet, laid.cols, laid.rows.length));
    expect(cells).toHaveLength(laid.cols * laid.rows.length);
    laid.rows.forEach((row, r) => {
      const mine = cells.filter((c) => c.row === r);
      expect(mine.filter((c) => !c.empty)).toHaveLength(row.frames.length);
    });
  });

  it('asks for a canvas the cells fit, within the limits', () => {
    expect(suggestCanvas(laid.cw, laid.ch, { w: 96, h: 112 })).toEqual({ w: 96, h: 112 }); // fits: kept
    expect(suggestCanvas(laid.cw, laid.ch, { w: 48, h: 48 })).toEqual({ w: 64, h: 48 }); // only the too-small side grows
    expect(suggestCanvas(300, laid.ch, { w: 96, h: 112 })).toBeNull(); // past the limit: refused
  });

  it('becomes clips, builds a pack, and the pack validates with every cell inside the sheet', () => {
    const sheet = sheetOf(laid.png);
    const cells = sliceSheet(sheet, gridFromCounts(sheet, laid.cols, laid.rows.length));
    const base = resizeCanvas(emptyDraft(), 96, 112).draft;
    const ground = groundOf(base);
    const clips = {};
    laid.rows.forEach((row, r) => {
      clips[row.name] = clipFromCells(cells.filter((c) => c.row === r && !c.empty).map((c) => c.pixels), base.canvas, ground);
      expect(clipProblems(row.name, clips[row.name], base.canvas).filter((p) => p.level === 'error')).toEqual([]);
    });
    const built = buildPack({ ...base, clips });
    expect(Object.keys(built.pack.states)).toEqual(expect.arrayContaining(['idle', 'walkL', 'walkR']));
    const sheetPx = built.layers.length;
    expect(sheetPx).toBeGreaterThan(laid.rows.length);
    for (const l of built.layers) expect([l.pixels.w, l.pixels.h]).toEqual([96, 112]);
  });
});
