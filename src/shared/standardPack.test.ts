import { describe, expect, it } from 'vitest';
import { buildPack } from '../domain/character/buildPack';
import { autoHit, type Clip } from '../domain/character/clips';
import type { CharacterDraft, Part } from '../domain/character/parts';
import { blank, hexToPixel, type Pixels } from '../domain/character/pixels';
import { fromTemplate, TEMPLATES, type TemplateId } from '../domain/character/standard';
import { validateImportedPack } from './characterImport';
import { validatePack, type CharacterPack } from './characterPack';

// Every template filled with synthetic boxes (in 1/16ths of the canvas), so
// one table fits every proportion from the floating body to the tall person.
type Rect = [number, number, number, number];
const ART: Record<string, Rect> = {
  body: [5, 6, 11, 12], 'leg.l': [6, 12, 8, 15], 'leg.r': [8, 12, 10, 15], 'foot.l': [5, 12, 7, 15], 'foot.r': [9, 12, 11, 15],
  'arm.l': [3, 6, 5, 10], 'arm.r': [11, 6, 13, 10], head: [4, 1, 12, 6], 'eye.l': [6, 3, 7, 4], 'eye.r': [9, 3, 10, 4], mouth: [7, 5, 9, 6],
  'hair.back': [4, 1, 12, 5], 'hair.front': [4, 1, 12, 2]
};
const filled = (template: TemplateId): CharacterDraft => {
  const d = fromTemplate(template);
  const { w, h } = d.canvas;
  const rect = ([x0, y0, x1, y1]: Rect, dy = 0): Pixels => {
    const px = blank(w, h);
    const [a, b, c, e] = [Math.floor((x0 * w) / 16), Math.floor((y0 * h) / 16) + dy, Math.floor((x1 * w) / 16), Math.floor((y1 * h) / 16)];
    for (let y = b; y < e; y++) for (let x = a; x < c; x++) px.data[y * w + x] = hexToPixel('#884422');
    return px;
  };
  const variantsOf = (p: Part): Record<string, Pixels> | undefined =>
    p.role === 'eye' ? { closed: rect(ART[p.id], 1) } : p.role === 'mouth' ? { open: rect(ART[p.id], -1) } : undefined;
  const parts = d.parts.map((p): Part => ({ ...p, pixels: rect(ART[p.id]), ...(variantsOf(p) ? { variants: variantsOf(p) } : {}) }));
  return { ...d, id: 'bean', name: '콩이', parts };
};

// buildPack's pack with its layers as one sheet row, as the importer sees it.
const roundTrip = (d: CharacterDraft) => {
  const { pack, layers } = buildPack(d);
  const typed: CharacterPack = pack; // the domain pack is a CharacterPack
  return validateImportedPack(JSON.parse(JSON.stringify(typed)), layers.length * d.canvas.w, d.canvas.h);
};

