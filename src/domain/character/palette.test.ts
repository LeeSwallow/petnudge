import { describe, expect, it } from 'vitest';
import { buildPack } from './buildPack';
import { addColor, colorsOf, formatPalette, MAX_COLORS, moveColor, paletteFromImage, paletteOf, parsePalette, removeColor } from './palette';
import { blank, hexToPixel, pixelToHex, type Pixels } from './pixels';
import { emptyDraft, setPixels } from './placement';
import { draftFromPack } from './reopen';

const pic = (...colors: (string | number)[]): Pixels => {
  const px = blank(colors.length, 1);
  colors.forEach((c, i) => (px.data[i] = typeof c === 'string' ? hexToPixel(c) : c));
  return px;
};

describe('hexToPixel and pixelToHex', () => {
  it('are inverses, with and without alpha', () => {
    for (const p of [hexToPixel('#123456'), 0xff0000ff, ((128 << 24) | 0xff) >>> 0, ((1 << 24) | 0x336699) >>> 0]) expect(hexToPixel(pixelToHex(p))).toBe(p);
    expect(hexToPixel('#ff000080')).toBe(((0x80 << 24) | 0xff) >>> 0);
    expect(hexToPixel('#ff0000')).toBe(0xff0000ff);
  });
});

describe('colorsOf', () => {
  it('lists the most used first and leaves transparent out', () => {
    expect(colorsOf([pic('#ff0000', '#0000ff', 0, '#ff0000', '#ff0000')])).toEqual(['#ff0000', '#0000ff']);
  });
  it('keeps the alpha of a see-through colour', () => {
    const half = ((128 << 24) | 0xff) >>> 0;
    expect(colorsOf([pic(half)])).toEqual(['#ff000080']);
  });
  it('stops at max, counting over every picture', () => {
    expect(colorsOf([pic('#111111', '#222222'), pic('#222222', '#333333')], 2)).toEqual(['#222222', '#111111']);
  });
});

describe('paletteOf', () => {
  it('is the chosen palette, else the colours of the part pictures', () => {
    const d = setPixels(emptyDraft(), 'body', (() => { const p = blank(96, 112); p.data[0] = hexToPixel('#123456'); return p; })());
    expect(paletteOf(d)).toEqual(['#123456']);
    expect(paletteOf({ ...d, palette: ['#abcdef'] })).toEqual(['#abcdef']);
  });
});

describe('editing a palette', () => {
  it('adds a colour once and no more than the limit', () => {
    expect(addColor(['#ff0000'], '#FF0000')).toEqual(['#ff0000']);
    expect(addColor(['#ff0000'], '#00ff00', 0)).toEqual(['#00ff00', '#ff0000']);
    const full = Array.from({ length: MAX_COLORS }, (_, i) => pixelToHex(hexToPixel(`#${(i + 1).toString(16).padStart(6, '0')}`)));
    expect(addColor(full, '#ffffff')).toBe(full);
  });
  it('takes one out and moves one', () => {
    expect(removeColor(['#000000', '#111111', '#222222'], 1)).toEqual(['#000000', '#222222']);
    expect(moveColor(['#000000', '#111111', '#222222'], 0, 2)).toEqual(['#111111', '#222222', '#000000']);
    expect(moveColor(['#000000', '#111111', '#222222'], 2, 0)).toEqual(['#222222', '#000000', '#111111']);
  });
});

describe('palette files', () => {
  it('reads .hex with or without #', () => expect(parsePalette('a.hex', 'ff0000\n#00ff00\n')).toEqual(['#ff0000', '#00ff00']));
  it('reads .gpl after its header', () => {
    expect(parsePalette('a.gpl', 'GIMP Palette\nName: x\nColumns: 4\n#\n255   0   0\tRed\n')).toEqual(['#ff0000']);
  });
  it('leaves out fully transparent colours (the eraser is its own chip)', () => {
    expect(parsePalette('a.hex', 'ff000000\n00ff00\n0000ff80\n')).toEqual(['#00ff00', '#0000ff80']);
    expect(() => parsePalette('a.hex', 'ff000000\n')).toThrow('a.hex');
  });
  it('throws for neither', () => {
    expect(() => parsePalette('a.txt', 'hello there')).toThrow('a.txt');
    expect(() => parsePalette('a.hex', '')).toThrow();
    expect(() => parsePalette('a.gpl', 'GIMP Palette\n')).toThrow();
  });
  it('writes what it reads, in both formats', () => {
    const colors = ['#ff0000', '#00ff00', '#0000ff'];
    for (const kind of ['hex', 'gpl'] as const) expect(parsePalette(`p.${kind}`, formatPalette(colors, kind, 'pet'))).toEqual(colors);
    expect(parsePalette('p.hex', formatPalette(['#ff000080'], 'hex', 'pet'))).toEqual(['#ff000080']);
  });
  it('takes each pixel of a picture once, in reading order', () => {
    expect(paletteFromImage(pic('#0000ff', 0, '#ff0000', '#0000ff'))).toEqual(['#0000ff', '#ff0000']);
  });
});

describe('a palette in a saved character', () => {
  it('comes back when the pack is opened again, and is absent when never set', () => {
    const rect = (x0: number, y0: number, x1: number, y1: number) => {
      const px = blank(72, 72);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.data[y * 72 + x] = hexToPixel('#123456');
      return px;
    };
    let d = emptyDraft('critter');
    d = setPixels(d, 'body', rect(16, 20, 56, 62));
    d = setPixels(d, 'foot.l', rect(20, 60, 30, 70));
    d = setPixels(d, 'foot.r', rect(40, 60, 50, 70));
    d = setPixels(d, 'eye.l', rect(28, 30, 32, 34));
    const named = { ...d, id: 'pal', name: '팔' };
    const built = buildPack({ ...named, palette: ['#123456', '#ff000080'] });
    expect(built.pack.editor!.palette).toEqual(['#123456', '#ff000080']);
    expect(draftFromPack(built.pack, built.layers).draft.palette).toEqual(['#123456', '#ff000080']);
    const plain = buildPack(named);
    expect(plain.pack.editor!.palette).toBeUndefined();
    expect(draftFromPack(plain.pack, plain.layers).draft.palette).toBeUndefined();
  });
});
