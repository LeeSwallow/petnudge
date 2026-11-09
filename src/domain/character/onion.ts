import type { Clip } from './clips';

// Onion skin (#26): the frames around the one being edited, drawn faint under
// it — the ones before tinted red, after tinted blue, fainter the farther
// they are (`alpha / distance`). The clip's ends are ends: the loop does not
// wrap around to show the last frame before the first.

export type OnionFrame = { index: number; tint: 'prev' | 'next'; alpha: number };
export const ONION_ALPHA = 0.3;

export const onionFrames = (clip: Clip, i: number, opts: { before: 1 | 2 | 3; after: 0 | 1 | 2 | 3; alpha?: number }): OnionFrame[] => {
  const alpha = opts.alpha ?? ONION_ALPHA;
  const out: OnionFrame[] = [];
  const add = (count: number, step: -1 | 1, tint: OnionFrame['tint']) => {
    for (let d = 1; d <= count; d++) {
      const index = i + step * d;
      if (index < 0 || index >= clip.frames.length) break;
      out.push({ index, tint, alpha: alpha / d });
    }
  };
  add(opts.before, -1, 'prev');
  add(opts.after, 1, 'next');
  return out;
};
