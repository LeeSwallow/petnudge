import { clipFromCells, type Clip, type ClipName } from '../../domain/character/clips';
import { cutToPart, type CutTarget, type Mask } from '../../domain/character/cutout';
import { createHistory, canRedo as historyCanRedo, canUndo as historyCanUndo, record, redo as historyRedo, undo as historyUndo, type RecordOptions } from '../../domain/character/history';
import { importLayers, type NamedPicture, type Placed } from '../../domain/character/layered';
import { MAX_COLORS, paletteOf } from '../../domain/character/palette';
import { findPart, type BodyKind, type CharacterDraft, type Role } from '../../domain/character/parts';
import type { Pixels } from '../../domain/character/pixels';
import * as placement from '../../domain/character/placement';
import { groundOf } from '../../domain/character/sheet';

// The editor's draft store (#58, #71): the character being edited (a list of
// free parts), the selected part and the undo history. One store per editor
// window; components read it directly (Svelte 5 runes, no subscribe) and
// change it only through these functions, so every change to the draft is
// one undo step.
//
// Reads (reactive in a component or $effect):
//   editor.draft      CharacterDraft — canvas size, body, parts back to front
//   editor.selected   string | null  — the selected part id (may be an empty part)
//   editor.canUndo / editor.canRedo
//   editor.hidden / editor.locked   ReadonlySet<string> — the layer panel's eye and lock
//   editor.hovered    string | null  — the part the pointer is over (row or canvas)
//   editor.clip(name) Clip | undefined — an action's frame clip (#26)
//
// Draft changes (each undoable; a change that changes nothing adds no step):
//   setPart(id, pixels, variant?)  a canvas-sized picture into a part (or one of
//                             its variants) and select it; throws on an unknown part or a wrong size
//   clearPart(id)             empty a part (it stays in the list)
//   addPart({ label, role?, parent? })  a new empty part at the front, selected; answers its id
//   deletePart(id)            take a part out; its children hang on its parent
//   updatePart(id, { label?, role? }) / setParent(id, parent) (throws why not)
//   setMerged(merged) / setBodyKind('biped' | 'legless')
//   setPivot(id, [x, y], dragId?)  a pivot drag merges into one step
//   move(dx, dy, how?)        move the selected part by whole pixels, clamped to the canvas;
//                             how = { merge: 'nudge' } merges presses within 500ms. A locked
//                             part does not move.
//   moveFrom(start, id, dx, dy, dragId)  a drag: `start` moved by the total offset, one step per drag
//   reorder(id, toIndex) / placeBeside(id, target, 'front' | 'back') / forward(id) / backward(id)
//   resizeCanvas(w, h)        clamped; parts, frame clips and the underlay keep standing on the same ground
//   importLayered(layers)     a layered file's layers into parts, one step (layered.ts)
//   copyParts(from, ids)      another character's parts, one step
//   setClip(name, clip | undefined)  an action's frame clip, or none (back to the template)
//   editClip(name, change, how?)  change an existing clip (clips.ts: moveFrame, setFrameMs…)
//   paintFrame(name, i, pixels, strokeId)  a frame's picture painted over; one stroke one step
//   importSheetRows(rows, canvas?)  sheet rows as clips, one row one action, standing on the
//                             parts' ground; the canvas grows first when given. All one step.
//   replaceDraft(draft)       a whole new draft (새로 만들기), one step, so it can be undone;
//                             the underlay goes and the view state starts over
//   undo() / redo()
//
// The 원본 underlay (#57): one picture to cut parts out of. It is in the undo
// history with the draft (a cut changes both) but is never saved as a part.
//   editor.underlay   { name, original, rest } | null — `rest`: what is not cut out yet
//   setUnderlay(name, pixels) (canvas-sized) / removeUnderlay()
//   cutInto(target, mask)     the selected drawn pixels of `rest` into a part, a variant
//                             or a new part (cutout.ts), at the same positions
// The palette (#26): the colour chips the drawing tools pick from.
//   editor.palette    string[] — the draft's own chips, else the colours of its pictures
//   setPalette(colors | undefined)  one step; undefined: back to the pictures' colours
//   editor.colors     { primary, secondary } — slots in the colour row: 0 is transparent (the
//                     eraser), n is palette[n - 1]; secondary starts at 0
//   editor.paletteOnly  keep drawing to the palette's colours (default on): the picker asks
//                     before it adds a colour from outside the palette (palette.svelte.ts)
// swapColors(), setColors(change) and togglePaletteOnly() are view state: no undo, not saved.
// Not undoable, not saved (view state of this window): select, setHover,
// toggleHidden, toggleLocked, toggleUnderlay (editor.underlayShown);
// reset(draft?) starts over with an empty history and no underlay.

export type Underlay = { readonly name: string; readonly original: Pixels; readonly rest: Pixels };
type Work = { readonly draft: CharacterDraft; readonly underlay: Underlay | null };

