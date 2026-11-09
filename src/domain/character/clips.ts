import type { Box } from './pack';
import type { Problem } from './parts';
import { bounds, type Pixels } from './pixels';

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

const LABELS: Record<ClipName, string> = { idle: '대기', walk: '걷기', patted: '쓰다듬기', pouty: '삐짐', poked: '콕', dragged: '끌림', sleep: '잠', celebrate: '축하' };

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
  const label = isClipName(name) ? LABELS[name] : name;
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
