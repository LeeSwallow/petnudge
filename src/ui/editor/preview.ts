import type { BuiltPack } from '../../domain/character/buildPack';
import { blank, type Pixels } from '../../domain/character/pixels';
import type { CharacterAsset } from '../../shared/characterImport';

// The editor's preview (#26 F) draws the draft with the pet's own renderer,
// which reads a pack and its sheet: the built layers go on one sheet, each
// where pack.cells puts it, and the sheet goes in as a data: URL (the
// editor's CSP allows img-src data:).

export const composeSheet = ({ pack, layers }: BuiltPack): Pixels => {
  const { w, h } = pack.frame;
  const at = layers.map(({ name }) => pack.cells[name]);
  const sheet = blank(Math.max(w, ...at.map(([x]) => x + w)), Math.max(h, ...at.map(([, y]) => y + h)));
  layers.forEach(({ pixels }, i) => {
    const [x, y] = at[i];
    for (let row = 0; row < h; row++) sheet.data.set(pixels.data.subarray(row * w, row * w + w), (y + row) * sheet.w + x);
  });
  return sheet;
};

export const previewAsset = (built: BuiltPack): CharacterAsset => {
  const sheet = composeSheet(built);
  const canvas = document.createElement('canvas');
  canvas.width = sheet.w;
  canvas.height = sheet.h;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(sheet.data.buffer as ArrayBuffer), sheet.w, sheet.h), 0, 0);
  // A draft not yet named has no identity; the renderer wants one, the preview shows none.
  return { pack: { ...built.pack, id: 'preview', name: built.pack.name || 'preview' }, sheetUrl: canvas.toDataURL('image/png') };
};