describe('standard pack @3', () => {
  it.each(TEMPLATES.map((t) => t.id))('the %s template round-trips through both validators', (id) => {
    const d = filled(id);
    const pack = JSON.parse(JSON.stringify(buildPack(d).pack));
    expect(() => validatePack(pack)).not.toThrow();
    const imported = roundTrip(d);
    expect(imported.format).toBe('study-pet-character@3');
    expect(imported.frame).toEqual(d.canvas);
    expect(imported.editor).toMatchObject({ version: 1, body: { kind: id === 'floater' ? 'legless' : 'biped', merged: id === 'critter' || id === 'floater' } });
    expect(imported.editor!.parts!.map((p) => p.id)).toEqual(d.parts.map((p) => p.id));
    expect(imported.states.walkR.loop[0].flip).toBe(true);
    expect(Object.keys(imported.expressions!)).toContain('closed');
  });

  it('still accepts @2 and rejects other formats', () => {
    const pack = JSON.parse(JSON.stringify(buildPack(filled('lila')).pack));
    delete pack.editor;
    pack.format = 'study-pet-character@2';
    expect(() => validateImportedPack(pack, 20 * 96, 112)).not.toThrow();
    pack.format = 'study-pet-character@4';
    expect(() => validateImportedPack(pack, 20 * 96, 112)).toThrow();
    expect(() => validatePack(pack)).toThrow(/unsupported format/);
  });

  describe('pose hit boxes', () => {
    const withHit = (hit: unknown) => {
      const pack = JSON.parse(JSON.stringify(buildPack(filled('lila')).pack));
      pack.cells['pose.idle.0'] = pack.cells[Object.keys(pack.cells)[0]];
      pack.poses = { ...pack.poses, 'idle-0': { cell: 'pose.idle.0', whole: true, hit } };
      return pack;
    };
    const frame = JSON.parse(JSON.stringify(buildPack(filled('lila')).pack)).frame as { w: number; h: number };

    it('accepts pose hit boxes', () => {
      expect(() => validatePack(withHit({ head: [[2, 0, 10, 4]] }))).not.toThrow();
    });

    it('rejects a hit box outside the frame', () => {
      expect(() => validatePack(withHit({ head: [[0, 0, frame.w + 1, 4]] }))).toThrow(/pose "idle-0" hit "head"/);
      expect(() => validatePack(withHit({ head: [[-1, 0, 4, 4]] }))).toThrow(/pose "idle-0" hit "head"/);
      expect(() => validatePack(withHit({ head: [[0, 0, 4, frame.h + 1]] }))).toThrow(/pose "idle-0" hit "head"/);
    });

    it('rejects a non-integer or empty hit box', () => {
      expect(() => validatePack(withHit({ head: [[0.5, 0, 4, 4]] }))).toThrow(/pose "idle-0" hit "head"/);
      expect(() => validatePack(withHit({ head: [[4, 4, 4, 8]] }))).toThrow(/pose "idle-0" hit "head"/);
    });
  });

  it('accepts lines and persona per language, and plain ones (#77)', () => {
    const built = buildPack(filled('lila'));
    const pack = JSON.parse(JSON.stringify(built.pack));
    const pat = Object.keys(pack.actions)[0];
    const size = [built.layers.length * pack.frame.w, pack.frame.h] as const;
    pack.lang = 'ko';
    pack.persona = { ko: '느긋한 친구', en: 'A laid-back friend' };
    pack.actions[pat].lines = { ko: ['헤헤'], en: ['Hehe'], ja: ['えへへ'] };
    const imported = validateImportedPack(pack, ...size);
    expect(imported.persona).toEqual({ ko: '느긋한 친구', en: 'A laid-back friend' });
    expect(imported.actions![pat].lines).toEqual({ ko: ['헤헤'], en: ['Hehe'], ja: ['えへへ'] });
    pack.persona = '느긋한 친구';
    pack.actions[pat].lines = ['헤헤'];
    expect(() => validateImportedPack(pack, ...size)).not.toThrow();
    pack.actions[pat].lines = { english: ['Hehe'] };
    expect(() => validateImportedPack(pack, ...size)).toThrow();
  });

  it('round-trips a draft with a re-parented part, a new part and a moved pivot', () => {
    const d = filled('chibi');
    d.parts = d.parts.map((p) => (p.id === 'hair.front' ? { ...p, parent: 'root', pivot: [40, 10] as [number, number] } : p));
    const tail = { id: 'tail', label: '꼬리', role: 'tail' as const, parent: 'body', pixels: d.parts.find((p) => p.id === 'arm.r')!.pixels };
    const imported = roundTrip({ ...d, parts: [...d.parts, tail] });
    expect(imported.layers.find((l) => l.id === 'tail')!.follow).toEqual(['body', 'tail']);
    expect(imported.editor!.parts!.find((p) => p.id === 'hair.front')).toEqual({ id: 'hair.front', label: '앞머리', parent: 'root', role: 'hair', pivot: [40, 10] });
  });

  it('keeps the editor palette, and refuses one that is not colours or has too many', () => {
    const d = filled('chibi');
    expect(roundTrip({ ...d, palette: ['#112233', '#ff000080'] }).editor!.palette).toEqual(['#112233', '#ff000080']);
    expect(roundTrip(d).editor!.palette).toBeUndefined();
    const { pack, layers } = buildPack({ ...d, palette: ['#112233'] });
    const bad = (palette: string[]) => () => validateImportedPack(JSON.parse(JSON.stringify({ ...pack, editor: { ...pack.editor, palette } })), layers.length * d.canvas.w, d.canvas.h);
    expect(bad(['red'])).toThrow();
    expect(bad(Array.from({ length: 65 }, (_, i) => `#${(i + 1).toString(16).padStart(6, '0')}`))).toThrow();
  });

  describe('frame clips (#26)', () => {
    const clipOn = (d: CharacterDraft, frames: number, loopFrom = 0): Clip => ({
      loopFrom,
      frames: Array.from({ length: frames }, (_, i) => {
        const pixels = blank(d.canvas.w, d.canvas.h);
        for (let y = 20; y < d.canvas.h - 4; y++) for (let x = 10 + i; x < 40 + i; x++) pixels.data[y * d.canvas.w + x] = hexToPixel('#884422');
        return { pixels, ms: 100 + i * 100, hit: autoHit(pixels) };
      })
    });

    it('a draft with frame clips passes both validators', () => {
      const d = filled('lila');
      const clips = { patted: clipOn(d, 2), poked: clipOn(d, 3, 1), walk: { ...clipOn(d, 4), facing: 'right' as const } };
      const pack = JSON.parse(JSON.stringify(buildPack({ ...d, clips }).pack));
      expect(validatePack(pack).poses!['walk-3']).toMatchObject({ cell: 'pose.walk.3', whole: true, hit: clips.walk.frames[3].hit });
      expect(validatePack(pack).editor!.clips).toEqual({ walk: { kind: 'frames', facing: 'right' }, patted: { kind: 'frames' }, poked: { kind: 'frames' } });
      expect(roundTrip({ ...d, clips }).poses!['walk-3']).toMatchObject({ cell: 'pose.walk.3', whole: true });
    });

    it('an imported pack keeps the pose hit boxes and clip marks', () => {
      const d = filled('lila');
      const clips = { patted: clipOn(d, 2), walk: { ...clipOn(d, 2), facing: 'right' as const } };
      const imported = roundTrip({ ...d, clips });
      expect((imported.poses!['patted-1'] as { hit?: unknown }).hit).toEqual(clips.patted.frames[1].hit);
      expect(imported.editor!.clips).toEqual({ walk: { kind: 'frames', facing: 'right' }, patted: { kind: 'frames' } });
    });

    it('a sheet-only character passes both validators', () => {
      const d = filled('lila');
      const draft = { ...d, parts: [], clips: { idle: clipOn(d, 2) } };
      const pack = JSON.parse(JSON.stringify(buildPack(draft).pack));
      expect(() => validatePack(pack)).not.toThrow();
      const imported = roundTrip(draft);
      expect(imported.layers).toEqual([{ id: 'still', group: 'body' }]);
      expect(Object.keys(imported.actions!)).toEqual(['pat', 'pokeChest', 'pokeBelly']);
    });
  });
});
