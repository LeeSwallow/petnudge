import type { Box } from '../../domain/character/pack';
import { frameAt, HIT_AREAS, hitToAll, isHitName, setHit, type Clip, type ClipName } from '../../domain/character/clips';
import { isDrawn } from '../../domain/character/parts';
import { onionFrames, type OnionFrame } from '../../domain/character/onion';
import { editClip, editor } from './draft.svelte';

// The 동작 tab's view state (#26): the action being looked at, its frame,
// playback and the onion skin. Not in the draft, not undoable, not saved.
// The preview everywhere plays the chosen action (walk one way or the other).
//
//   motion.clip / motion.frame   the action and the frame shown (frameNow() keeps it on the clip)
//   motion.playing / motion.speed
//   motion.onion                 { on, count: 1–3 frames each way, next: the frames after too }
//   motion.walkWay               which way the preview walks: 'L' (walkL) or 'R'
//   motion.tool                  the canvas tool (TOOLS; 연필 by default): a pixel tool, or 'hit'
//                                (터치 영역, H) to draw touch boxes
//   motion.paint                 the pixel tools' options: { perfect: 픽셀 퍼펙트 (연필, 지우개),
//                                mirror: 좌우 대칭 (연필, 지우개, 채우기), fill: 'area' | 'all', rectFilled }
//   motion.hit                   { area: where new boxes go, box: the chosen box (its index in
//                                that area, on the frame shown) or null, names: areas the user added }

export const SPEEDS = [0.5, 1, 2] as const;

// The canvas tools and their keys (Pixelorama's).
export const TOOLS = [
  { id: 'pencil', label: '연필', key: 'p' },
  { id: 'eraser', label: '지우개', key: 'e' },
  { id: 'fill', label: '채우기', key: 'b' },
  { id: 'picker', label: '스포이트', key: 'o' },
  { id: 'line', label: '직선', key: 'l' },
  { id: 'rect', label: '사각형', key: 's' },
  { id: 'hit', label: '터치 영역', key: 'h' }
] as const;
export type Tool = (typeof TOOLS)[number]['id'];
export type Speed = (typeof SPEEDS)[number];

export const motion = $state({
  clip: 'idle' as ClipName,
  frame: 0,
  playing: false,
  speed: 1 as Speed,
  onion: { on: true, count: 1 as 1 | 2 | 3, next: false },
  walkWay: 'L' as 'L' | 'R',
  tool: 'pencil' as Tool,
  paint: { perfect: true, mirror: false, fill: 'area' as 'area' | 'all', rectFilled: false },
  hit: { area: 'head' as string, box: null as number | null, names: [] as string[] }
});

export const clipNow = (): Clip | undefined => editor.clip(motion.clip);

// The frame shown, kept on the clip (an undo may have taken frames away).
export const frameNow = () => {
  const n = clipNow()?.frames.length ?? 0;
  return n ? Math.max(0, Math.min(n - 1, motion.frame)) : 0;
};

// A character with no part drawn (a sheet only): its template actions have no picture of their own.
export const framesOnly = () => !editor.draft.parts.some(isDrawn);

export const clipKind = (name: ClipName) => {
  const clip = editor.clip(name);
  if (clip) return `프레임 ${clip.frames.length}장`;
  return framesOnly() ? '프레임 없음' : '템플릿';
};

// The state the preview plays.
export const previewState = () => (motion.clip === 'walk' ? `walk${motion.walkWay}` : motion.clip);

// The frames drawn faint under the one shown; none while playing.
export const onionNow = (): OnionFrame[] => {
  const clip = clipNow();
  if (!clip || motion.playing || !motion.onion.on) return [];
  const { count, next } = motion.onion;
  return onionFrames(clip, frameNow(), { before: count, after: next ? count : 0 });
};

// Playback: `elapsed` ms into the clip (at the chosen speed), advanced every
// animation frame; it starts from the frame shown and stops where it is.
let elapsed = 0;
let last = 0;
let raf = 0;
const tick = (now: number) => {
  const clip = clipNow();
  if (!motion.playing || !clip?.frames.length) {
    motion.playing = false;
    return;
  }
  elapsed += (now - last) * motion.speed;
  last = now;
  motion.frame = frameAt(clip, elapsed);
  raf = requestAnimationFrame(tick);
};

export const play = () => {
  const clip = clipNow();
  if (motion.playing || !clip?.frames.length) return;
  elapsed = clip.frames.slice(0, frameNow()).reduce((sum, f) => sum + f.ms, 0);
  last = performance.now();
  motion.playing = true;
  raf = requestAnimationFrame(tick);
};
export const stop = () => {
  motion.playing = false;
  cancelAnimationFrame(raf);
  motion.frame = frameNow();
};
export const togglePlay = () => (motion.playing ? stop() : play());

export const selectClip = (name: ClipName) => {
  stop();
  motion.clip = name;
  motion.frame = 0;
  motion.hit.box = null;
};
export const selectFrame = (i: number) => {
  stop();
  motion.frame = i;
  motion.frame = frameNow();
  motion.hit.box = null;
};
// One frame forward or back, around the ends.
export const step = (by: 1 | -1) => {
  const n = clipNow()?.frames.length ?? 0;
  if (!n) return;
  stop();
  motion.frame = (frameNow() + by + n) % n;
  motion.hit.box = null;
};

// Touch boxes on the frame shown. The areas offered: head, chest, belly, the
// names on the clip's frames and the ones added here.
export const hitAreas = (): string[] => {
  const onFrames = clipNow()?.frames.flatMap((f) => Object.keys(f.hit)) ?? [];
  return [...new Set([...HIT_AREAS, ...onFrames, ...motion.hit.names])];
};
export const hitNow = (): Record<string, Box[]> => clipNow()?.frames[frameNow()]?.hit ?? {};
export const chosenBox = (): Box | undefined => (motion.hit.box === null ? undefined : hitNow()[motion.hit.area]?.[motion.hit.box]);

export const setTool = (tool: Tool) => {
  motion.tool = tool;
  motion.hit.box = null;
};
export const chooseArea = (area: string) => {
  motion.hit.area = area;
  motion.hit.box = null;
};
// A name the user adds (head, tail, leftEar…); false when it is not one.
export const addHitName = (name: string) => {
  if (!isHitName(name)) return false;
  if (!hitAreas().includes(name)) motion.hit.names.push(name);
  chooseArea(name);
  return true;
};
// The boxes of one area on the frame shown; `merge` keeps a drag one undo step.
export const setHitNow = (area: string, boxes: Box[], merge?: string) =>
  editClip(motion.clip, (c) => setHit(c, frameNow(), area, boxes), merge ? { merge, window: Infinity } : undefined);
export const deleteChosenBox = () => {
  const { area, box } = motion.hit;
  if (!chosenBox() || box === null) return;
  setHitNow(area, (hitNow()[area] ?? []).filter((_, j) => j !== box));
  motion.hit.box = null;
};
export const hitOnAllFrames = () => editClip(motion.clip, (c) => hitToAll(c, frameNow()));
