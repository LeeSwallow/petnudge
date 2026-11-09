import type { ImportedPalette } from '../../domain/character-editor/ipc';
import { addColor, formatPalette, MAX_COLORS, moveColor, paletteFromImage, parsePalette, removeColor } from '../../domain/character/palette';
import { editorApi, logEditorError } from './api';
import { editor, setColors, setPalette } from './draft.svelte';
import { notice } from './pictures.svelte';

// What the palette panel does (#26): add, edit, take out and reorder chips,
// gather them again from the pictures, and read or write a palette file. Slots
// count from the colour row: 0 is transparent, n is editor.palette[n - 1].
// Every change to the palette is one undo step (draft.setPalette).

const fail = (error: unknown) => {
  notice.text = error instanceof Error ? error.message : String(error);
};

const GREYS = Array.from({ length: 16 }, (_, i) => `#${(i * 17).toString(16).padStart(2, '0').repeat(3)}`);

// A new chip: the first grey not there yet. It becomes the main colour; the slot, or 0 when it did not fit.
export const addNewColor = (): number => {
  const palette = editor.palette;
  if (palette.length >= MAX_COLORS) {
    notice.text = `색은 ${MAX_COLORS}개까지예요`;
    return 0;
  }
  const hex = GREYS.find((g) => !palette.includes(g));
  const next = hex && addColor(palette, hex);
  if (!next || next === palette) return 0;
  setPalette(next);
  setColors({ primary: next.length });
  return next.length;
};

// A chip's colour typed as hex ('#rrggbb', or with an alpha). False (and a notice) when it is not a colour or is there already.
export const editColor = (slot: number, hex: string): boolean => {
  const palette = editor.palette;
  const typed = hex.trim().startsWith('#') ? hex.trim() : `#${hex.trim()}`;
  const next = addColor(removeColor(palette, slot - 1), typed, slot - 1);
  const placed = next.length === palette.length;
  if (!placed) notice.text = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(typed) ? '이미 팔레트에 있는 색이에요' : 'rrggbb 모양으로 써 주세요 (예: ff8040)';
  else setPalette(next);
  return placed;
};

export const removeSlot = (slot: number) => {
  const next = removeColor(editor.palette, slot - 1);
  if (next === editor.palette) return;
  const { primary, secondary } = editor.colors;
  setPalette(next);
  // The main colour passes to the chip that took the slot; the second falls back to transparent.
  setColors({ primary: Math.min(primary > slot ? primary - 1 : primary, next.length), secondary: secondary === slot ? 0 : secondary > slot ? secondary - 1 : secondary });
};

export const moveSlot = (from: number, to: number) => {
  const next = moveColor(editor.palette, from - 1, to - 1);
  if (next === editor.palette) return;
  setPalette(next);
  const { primary, secondary } = editor.colors;
  const follow = (s: number) => (s === from ? to : s === 0 ? 0 : from < to ? (s > from && s <= to ? s - 1 : s) : s >= to && s < from ? s + 1 : s);
  setColors({ primary: follow(primary), secondary: follow(secondary) });
};

// 그림에서 다시 모으기: the chips go back to the colours of the pictures.
export const gatherColors = () => {
  setPalette(undefined);
  notice.text = `그림에서 색 ${editor.palette.length}개를 모았어요`;
};

// A palette file's contents as the palette (one undo step).
export const useImportedPalette = (file: ImportedPalette) => {
  try {
    const all = 'text' in file ? parsePalette(file.name, file.text) : paletteFromImage(file.pixels);
    if (!all.length) throw new Error(`${file.name}에 색이 없어요`);
    setPalette(all);
    notice.text = `${file.name}에서 색 ${Math.min(all.length, MAX_COLORS)}개를 가져왔어요${all.length > MAX_COLORS ? ` (${all.length - MAX_COLORS}개는 ${MAX_COLORS}개를 넘어 뺐어요)` : ''}`;
  } catch (error) {
    fail(error);
  }
};

export const importPalette = async () => {
  const result = await editorApi.importPalette();
  if (!result.ok) {
    fail(result.error.message);
    logEditorError('editor', result, 'warn');
  } else if (result.value) useImportedPalette(result.value);
};

export const exportPalette = async (kind: 'hex' | 'gpl') => {
  const title = editor.draft.name.trim() || editor.draft.id || 'palette';
  const result = await editorApi.exportPalette(`${editor.draft.id || 'palette'}.${kind}`, formatPalette(editor.palette, kind, title));
  if (!result.ok) {
    fail(result.error.message);
    logEditorError('editor', result, 'warn');
  } else if (result.value) notice.text = `팔레트를 ${result.value}로 내보냈어요${kind === 'gpl' ? ' (GPL에는 투명도가 없어요)' : ''}`;
};
