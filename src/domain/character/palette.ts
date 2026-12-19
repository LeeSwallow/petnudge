import type { CharacterDraft } from './parts';
import { pixelToHex, type Pixels } from './pixels';

// The colour chips of a character (#26): what the drawing tools pick from.
// Colours are '#rrggbb', or '#rrggbbaa' when the alpha is below 255; a fully
// transparent pixel is never a colour (the eraser is its own chip).

export const MAX_COLORS = 64;

const HEX = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i;
const normal = (hex: string) => {
  const m = HEX.exec(hex.trim());
  return m ? `#${m[1]}${m[2] && m[2].toLowerCase() !== 'ff' ? m[2] : ''}`.toLowerCase() : null;
};

// Most used first; equal counts keep the order they were met in.
export const colorsOf = (pictures: Pixels[], max = MAX_COLORS): string[] => {
  const count = new Map<number, number>();
  for (const { data } of pictures) for (const p of data) if (p >>> 24) count.set(p, (count.get(p) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, max).map(([p]) => pixelToHex(p));
};

// The chosen palette, or the colours of every part picture (variants too) and clip frame.
export const paletteOf = (draft: CharacterDraft): string[] => {
  if (draft.palette) return draft.palette;
  const pictures = draft.parts.flatMap((p) => [p.pixels, ...Object.values(p.variants ?? {})]);
  for (const clip of Object.values(draft.clips ?? {})) for (const f of clip?.frames ?? []) pictures.push(f.pixels);
  return colorsOf(pictures);
};

export const addColor = (palette: string[], hex: string, at = palette.length): string[] => {
  const color = normal(hex);
  if (!color || palette.includes(color) || palette.length >= MAX_COLORS) return palette;
  const i = Math.max(0, Math.min(palette.length, at));
  return [...palette.slice(0, i), color, ...palette.slice(i)];
};

export const removeColor = (palette: string[], i: number): string[] => (i in palette ? palette.filter((_, k) => k !== i) : palette);

export const moveColor = (palette: string[], from: number, to: number): string[] => {
  if (!(from in palette) || from === to) return palette;
  const rest = palette.filter((_, k) => k !== from);
  const at = Math.max(0, Math.min(rest.length, to));
  return [...rest.slice(0, at), palette[from], ...rest.slice(at)];
};

// Each colour once; alpha 00 is left out (it would be a transparent chip that is not the eraser).
const seeThrough = (c: string) => c.length === 9 && c.endsWith('00');
const unique = (colors: Iterable<string | null>) => [...new Set([...colors].filter((c): c is string => c !== null && !seeThrough(c)))];

// .hex (Lospec: one rrggbb per line, '#' optional) or .gpl (GIMP: a header,
// then 'R G B name' lines). Judged by what is inside; the name only helps the message.
export const parsePalette = (name: string, text: string): string[] => {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim());
  const fail = () => new Error(`${name}은 .hex나 .gpl 팔레트 파일이 아니에요`);
  let colors: string[];
  if (/^GIMP Palette\b/.test(lines[0])) {
    colors = unique(lines.slice(1).flatMap((line) => {
      const m = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/.exec(line);
      return m && [m[1], m[2], m[3]].every((n) => Number(n) <= 255) ? [normal(`#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`)] : [];
    }));
  } else {
    const body = lines.filter((l) => l && !l.startsWith(';'));
    if (!body.length || body.some((l) => !HEX.test(l))) throw fail();
    colors = unique(body.map(normal));
  }
  if (!colors.length) throw fail();
  return colors;
};

// Each pixel one colour, left to right, top to bottom, the same colour once.
export const paletteFromImage = (px: Pixels): string[] => {
  const seen = new Set<number>();
  for (const p of px.data) if (p >>> 24) seen.add(p);
  return [...seen].map(pixelToHex);
};

export const formatPalette = (palette: string[], kind: 'hex' | 'gpl', title: string): string => {
  if (kind === 'hex') return palette.map((c) => c.slice(1)).join('\n') + '\n';
  const rows = palette.map((c) => {
    const n = parseInt(c.slice(1, 7), 16);
    return `${n >> 16}\t${(n >> 8) & 255}\t${n & 255}\t${c.slice(1, 7)}`;
  });
  return ['GIMP Palette', `Name: ${title.replace(/[\r\n]+/g, ' ')}`, 'Columns: 8', '#', ...rows, ''].join('\n');
};
