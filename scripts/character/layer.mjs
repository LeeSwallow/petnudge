// Small .pxo helpers for bringing outside pixel art into a character.
//
// usage:
//   node scripts/character/layer.mjs palette <id>
//       prints the character's colours (most used first) as hex,hex,... for
//       `spritefusion-pixel-snapper --palette`
//   node scripts/character/layer.mjs put <id> <layer> <png> [--at x,y]
//       replaces one layer's pixels with an 8-bit RGBA PNG, placed at x,y
//       (default 0,0) on an empty canvas. Other layers are left as they are.
//   node scripts/character/layer.mjs get <id> <layer> <png>
//       writes one layer as a canvas-sized RGBA PNG
// Only .pxo sources; the character's pack `source` (or <id>.pxo) is used.
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { readPxo, writePxo } from './pxo.mjs';

const fail = (message) => {
  console.error(`✗ ${message}`);
  process.exit(1);
};

const sourceOf = (id) => {
  const dir = path.resolve('assets/characters', id);
  const packFile = path.join(dir, `${id}.pack.json`);
  const pack = existsSync(packFile) ? JSON.parse(readFileSync(packFile, 'utf8')) : {};
  const file = path.join(dir, pack.source ?? `${id}.pxo`);
  if (!file.endsWith('.pxo') || !existsSync(file)) fail(`${id}: .pxo 원본을 찾지 못했어요 (${file})`);
  return file;
};

const hex = (rgba, p) => [0, 1, 2].map((k) => rgba[p + k].toString(16).padStart(2, '0')).join('');

export const paletteOf = (layers) => {
  const counts = new Map();
  for (const { rgba } of layers) {
    for (let p = 0; p < rgba.length; p += 4) {
      if (rgba[p + 3] === 0) continue;
      const key = hex(rgba, p);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([key]) => key);
};

// png placed at (x, y) on a width×height transparent canvas; outside parts are cut
export const placeOn = (width, height, png, x = 0, y = 0) => {
  const out = new Uint8Array(width * height * 4);
  for (let row = 0; row < png.height; row++) {
    for (let col = 0; col < png.width; col++) {
      const tx = col + x, ty = row + y;
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
      out.set(png.rgba.subarray((row * png.width + col) * 4, (row * png.width + col) * 4 + 4), (ty * width + tx) * 4);
    }
  }
  return out;
};

const [command, id, ...rest] = process.argv.slice(2);
if (command === 'palette' && id) {
  const { layers } = await readPxo(sourceOf(id));
  const colours = paletteOf(layers);
  console.log(colours.join(','));
  console.error(`${colours.length}가지 색`);
} else if (command === 'get' && id && rest.length >= 2) {
  const [layerName, pngFile] = rest;
  const pxo = await readPxo(sourceOf(id));
  const layer = pxo.layers.find((l) => l.name === layerName) ?? fail(`${layerName}: 그런 레이어가 없어요`);
  await writeFile(pngFile, encodePng(pxo.width, pxo.height, layer.rgba));
  console.log(`✓ ${layerName} → ${pngFile}`);
} else if (command === 'put' && id && rest.length >= 2) {
  const [layerName, pngFile] = rest;
  const at = rest.indexOf('--at');
  const [x, y] = at > 0 ? (rest[at + 1] ?? '').split(',').map(Number) : [0, 0];
  if (!Number.isInteger(x) || !Number.isInteger(y)) fail('--at 은 x,y 정수로 적어주세요');
  const file = sourceOf(id);
  const pxo = await readPxo(file);
  const layer = pxo.layers.find((l) => l.name === layerName);
  if (!layer) fail(`${layerName}: 그런 레이어가 없어요`);
  let png;
  try {
    png = decodePng(await readFile(pngFile));
  } catch (error) {
    fail(`${pngFile}: ${error.message}`);
  }
  if (png.width + x > pxo.width || png.height + y > pxo.height) {
    console.warn(`! ${png.width}×${png.height} 그림이 ${x},${y}에서 캔버스 ${pxo.width}×${pxo.height}를 넘어서 잘려요`);
  }
  layer.rgba = placeOn(pxo.width, pxo.height, png, x, y);
  await writePxo(file, pxo);
  console.log(`✓ ${path.basename(file)}의 ${layerName} 레이어를 바꿨어요`);
} else {
  fail('usage: layer.mjs palette <id> | get <id> <layer> <png> | put <id> <layer> <png> [--at x,y]');
}
