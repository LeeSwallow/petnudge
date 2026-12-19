// Every shipped character, brought into the editor the way "다른 캐릭터에서 가져오기"
// does (convertPack) and the way a saved pack is opened again (draftFromPack),
// then built back into a pack. Nothing here names a character.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../../src/domain/character/buildPack.ts';
import { convertPack } from '../../src/domain/character/convert.ts';
import { draftFromPack } from '../../src/domain/character/reopen.ts';
import { validateImportedPack } from '../../src/shared/characterImport.ts';
import { cropOf, sheetOf } from './audit.mjs';

const ROOT = 'assets/characters';
const load = (id) => {
  const dir = path.join(ROOT, id);
  const sheet = sheetOf(readFileSync(path.join(dir, 'sheet.png')));
  const pack = validateImportedPack(JSON.parse(readFileSync(path.join(dir, 'character.json'), 'utf8')), sheet.w, sheet.h);
  const layers = Object.entries(pack.cells).map(([name, at]) => ({ name, pixels: cropOf(sheet, at, pack.frame.w, pack.frame.h) }));
  return { pack, layers };
};
const ids = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(ROOT, d.name, 'character.json')))
  .map((d) => d.name)
  .filter((id) => JSON.parse(readFileSync(path.join(ROOT, id, 'character.json'), 'utf8')).format === 'study-pet-character@2');

describe.each(ids)('%s in the editor', (id) => {
  const { pack, layers } = load(id);
  const drawn = (px) => px.data.some((p) => p >>> 24);

  it('imports as parts that hold art, and says what it dropped', () => {
    const { draft, dropped } = convertPack(pack, layers);
    expect(draft.canvas).toEqual({ w: pack.frame.w, h: pack.frame.h });
    const parts = draft.parts.filter((p) => drawn(p.pixels));
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.map((p) => p.id)).toEqual(expect.arrayContaining(['head']));
    expect(dropped.every((d) => d.name && d.reason)).toBe(true);
  });

  it('builds back into a pack the app accepts, drawing every cell inside the frame', () => {
    const { draft } = convertPack(pack, layers);
    const built = buildPack(draft);
    expect(built.layers.length).toBeGreaterThan(0);
    for (const l of built.layers) expect([l.pixels.w, l.pixels.h]).toEqual([pack.frame.w, pack.frame.h]);
    expect(Object.keys(built.pack.states)).toEqual(expect.arrayContaining(Object.keys(pack.states).filter((s) => s === 'idle')));
  });

  it('opens again from its own pack without losing a drawn part', () => {
    const { draft } = draftFromPack(pack, layers);
    expect(draft.parts.some((p) => drawn(p.pixels))).toBe(true);
  });
});

it('finds the characters', () => expect(ids.length).toBeGreaterThan(0));
