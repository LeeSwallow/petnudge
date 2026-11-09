import type { Box } from './pack';
import type { Problem } from './parts';
import { bounds, type Pixels } from './pixels';
import { placeOnCanvas } from './sheet';

// Frame clips (#26): an action drawn as whole pictures, one per frame, instead
// of the template moving the parts. Each frame carries its own touch boxes,
// since the part layers are not drawn under a whole picture. buildPack turns
// a clip into whole poses and a state.

// The actions a clip can replace: the template states (walk is one clip for walkL and walkR).
export const CLIP_NAMES = ['idle', 'walk', 'patted', 'pouty', 'poked', 'dragged', 'sleep', 'celebrate'] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

export type ClipFrame = { pixels: Pixels; ms: number; hit: Record<string, Box[]> };
// frames[0..loopFrom) play once (start), frames[loopFrom..] loop.
// `facing`: the way the pictures look (walk only); the other way is mirrored.
export type Clip = { frames: ClipFrame[]; loopFrom: number; facing?: 'left' | 'right' };

export const DEFAULT_MS = 120;
export const MS_LIMITS = [20, 5000] as const;

export const CLIP_LABELS: Record<ClipName, string> = { idle: '대기', walk: '걷기', patted: '쓰다듬기', pouty: '삐짐', poked: '콕', dragged: '끌림', sleep: '잠', celebrate: '축하' };

const isClipName = (name: string): name is ClipName => (CLIP_NAMES as readonly string[]).includes(name);

// Touch boxes from the picture's outline, top to bottom: head 40%, chest 30%
// (rounded down, in whole numbers so 30 rows give 9, not 8.999…), belly the
// rest. The head always gets a row (patting needs it); empty boxes are left out.
export const autoHit = (px: Pixels): Record<string, Box[]> => {
  const box = bounds(px);
  if (!box) return {};
  const [x0, y0, x1, y1] = box;
  const height = y1 - y0;
  const neck = Math.min(y1, y0 + Math.max(1, Math.floor((height * 4) / 10)));
  const waist = Math.min(y1, neck + Math.floor((height * 3) / 10));
  const out: Record<string, Box[]> = { head: [[x0, y0, x1, neck]] };
  if (waist > neck) out.chest = [[x0, neck, x1, waist]];
  if (y1 > waist) out.belly = [[x0, waist, x1, y1]];
  return out;
};

const boxInside = (b: Box, w: number, h: number) =>
  Array.isArray(b) && b.length === 4 && b.every(Number.isInteger) && b[0] >= 0 && b[0] < b[2] && b[2] <= w && b[1] >= 0 && b[1] < b[3] && b[3] <= h;

// What keeps the clip from being built, each with a message for the user. Empty when it can be.
export const clipProblems = (name: string, clip: Clip, canvas: { w: number; h: number }): Problem[] => {
  const { w, h } = canvas;
  const label = isClipName(name) ? CLIP_LABELS[name] : name;
  const problem = (message: string): Problem => ({ code: 'clip', message });
  if (!isClipName(name)) return [problem(`알 수 없는 동작이에요: ${name}`)];
  const { frames } = clip;
  if (!frames.length) return [problem(`${label} 동작에 프레임이 없어요`)];
  const out: Problem[] = [];
  if (frames.some((f) => f.pixels.w !== w || f.pixels.h !== h)) out.push(problem(`${label} 프레임은 캔버스(${w}×${h}) 크기여야 해요`));
  if (frames.some((f) => !Number.isInteger(f.ms) || f.ms < MS_LIMITS[0] || f.ms > MS_LIMITS[1])) out.push(problem(`${label} 프레임 시간은 ${MS_LIMITS.join('~')}ms예요`));
  if (!Number.isInteger(clip.loopFrom) || clip.loopFrom < 0 || clip.loopFrom >= frames.length) out.push(problem(`${label} 동작의 반복 시작이 프레임 밖이에요`));
  if (frames.some((f) => Object.values(f.hit).some((boxes) => !boxes.every((b) => boxInside(b, w, h))))) out.push(problem(`${label} 터치 상자가 프레임 밖에 있어요`));
  return out;
};

// Editing a clip: each answers a new clip and leaves the one given alone.

const clampMs = (ms: number) => Math.min(MS_LIMITS[1], Math.max(MS_LIMITS[0], Math.round(ms)));
const onFrame = (i: number, count: number) => Math.max(0, Math.min(count - 1, i));
const copyHit = (hit: Record<string, Box[]>): Record<string, Box[]> =>
  Object.fromEntries(Object.entries(hit).map(([area, boxes]) => [area, boxes.map((b) => [...b] as Box)]));

// Cut sheet cells as frames: each stood on the ground in the middle of the
// canvas, with touch boxes from its outline; the whole clip loops.
export const clipFromCells = (cells: Pixels[], canvas: { w: number; h: number }, ground: number, ms = DEFAULT_MS): Clip => ({
  frames: cells.map((cell) => {
    const pixels = placeOnCanvas(cell, canvas, ground);
    return { pixels, ms: clampMs(ms), hit: autoHit(pixels) };
  }),
  loopFrom: 0
});

