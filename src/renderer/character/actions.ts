import type { Box, CharacterPack } from './pack';

// Interactions ('actions', typed in src/domain/character/pack.ts) are data in
// the pack: where they trigger, which state plays, for how long, with what
// effect and what she says. Adding one is a pack change only.
export type { ActionDef, Fx } from './pack';

const inside = (boxes: Box[], x: number, y: number) =>
  boxes.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);

// Hit area under a point in frame pixels (first match in pack order). Areas
// given as layers match the body part on top there (`layerAt`).
export const areaAt = (pack: CharacterPack, x: number, y: number, layerAt?: (x: number, y: number) => string | undefined) => {
  const layer = layerAt?.(x, y);
  return Object.entries(pack.hitAreas ?? {}).find(([, area]) => (Array.isArray(area) ? inside(area, x, y) : layer !== undefined && area.layers.includes(layer)))?.[0];
};

// The action an area triggers; `tapOnly` limits it to left-click actions.
export const actionForArea = (pack: CharacterPack, area: string | undefined, tapOnly = false) =>
  area ? Object.entries(pack.actions ?? {}).find(([, a]) => a.area === area && (!tapOnly || a.tap))?.[0] : undefined;

export const menuActions = (pack: CharacterPack) =>
  Object.entries(pack.actions ?? {})
    .filter(([, a]) => a.menu)
    .map(([id, a]) => ({ id, label: a.label }));

// A line to say, never the same one twice in a row.
export const pickLine = (lines: string[] | undefined, last: string | undefined, random = Math.random) => {
  if (!lines?.length) return undefined;
  const pool = lines.length > 1 ? lines.filter((l) => l !== last) : lines;
  return pool[Math.floor(random() * pool.length)];
};

// Hit area under a point for a pose that carries its own boxes (first match in
// object order). x, y are in sprite coordinates; the pose is drawn at (dx, dy)
// and mirrored across a frame `w` wide when flipped.
export const hitInPose = (hit: Record<string, Box[]>, x: number, y: number, view: { dx: number; dy: number; flip: boolean; w: number }) => {
  const fx = view.flip ? view.w - 1 - Math.floor(x - view.dx) : Math.floor(x - view.dx);
  const fy = Math.floor(y - view.dy);
  return Object.entries(hit).find(([, boxes]) => inside(boxes, fx, fy))?.[0];
};
