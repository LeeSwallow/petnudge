import type { ImportedCharacter, ImportedImage, ImportedLayers } from '../../domain/character-editor/ipc';
import type { ClipName } from '../../domain/character/clips';
import { CANVAS_LIMITS } from '../../domain/character/parts';
import { suggestCanvas, type SheetCell, type SheetGrid } from '../../domain/character/sheet';
import { editorApi, logEditorError } from './api';
import { copyParts as copyInto, editor, importLayered as importInto, importSheetRows, replaceDraft, type SheetRow } from './draft.svelte';
import { notice } from './pictures.svelte';

// Bringing in many parts at once (#57, #71): a layered file's layers, and
// another character's parts. Each lands in the draft as one undo step;
// starting from another character replaces the draft (also one step). And a
// sprite sheet (#26): its rows become actions' frame clips, one step.
//
//   characterPick  which character dialog is open: 'parts' (tick parts to copy
//                  into this draft), 'start' (새로 만들기 › 기존 캐릭터에서 시작), or null
//   sheet          the sheet the sheet dialog is cutting, or null (closed)

export const imports = $state<{ characterPick: 'parts' | 'start' | null; sheet: ImportedImage | null }>({ characterPick: null, sheet: null });

const fail = (error: unknown) => {
  notice.text = error instanceof Error ? error.message : String(error);
};

// A layered file read by main: every layer goes in. A layer named like a part
// fills it, any other becomes a new part named after it (layered.ts).
export const openLayered = (file: ImportedLayers) => {
  try {
    const placed = importInto(file.layers);
    if (!placed.length) throw new Error(`${file.name}에 그림이 있는 레이어가 없어요`);
    const made = placed.filter((p) => p.created).length;
    notice.text = `${file.name}에서 레이어 ${placed.length}개를 넣었어요${made ? ` (새 부위 ${made}개)` : ''}`;
  } catch (error) {
    fail(error);
  }
};

export const importLayered = async () => {
  const result = await editorApi.importLayered();
  if (!result.ok) {
    fail(result.error.message);
    logEditorError('editor', result, 'warn');
  } else if (result.value) openLayered(result.value);
};

// Another character's parts (main converts an @2 pack).
export const loadCharacter = async (id: string): Promise<ImportedCharacter> => {
  const result = await editorApi.importCharacter(id);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

// The ticked parts of another character into this draft, one undo step.
export const copyParts = (from: ImportedCharacter, ids: readonly string[]) => {
  copyInto(from.draft, ids);
  imports.characterPick = null;
  notice.text = ids.length ? `${from.draft.name}에서 부위 ${ids.length}개를 가져왔어요` : '';
};

// 기존 캐릭터에서 시작: the converted character as a new draft (undoable). Its
// id is cleared, so saving makes a copy and never writes over the original.
export const startFrom = (from: ImportedCharacter) => {
  replaceDraft({ ...from.draft, id: '', parts: [...from.draft.parts] });
  imports.characterPick = null;
  notice.text = `${from.draft.name}에서 시작해요`;
};

// 시트 불러오기: main reads the PNG (any size up to its limit), the dialog cuts it.
export const importSheet = async () => {
  const result = await editorApi.importSheet();
  if (!result.ok) {
    fail(result.error.message);
    logEditorError('editor', result, 'warn');
  } else if (result.value) imports.sheet = result.value;
};

export const sheetCellKey = (c: SheetCell) => `${c.col},${c.row}`;

// Whether a cell becomes a frame: the drawn ones do, the empty ones do not,
// and a click (`flipped`, by sheetCellKey) turns that around.
export const sheetCellIn = (cell: SheetCell, flipped: ReadonlySet<string>) => cell.empty === flipped.has(sheetCellKey(cell));

// The chosen rows as clips: each row's cells that go in, left to right. Rows
// given the same action follow one another in one clip.
export const sheetRows = (cells: readonly SheetCell[], actions: Readonly<Record<number, ClipName | ''>>, facing: 'left' | 'right', flipped: ReadonlySet<string> = new Set()): SheetRow[] => {
  const byName = new Map<ClipName, SheetRow>();
  for (const cell of cells) {
    const name = actions[cell.row];
    if (!name || !sheetCellIn(cell, flipped)) continue;
    const row = byName.get(name) ?? { name, cells: [], ...(name === 'walk' ? { facing } : {}) };
    row.cells.push(cell.pixels);
    byName.set(name, row);
  }
  return [...byName.values()];
};

// The canvas a sheet's cells need, or why there is none.
export const sheetCanvas = (grid: SheetGrid): { canvas: { w: number; h: number } } | { error: string } => {
  const canvas = suggestCanvas(grid.cellW, grid.cellH, editor.draft.canvas);
  return canvas ? { canvas } : { error: `칸이 ${grid.cellW}×${grid.cellH}예요. 캔버스는 ${CANVAS_LIMITS.w[1]}×${CANVAS_LIMITS.h[1]}까지라 담을 수 없어요` };
};

// The rows into the draft (the canvas grown when the cells need it), one undo
// step, and the dialog closes. Throws why not.
export const bringInSheet = (name: string, grid: SheetGrid, rows: readonly SheetRow[]) => {
  const fit = sheetCanvas(grid);
  if ('error' in fit) throw new Error(fit.error);
  if (!rows.length) throw new Error('동작을 고른 줄에 그림이 있는 칸이 없어요');
  const grown = fit.canvas.w !== editor.draft.canvas.w || fit.canvas.h !== editor.draft.canvas.h;
  importSheetRows(rows, fit.canvas);
  imports.sheet = null;
  const frames = rows.reduce((n, r) => n + r.cells.length, 0);
  notice.text = `${name}에서 동작 ${rows.length}개(프레임 ${frames}장)를 넣었어요${grown ? ` · 캔버스 ${fit.canvas.w}×${fit.canvas.h}` : ''}`;
};