let history = $state.raw(createHistory<Work>({ draft: placement.emptyDraft(), underlay: null }));
let underlayShown = $state(true);
let selected = $state<string | null>(null);
let hovered = $state<string | null>(null);
let hidden = $state.raw<ReadonlySet<string>>(new Set());
let locked = $state.raw<ReadonlySet<string>>(new Set());
let colors = $state({ primary: 1, secondary: 0 });
let paletteOnly = $state(true);
const palette = $derived(paletteOf(history.present.draft));

export const editor = {
  get draft() {
    return history.present.draft;
  },
  get underlay() {
    return history.present.underlay;
  },
  get underlayShown() {
    return underlayShown;
  },
  get selected() {
    return selected && findPart(history.present.draft, selected) ? selected : null;
  },
  get canUndo() {
    return historyCanUndo(history);
  },
  get canRedo() {
    return historyCanRedo(history);
  },
  get hidden() {
    return hidden;
  },
  get locked() {
    return locked;
  },
  get hovered() {
    return hovered;
  },
  get palette() {
    return palette;
  },
  get colors() {
    return colors;
  },
  get paletteOnly() {
    return paletteOnly;
  },
  clip(name: ClipName): Clip | undefined {
    return history.present.draft.clips?.[name];
  }
};

const draft = () => history.present.draft;

// A change to the draft; the same draft back adds no step.
const commit = (next: CharacterDraft, how?: RecordOptions) => {
  if (next === draft()) return;
  history = record(history, { ...history.present, draft: next }, how);
};

const clearView = () => {
  selected = hovered = null;
  hidden = new Set();
  locked = new Set();
  colors = { primary: 1, secondary: 0 };
};

export const reset = (start: CharacterDraft = placement.emptyDraft()) => {
  history = createHistory<Work>({ draft: start, underlay: null });
  underlayShown = true;
  clearView();
};

export const select = (id: string | null) => {
  selected = id && findPart(draft(), id) ? id : null;
};
export const setHover = (id: string | null) => {
  hovered = id;
};

const toggled = (set: ReadonlySet<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};
export const toggleHidden = (id: string) => {
  hidden = toggled(hidden, id);
};
export const toggleLocked = (id: string) => {
  locked = toggled(locked, id);
};
export const swapColors = () => {
  colors = { primary: colors.secondary, secondary: colors.primary };
};
export const setColors = (change: Partial<typeof colors>) => {
  colors = { ...colors, ...change };
};
export const togglePaletteOnly = () => {
  paletteOnly = !paletteOnly;
};
export const toggleUnderlay = () => {
  underlayShown = !underlayShown;
};

export const setPart = (id: string, pixels: Pixels, variant?: string) => {
  commit(placement.setPixels(draft(), id, pixels, variant));
  selected = id;
};
export const setPalette = (next: string[] | undefined) => {
  const chosen = next && next.slice(0, MAX_COLORS);
  const now = draft().palette;
  if (chosen ? now?.length === chosen.length && chosen.every((c, i) => c === now[i]) : !now) return;
  const { palette: _, ...without } = draft();
  commit(chosen ? { ...without, palette: chosen } : without);
  // Keep the chosen slots on a chip that is still there.
  const last = editor.palette.length;
  if (colors.primary > last || colors.secondary > last) colors = { primary: Math.min(colors.primary, last), secondary: Math.min(colors.secondary, last) };
};
export const clearPart = (id: string) => commit(placement.clearPart(draft(), id));

export const addPart = (spec: { label: string; role?: Role; parent?: string }): string => {
  const { draft: next, id } = placement.addPart(draft(), spec);
  commit(next);
  selected = id;
  return id;
};
export const deletePart = (id: string) => {
  commit(placement.deletePart(draft(), id));
  if (selected === id) selected = null;
};
export const updatePart = (id: string, change: { label?: string; role?: Role | null }) => commit(placement.updatePart(draft(), id, change));
export const setParent = (id: string, parent: string) => commit(placement.setParent(draft(), id, parent));
export const setMerged = (merged: boolean) => commit(placement.setMerged(draft(), merged));
export const setBodyKind = (kind: BodyKind) => commit(placement.setBodyKind(draft(), kind));
export const setPivot = (id: string, point: [number, number], dragId?: string) =>
  commit(placement.setPivot(draft(), id, point), dragId ? { merge: `pivot:${dragId}`, window: Infinity } : undefined);

export const move = (dx: number, dy: number, how: { merge?: 'nudge' } = {}) => {
  const id = editor.selected;
  if (!id || locked.has(id)) return;
  commit(placement.movePart(draft(), id, dx, dy), how.merge ? { merge: `nudge:${id}` } : undefined);
};

export const moveFrom = (start: CharacterDraft, id: string, dx: number, dy: number, dragId: string) => {
  if (locked.has(id)) return;
  const merge = `drag:${dragId}`;
  const moved = placement.movePart(start, id, dx, dy);
  if (moved !== start) commit(moved, { merge, window: Infinity });
  // Dragged back to where it started: show the start again (a copy, so it
  // still merges into the drag's step; that step then changes nothing).
  else if (history.merge?.key === merge) commit({ ...start }, { merge, window: Infinity });
};