// The frame at `from` taken out and put back at `to` (the loop start stays where it was).
export const moveFrame = (clip: Clip, from: number, to: number): Clip => {
  const n = clip.frames.length;
  if (from < 0 || from >= n) return clip;
  const at = onFrame(to, n);
  if (at === from) return clip;
  const frames = [...clip.frames];
  const [frame] = frames.splice(from, 1);
  frames.splice(at, 0, frame);
  return { ...clip, frames };
};

// A copy of frame i (its own touch boxes) right after it.
export const duplicateFrame = (clip: Clip, i: number): Clip => {
  const frame = clip.frames[i];
  if (!frame) return clip;
  const copy: ClipFrame = { pixels: { ...frame.pixels, data: frame.pixels.data.slice() }, ms: frame.ms, hit: copyHit(frame.hit) };
  return { ...clip, frames: [...clip.frames.slice(0, i + 1), copy, ...clip.frames.slice(i + 1)] };
};

// Frame i out. The loop starts on the same frame as before, or on the last one.
export const removeFrame = (clip: Clip, i: number): Clip => {
  if (!clip.frames[i]) return clip;
  const frames = clip.frames.filter((_, j) => j !== i);
  const loopFrom = i < clip.loopFrom ? clip.loopFrom - 1 : clip.loopFrom;
  return { ...clip, frames, loopFrom: frames.length ? onFrame(loopFrom, frames.length) : 0 };
};

// One frame's time, or every frame's ('all'), in whole ms within MS_LIMITS.
export const setFrameMs = (clip: Clip, i: number | 'all', ms: number): Clip => {
  const time = clampMs(ms);
  return { ...clip, frames: clip.frames.map((f, j) => (i === 'all' || i === j ? { ...f, ms: time } : f)) };
};

// The first frame of the looping part, kept on a frame.
export const setLoopFrom = (clip: Clip, i: number): Clip => ({ ...clip, loopFrom: clip.frames.length ? onFrame(Math.round(i), clip.frames.length) : 0 });

// The frame showing `elapsedMs` into the clip, as the pet's timeline plays a
// state (src/renderer/character/timeline.ts): the start once, then the loop.
export const frameAt = (clip: Clip, elapsedMs: number): number => {
  const { frames } = clip;
  if (!frames.length) return 0;
  const loopFrom = onFrame(clip.loopFrom, frames.length);
  let t = Math.max(0, elapsedMs);
  for (let i = 0; i < loopFrom; i++) {
    if (t < frames[i].ms) return i;
    t -= frames[i].ms;
  }
  const loop = frames.slice(loopFrom).reduce((sum, f) => sum + f.ms, 0);
  if (loop > 0) t %= loop;
  for (let i = loopFrom; i < frames.length; i++) {
    if (t < frames[i].ms) return i;
    t -= frames[i].ms;
  }
  return loopFrom;
};

// Touch boxes, drawn per frame (#26). Areas are head, chest and belly, or a
// name the user adds. The colours are the design tokens long, break and goal
// (src/ui/theme/tokens.ts; the domain cannot import the UI); an added name is ink-2.
export const HIT_AREAS = ['head', 'chest', 'belly'] as const;
export const HIT_COLORS: Record<(typeof HIT_AREAS)[number], string> = { head: '#ff6fae', chest: '#8fc7ff', belly: '#f7f26b' };
export const HIT_OTHER_COLOR = '#c9c0e6';
export const hitColor = (area: string) => (HIT_COLORS as Record<string, string>)[area] ?? HIT_OTHER_COLOR;
export const isHitName = (name: string) => /^[a-z][a-zA-Z0-9]{0,15}$/.test(name);

export type BoxHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// A box dragged by a corner or (move) as a whole, by dx, dy canvas pixels:
// kept inside the canvas and at least 1×1.
export const dragBox = ([x0, y0, x1, y1]: Box, handle: BoxHandle, dx: number, dy: number, canvas: { w: number; h: number }): Box => {
  const { w, h } = canvas;
  if (handle === 'move') {
    const nx = clamp(x0 + dx, 0, w - (x1 - x0));
    const ny = clamp(y0 + dy, 0, h - (y1 - y0));
    return [nx, ny, nx + (x1 - x0), ny + (y1 - y0)];
  }
  const left = handle === 'nw' || handle === 'sw';
  const top = handle === 'nw' || handle === 'ne';
  return [
    left ? clamp(x0 + dx, 0, x1 - 1) : x0,
    top ? clamp(y0 + dy, 0, y1 - 1) : y0,
    left ? x1 : clamp(x1 + dx, x0 + 1, w),
    top ? y1 : clamp(y1 + dy, y0 + 1, h)
  ];
};

// Frame i's boxes for one area; none ([]) takes the area out.
export const setHit = (clip: Clip, i: number, area: string, boxes: Box[]): Clip => {
  const frame = clip.frames[i];
  if (!frame) return clip;
  const { [area]: _, ...rest } = frame.hit;
  const hit = boxes.length ? { ...rest, [area]: boxes.map((b) => [...b] as Box) } : rest;
  return { ...clip, frames: clip.frames.map((f, j) => (j === i ? { ...f, hit } : f)) };
};

// Frame i's boxes put on every frame (모든 프레임에 적용).
export const hitToAll = (clip: Clip, i: number): Clip => {
  const frame = clip.frames[i];
  if (!frame) return clip;
  return { ...clip, frames: clip.frames.map((f) => ({ ...f, hit: copyHit(frame.hit) })) };
};
