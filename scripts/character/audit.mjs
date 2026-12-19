// Audits a built character (character.json + sheet.png) as it ships, without
// its source art. Each check is one small function of the same context and
// answers { errors, warnings }; `auditCharacter` runs them all, so a new rule
// is one more entry in CHECKS and nothing here names a character.
//
//   ctx = { pack, sheet: { w, h, data: Uint32Array }, pictures: Map<cell, Pixels> }
import { validateImportedPack } from '../../src/shared/characterImport.ts';
import { checkPack, checkPixels } from './check.mjs';
import { decodePng } from './png.mjs';

const opaque = (p) => p >>> 24 !== 0;
const none = () => ({ errors: [], warnings: [] });

export const cropOf = (sheet, [x, y], w, h) => {
  const data = new Uint32Array(w * h);
  for (let row = 0; row < h; row++) data.set(sheet.data.subarray((y + row) * sheet.w + x, (y + row) * sheet.w + x + w), row * w);
  return { w, h, data };
};

export const sheetOf = (png) => {
  const { width, height, rgba } = decodePng(png);
  return { w: width, h: height, data: new Uint32Array(rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.length)) };
};

const cellNames = (pack) => Object.keys(pack.cells);

// Every cell is as big as the frame and inside the sheet (the schema checks
// the corner; this also catches a sheet that is smaller than its cells need).
const cellsFit = ({ pack, sheet }) => {
  const { w, h } = pack.frame;
  const errors = cellNames(pack).filter((n) => {
    const [x, y] = pack.cells[n];
    return x + w > sheet.w || y + h > sheet.h;
  }).map((n) => `셀 ${n}이 시트(${sheet.w}×${sheet.h}) 밖에 있어요`);
  return { errors, warnings: [] };
};

// Pixel art has hard edges: a half-transparent pixel is a blur from scaling.
const hardEdges = ({ pictures }) => {
  const warnings = [];
  for (const [name, px] of pictures) {
    const soft = px.data.filter((p) => opaque(p) && p >>> 24 !== 0xff).length;
    if (soft) warnings.push(`셀 ${name}: 반투명 픽셀 ${soft}개 (도트가 번졌는지 확인해주세요)`);
  }
  return { errors: [], warnings };
};

// Art on the sheet that no cell owns is never drawn.
const strayArt = ({ pack, sheet }) => {
  const { w, h } = pack.frame;
  const owned = new Uint8Array(sheet.w * sheet.h);
  for (const [x, y] of Object.values(pack.cells)) {
    for (let row = y; row < Math.min(sheet.h, y + h); row++) owned.fill(1, row * sheet.w + x, row * sheet.w + Math.min(sheet.w, x + w));
  }
  const stray = sheet.data.reduce((n, p, i) => n + (opaque(p) && !owned[i] ? 1 : 0), 0);
  return { errors: [], warnings: stray ? [`어느 셀에도 속하지 않는 픽셀 ${stray}개가 시트에 있어요`] : [] };
};

const packVsCells = ({ pack }) => checkPack(pack, pack.cells);
const packPixels = ({ pack, pictures }) => checkPixels(pack, pictures);

export const CHECKS = { cellsFit, hardEdges, strayArt, packVsCells, packPixels };

// → { id, errors, warnings } for one character's character.json text and sheet.png bytes.
export const auditCharacter = (json, png) => {
  const out = { id: undefined, errors: [], warnings: [] };
  let sheet;
  try {
    sheet = sheetOf(png);
  } catch (error) {
    return { ...out, errors: [`sheet.png를 읽지 못했어요: ${error.message}`] };
  }
  let pack;
  try {
    pack = validateImportedPack(JSON.parse(json), sheet.w, sheet.h);
  } catch (error) {
    return { ...out, errors: [`character.json이 올바르지 않아요: ${error.message}`] };
  }
  out.id = pack.id;
  const { w, h } = pack.frame;
  const pictures = new Map(Object.entries(pack.cells).map(([name, at]) => [name, cropOf(sheet, at, w, h)]));
  for (const [name, check] of Object.entries(CHECKS)) {
    let result = none();
    try {
      result = check({ pack, sheet, pictures });
    } catch (error) {
      result = { errors: [`검사 ${name}이 실패했어요: ${error.message}`], warnings: [] };
    }
    out.errors.push(...result.errors);
    out.warnings.push(...result.warnings);
  }
  return out;
};