export const reorder = (id: string, toIndex: number) => commit(placement.setOrder(draft(), id, toIndex));
export const placeBeside = (id: string, target: string, side: 'front' | 'back') => commit(placement.placeBeside(draft(), id, target, side));
export const forward = (id: string) => commit(placement.bringForward(draft(), id));
export const backward = (id: string) => commit(placement.sendBackward(draft(), id));

export const resizeCanvas = (w: number, h: number) => {
  const before = draft().canvas;
  const { draft: next } = placement.resizeCanvas(draft(), w, h);
  if (next === draft()) return;
  const underlay = history.present.underlay;
  const fit = (px: Pixels) => placement.toCanvas(px, before, next.canvas);
  history = record(history, { draft: next, underlay: underlay && { ...underlay, original: fit(underlay.original), rest: fit(underlay.rest) } });
};

// The draft with `name`'s clip set or taken out; no clips left drops the field.
const withClip = (d: CharacterDraft, name: ClipName, clip: Clip | undefined): CharacterDraft => {
  if (d.clips?.[name] === clip) return d;
  const { [name]: _, ...rest } = d.clips ?? {};
  const clips = clip ? { ...rest, [name]: clip } : rest;
  const { clips: __, ...without } = d;
  return Object.keys(clips).length ? { ...without, clips } : without;
};

export const setClip = (name: ClipName, clip: Clip | undefined) => commit(withClip(draft(), name, clip));
export const editClip = (name: ClipName, change: (clip: Clip) => Clip, how?: RecordOptions) => {
  const clip = draft().clips?.[name];
  if (clip) commit(withClip(draft(), name, change(clip)), how);
};

// A frame's picture painted over (paint.ts); its touch boxes stay. One stroke
// (the same `strokeId`) is one undo step; a stroke that changes nothing adds
// none. The first paint also fixes the palette as it is shown: chips gathered
// from the pictures would reorder as colours are used, and the chosen slots
// would point at other colours.
export const paintFrame = (name: ClipName, i: number, pixels: Pixels, strokeId: string) => {
  const d = draft();
  const clip = d.clips?.[name];
  const frame = clip?.frames[i];
  if (!clip || !frame) return;
  const merge = `paint:${strokeId}`;
  const same = frame.pixels.data.length === pixels.data.length && frame.pixels.data.every((p, k) => p === pixels.data[k]);
  if (same && history.merge?.key !== merge) return;
  const fixed = d.palette ? d : { ...d, palette: paletteOf(d) };
  commit(withClip(fixed, name, { ...clip, frames: clip.frames.map((f, k) => (k === i ? { ...f, pixels } : f)) }), { merge, window: Infinity });
};

export type SheetRow = { name: ClipName; cells: Pixels[]; facing?: 'left' | 'right' };

// Rows cut from a sheet, each into its action's clip (replacing one there).
// The canvas grows to `canvas` first (parts, underlay and clips move with it),
// then every cell stands on the ground of the draft as it is. One undo step.
export const importSheetRows = (rows: readonly SheetRow[], canvas?: { w: number; h: number }) => {
  const before = history.present;
  let next = before.draft;
  let underlay = before.underlay;
  if (canvas && (canvas.w !== next.canvas.w || canvas.h !== next.canvas.h)) {
    next = placement.resizeCanvas(next, canvas.w, canvas.h).draft;
    const fit = (px: Pixels) => placement.toCanvas(px, before.draft.canvas, next.canvas);
    underlay = underlay && { ...underlay, original: fit(underlay.original), rest: fit(underlay.rest) };
  }
  const ground = groundOf(next);
  for (const row of rows) {
    if (!row.cells.length) continue;
    const clip = clipFromCells(row.cells, next.canvas, ground);
    next = withClip(next, row.name, row.name === 'walk' && row.facing ? { ...clip, facing: row.facing } : clip);
  }
  if (next !== before.draft) history = record(history, { draft: next, underlay });
};

export const importLayered = (layers: readonly NamedPicture[]): Placed[] => {
  const { draft: next, placed } = importLayers(draft(), layers);
  commit(next);
  return placed;
};
export const copyParts = (from: CharacterDraft, ids: readonly string[]) => commit(placement.copyParts(draft(), from, ids));

export const replaceDraft = (next: CharacterDraft) => {
  history = record(history, { draft: next, underlay: null });
  clearView();
};

export const setUnderlay = (name: string, pixels: Pixels) => {
  history = record(history, { ...history.present, underlay: { name, original: pixels, rest: pixels } });
  underlayShown = true;
};
export const removeUnderlay = () => {
  if (history.present.underlay) history = record(history, { ...history.present, underlay: null });
};

export const cutInto = (target: CutTarget, mask: Mask): string => {
  const underlay = history.present.underlay;
  if (!underlay) throw new Error('먼저 그림을 불러와 주세요');
  const { draft: next, rest, id } = cutToPart(draft(), underlay.rest, mask, target);
  history = record(history, { draft: next, underlay: { ...underlay, rest } });
  selected = id;
  return id;
};

export const undo = () => {
  history = historyUndo(history);
};
export const redo = () => {
  history = historyRedo(history);
};
