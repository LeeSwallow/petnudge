import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditCharacter, CHECKS, cropOf } from './audit.mjs';
import { encodePng } from './png.mjs';

const ROOT = 'assets/characters';

// Every shipped @2 pack, whatever it is called.
const shipped = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(path.join(ROOT, d.name, 'character.json')))
  .map((d) => d.name)
  .filter((id) => JSON.parse(readFileSync(path.join(ROOT, id, 'character.json'), 'utf8')).format === 'study-pet-character@2');

describe('shipped characters', () => {
  it('finds the packs', () => expect(shipped.length).toBeGreaterThan(0));

  for (const id of shipped) {
    it(`${id}: character.json and sheet.png agree and pass every check`, () => {
      const dir = path.join(ROOT, id);
      const result = auditCharacter(readFileSync(path.join(dir, 'character.json'), 'utf8'), readFileSync(path.join(dir, 'sheet.png')));
      expect(result.id).toBe(id);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
    });
  }
});

// The checks themselves, on tiny synthetic packs.
const pack = (cells, frame = { w: 2, h: 2 }) => ({ frame, cells, layers: [], states: {} });
const sheetOf = (w, h, paint) => {
  const data = new Uint32Array(w * h);
  for (const [x, y, p] of paint) data[y * w + x] = p;
  return { w, h, data };
};
const run = (name, p, sheet) => CHECKS[name]({ pack: p, sheet, pictures: new Map(Object.entries(p.cells).map(([n, at]) => [n, cropOf(sheet, at, p.frame.w, p.frame.h)])) });

describe('audit checks', () => {
  it('cellsFit: a cell past the sheet edge is an error', () => {
    expect(run('cellsFit', pack({ a: [0, 0], b: [3, 0] }), sheetOf(4, 2, [])).errors).toEqual(['셀 b이 시트(4×2) 밖에 있어요']);
    expect(run('cellsFit', pack({ a: [2, 0] }), sheetOf(4, 2, [])).errors).toEqual([]);
  });
  it('hardEdges: warns on half-transparent pixels only', () => {
    const solid = 0xff0000ff;
    expect(run('hardEdges', pack({ a: [0, 0] }), sheetOf(2, 2, [[0, 0, solid]])).warnings).toEqual([]);
    expect(run('hardEdges', pack({ a: [0, 0] }), sheetOf(2, 2, [[0, 0, 0x800000ff]])).warnings).toEqual(['셀 a: 반투명 픽셀 1개 (도트가 번졌는지 확인해주세요)']);
  });
  it('strayArt: counts pixels outside every cell', () => {
    const p = pack({ a: [0, 0] });
    expect(run('strayArt', p, sheetOf(4, 2, [[1, 1, 0xff0000ff]])).warnings).toEqual([]);
    expect(run('strayArt', p, sheetOf(4, 2, [[3, 1, 0xff0000ff]])).warnings).toEqual(['어느 셀에도 속하지 않는 픽셀 1개가 시트에 있어요']);
  });
  it('a sheet that is not a PNG, or a pack that is not valid, is reported, not thrown', () => {
    expect(auditCharacter('{}', Buffer.from('nope')).errors[0]).toMatch(/sheet\.png/);
    expect(auditCharacter('{}', encodePng(1, 1, new Uint8Array(4))).errors[0]).toMatch(/character\.json/);
  });
});
