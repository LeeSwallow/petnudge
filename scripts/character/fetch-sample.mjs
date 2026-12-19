// Downloads a few frames of a CC0 pixel-art character (Pixel Frog's Treasure
// Hunters, from PixelRubro/Pixel-Art-Prototyping-CC0-Collection, CC0-1.0) into
// a folder, to try the editor's sheet import on art that was not made here.
//   node scripts/character/fetch-sample.mjs <dir>
// then SAMPLE_ASSETS=<dir> npx vitest run scripts/character/sample-sheet.test.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://raw.githubusercontent.com/PixelRubro/Pixel-Art-Prototyping-CC0-Collection/main/Treasure%20Hunters/Captain%20Clown%20Nose/Sprites/Captain%20Clown%20Nose/Captain%20Clown%20Nose%20with%20Sword';
export const ACTIONS = [
  { name: 'idle', folder: '09-Idle Sword', file: 'Idle Sword', count: 5 },
  { name: 'walk', folder: '10-Run Sword', file: 'Run Sword', count: 6 }
];

const dir = process.argv[2];
if (dir) {
  for (const { name, folder, file, count } of ACTIONS) {
    await mkdir(path.join(dir, name), { recursive: true });
    for (let i = 1; i <= count; i++) {
      const url = `${BASE}/${encodeURIComponent(folder)}/${encodeURIComponent(`${file} ${String(i).padStart(2, '0')}.png`)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      await writeFile(path.join(dir, name, `${i}.png`), Buffer.from(await res.arrayBuffer()));
    }
  }
  console.log(`saved ${ACTIONS.map((a) => `${a.count} ${a.name}`).join(' + ')} frames in ${dir}`);
}
