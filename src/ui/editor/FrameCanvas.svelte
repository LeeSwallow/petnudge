<script lang="ts">
  import { dragBox, hitColor, type BoxHandle, type ClipName } from '../../domain/character/clips';
  import type { Box } from '../../domain/character/pack';
  import { fill, moveStroke, pick, renderStroke, startStroke, type Stroke } from '../../domain/character/paint';
  import type { Pixels } from '../../domain/character/pixels';
  import { composite } from '../../domain/character/placement';
  import { dragOffset, drawChecker, imageOf, pixelAt } from './canvas';
  import { editor, paintFrame } from './draft.svelte';
  import { HANDLE, handlesOf, onHandle } from './handles';
  import { pickColor, slotColor } from './palette.svelte';
  import { chosenBox, clipNow, frameNow, framesOnly, hitNow, motion, onionNow, setHitNow, stop } from './motion.svelte';

  // The 동작 tab's canvas (#26): the frame shown, at the largest whole-number
  // zoom that fits (at most the top bar's), over the checkerboard, with a 1px
  // pixel grid. The onion skin goes under it: the frames before tinted red,
  // after tinted blue, fainter the farther they are; it is drawn here only,
  // never in the preview. An action without frames shows the parts at rest
  // (a character of frames only: its first idle frame).
  //
  // The frame's touch boxes lie on top, drawn in screen pixels so the art shows
  // through and is never changed: each box filled 25% in its area's colour with
  // a 1px solid outline; the chosen box 40% with corner handles. With the
  // 터치 영역 tool (H) a drag on an empty spot draws a box for the area chosen,
  // a drag on a box moves it, on a handle resizes it; one drag is one undo
  // step. With any other tool the boxes show as faint outlines only. A box
  // too small to keep its middle free of the handles moves by any press.
  //
  // The pixel tools (paint.ts) paint the frame shown: left button with the main
  // colour, right with the second; 지우개 always erases. A stroke of 연필 or
  // 지우개 gathers the pixels passed (the gaps between moves filled in), makes
  // them pixel-perfect when that is on, and paints them again over the frame as
  // it was when the stroke began, so a corner taken back leaves nothing behind.
  // Shift turns 연필 into a line; Alt+click picks a colour with any tool. Each
  // stroke is one undo step; nothing is painted while playing, and the frame's
  // touch boxes stay as they are.

  let { zoom: maxZoom }: { zoom: number } = $props();

  const TINTS = { prev: 'rgba(255, 70, 70, 0.6)', next: 'rgba(70, 140, 255, 0.6)' } as const;
  // The grid only once a pixel is big enough to see it between the lines.
  const GRID_FROM = 4;
  // Box fill (chosen box: CHOSEN), outlines with another tool, handle size in screen pixels.
  const FILL = 0.25;
  const CHOSEN = 0.4;
  const FAINT = 0.35;

  let art = $state<HTMLCanvasElement>();
  let grid = $state<HTMLCanvasElement>();
  let hits = $state<HTMLCanvasElement>();
  let boxW = $state(0);
  let boxH = $state(0);
  const W = $derived(editor.draft.canvas.w);
  const H = $derived(editor.draft.canvas.h);
  const zoom = $derived(boxW && boxH ? Math.max(1, Math.min(maxZoom, Math.floor(Math.min(boxW / W, boxH / H)))) : 1);

  const clip = $derived(clipNow());
  const index = $derived(frameNow());
  const onion = $derived(onionNow());
  const still = $derived.by((): Pixels | undefined => {
    if (clip) return undefined;
    const idle = editor.clip('idle')?.frames[0]?.pixels;
    return framesOnly() && idle ? idle : composite(editor.draft);
  });

  const scratch = document.createElement('canvas');
  const tinted = document.createElement('canvas');
  const sized = (c: HTMLCanvasElement) => {
    if (c.width !== W || c.height !== H) [c.width, c.height] = [W, H];
    return c.getContext('2d')!;
  };

  $effect(() => {
    const ctx = art?.getContext('2d');
    if (!ctx) return;
    drawChecker(ctx, W, H);
    const s = sized(scratch);
    const t = sized(tinted);
    // Farthest first, so the nearer frames lie over them.
    for (const o of [...onion].reverse()) {
      const frame = clip?.frames[o.index];
      if (!frame) continue;
      t.globalCompositeOperation = 'copy';
      t.putImageData(imageOf(frame.pixels), 0, 0);
      t.globalCompositeOperation = 'source-atop';
      t.fillStyle = TINTS[o.tint];
      t.fillRect(0, 0, W, H);
      ctx.globalAlpha = o.alpha;
      ctx.drawImage(tinted, 0, 0);
    }
    ctx.globalAlpha = 1;
    const shown = clip?.frames[index]?.pixels ?? still;
    if (!shown) return;
    s.putImageData(imageOf(shown), 0, 0);
    ctx.drawImage(scratch, 0, 0);
  });

  // The pixel grid, 1px lines in screen pixels.
  $effect(() => {
    const ctx = grid?.getContext('2d');
    if (!ctx) return;
    const [w, h, z] = [W * zoom, H * zoom, zoom];
    ctx.clearRect(0, 0, w, h);
    if (z < GRID_FROM) return;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let x = z; x < w; x += z) ctx.fillRect(x, 0, 1, h);
    for (let y = z; y < h; y += z) ctx.fillRect(0, y, w, 1);
  });

  // The touch boxes, in screen pixels: the chosen one last, over the others.
  const editing = $derived(motion.tool === 'hit' && Boolean(clip));
  const painting = $derived(motion.tool !== 'hit' && Boolean(clip));
  const screenBox = (b: Box, z: number) => [b[0] * z, b[1] * z, (b[2] - b[0]) * z, (b[3] - b[1]) * z] as const;
  $effect(() => {
    const ctx = hits?.getContext('2d');
    if (!ctx) return;
    const z = zoom;
    ctx.clearRect(0, 0, W * z, H * z);
    if (!clip) return;
    const hit = hitNow();
    const chosen = editing ? chosenBox() : undefined;
    const draw = (b: Box, color: string, fill: number) => {
      const [x, y, w, h] = screenBox(b, z);
      if (fill) {
        ctx.globalAlpha = fill;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
      }
      ctx.globalAlpha = editing ? 1 : FAINT;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    };
    for (const [area, boxes] of Object.entries(hit)) for (const b of boxes) if (b !== chosen) draw(b, hitColor(area), editing ? FILL : 0);
    ctx.globalAlpha = 1;
    if (!chosen) return;
    const color = hitColor(motion.hit.area);
    draw(chosen, color, CHOSEN);
    ctx.globalAlpha = 1;
    for (const [, x, y] of handles(chosen, z)) {
      ctx.fillStyle = '#0b0918';
      ctx.fillRect(x, y, HANDLE, HANDLE);
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, HANDLE - 2, HANDLE - 2);
    }
  });

  // What is under a point on the overlay: a handle of the chosen box, a box
  // (the chosen area's first), or nothing.
  const under = (sx: number, sy: number): { area: string; index: number; handle: BoxHandle } | null => {
    const chosen = chosenBox();
    if (chosen && motion.hit.box !== null) {
      for (const [handle, x, y] of handlesOf(chosen, zoom).reverse()) {
        if (onHandle([x, y], sx, sy)) return { area: motion.hit.area, index: motion.hit.box, handle };
      }
    }
    const [px, py] = [Math.floor(sx / zoom), Math.floor(sy / zoom)];
    const areas = Object.entries(hitNow()).sort(([a], [b]) => Number(b === motion.hit.area) - Number(a === motion.hit.area));
    for (const [area, boxes] of areas) {
      const index = boxes.findIndex((b) => px >= b[0] && px < b[2] && py >= b[1] && py < b[3]);
      if (index >= 0) return { area, index, handle: 'move' };
    }
    return null;
  };
  const CURSORS: Record<BoxHandle, string> = { move: 'move', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };
  let cursor = $state('crosshair');

  // A drag: a box moved or resized from where it started, or a new box drawn
  // from the pixel pressed. Each is one undo step (merged under its id).
  type Drag = { kind: 'box'; area: string; index: number; handle: BoxHandle; start: Box; from: [number, number]; at: [number, number] } | { kind: 'new'; area: string; base: Box[]; from: [number, number]; to: [number, number] };
  let drag: (Drag & { id: string }) | null = null;
  let drags = 0;

  const local = (e: PointerEvent) => {
    const r = hits!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const capture = (e: PointerEvent) => {
    try {
      hits!.setPointerCapture(e.pointerId);
    } catch {
      // a synthetic pointer (the editor check) cannot be captured
    }
  };

  // The stroke under way (paint.ts) and where it paints.
  let stroke: (Stroke & { clip: ClipName; frame: number; id: string }) | null = null;
  let strokes = 0;
  const MIRRORED = new Set(['pencil', 'eraser', 'fill']);

  const paintStroke = (s: NonNullable<typeof stroke>) => paintFrame(s.clip, s.frame, renderStroke(s), s.id);
  const paintDown = (e: PointerEvent) => {
    const frame = clip?.frames[index];
    if (!frame || motion.playing || (e.button !== 0 && e.button !== 2)) return;
    e.preventDefault();
    const at = pixelAt(e.clientX, e.clientY, hits!.getBoundingClientRect(), zoom);
    const which = e.button === 2 ? 'secondary' : 'primary';
    if (e.altKey || motion.tool === 'picker') {
      pickColor(pick(frame.pixels, at), which);
      return;
    }
    const tool = motion.tool === 'pencil' && e.shiftKey ? 'line' : motion.tool;
    const color = tool === 'eraser' ? 0 : slotColor(editor.colors[which]);
    const { perfect, mirror, fill: mode, rectFilled } = motion.paint;
    const mirrored = mirror && MIRRORED.has(motion.tool) ? { x: true } : undefined;
    const id = `${motion.clip}:${index}:${++strokes}`;
    if (tool === 'fill') {
      paintFrame(motion.clip, index, fill(frame.pixels, at, color, mode, mirrored), id);
      return;
    }
    if (tool === 'picker' || tool === 'hit') return;
    capture(e);
    stroke = { ...startStroke({ kind: tool, base: frame.pixels, color, mirror: mirrored, perfect, filled: rectFilled }, at), clip: motion.clip, frame: index, id };
    paintStroke(stroke);
  };
  const paintMove = (e: PointerEvent) => {
    if (!stroke) return;
    const at = pixelAt(e.clientX, e.clientY, hits!.getBoundingClientRect(), zoom);
    stroke = { ...stroke, ...moveStroke(stroke, at) };
    paintStroke(stroke);
  };

  const onpointerdown = (e: PointerEvent) => {
    if (!hits) return;
    if (painting || (e.altKey && clip)) return paintDown(e);
    if (e.button !== 0 || !editing) return;
    e.preventDefault();
    if (motion.playing) stop();
    capture(e);
    const id = `hit:${++drags}`;
    const found = under(...(local(e) as [number, number]));
    if (found) {
      motion.hit.area = found.area;
      motion.hit.box = found.index;
      const start = hitNow()[found.area][found.index];
      drag = { kind: 'box', ...found, start: [...start] as Box, from: [e.clientX, e.clientY], at: [0, 0], id };
      return;
    }
    motion.hit.box = null;
    const p = pixelAt(e.clientX, e.clientY, hits.getBoundingClientRect(), zoom);
    const area = motion.hit.area;
    drag = { kind: 'new', area, base: [...(hitNow()[area] ?? [])], from: p, to: p, id };
  };
  const onpointermove = (e: PointerEvent) => {
    if (hits && stroke) return paintMove(e);
    if (!hits || !editing) return;
    if (!drag) {
      const found = under(...(local(e) as [number, number]));
      cursor = found ? CURSORS[found.handle] : 'crosshair';
      return;
    }
    if (drag.kind === 'box') {
      const at = dragOffset(drag.from[0], drag.from[1], e.clientX, e.clientY, zoom);
      if (at[0] === drag.at[0] && at[1] === drag.at[1]) return;
      drag.at = at;
      const boxes = [...(hitNow()[drag.area] ?? [])];
      if (!boxes[drag.index]) return;
      boxes[drag.index] = dragBox(drag.start, drag.handle, at[0], at[1], { w: W, h: H });
      setHitNow(drag.area, boxes, drag.id);
      return;
    }
    const [x, y] = pixelAt(e.clientX, e.clientY, hits.getBoundingClientRect(), zoom).map((v, i) => Math.max(0, Math.min((i ? H : W) - 1, v)));
    if (x === drag.to[0] && y === drag.to[1]) return;
    drag.to = [x, y];
    const [fx, fy] = drag.from.map((v, i) => Math.max(0, Math.min((i ? H : W) - 1, v)));
    const box: Box = [Math.min(fx, x), Math.min(fy, y), Math.max(fx, x) + 1, Math.max(fy, y) + 1];
    setHitNow(drag.area, [...drag.base, box], drag.id);
    motion.hit.box = drag.base.length;
  };
  const onpointerup = () => {
    drag = null;
    stroke = null;
  };
</script>

<div class="well" bind:clientWidth={boxW} bind:clientHeight={boxH}>
  <div class="stage" style:left="{Math.floor((boxW - W * zoom) / 2)}px" style:top="{Math.floor((boxH - H * zoom) / 2)}px" style:width="{W * zoom}px" style:height="{H * zoom}px">
    <canvas
      bind:this={art}
      data-frame-canvas
      data-zoom={zoom}
      data-frame={clip ? index : ''}
      data-onion={onion.map((o) => o.index).join(',')}
      width={W}
      height={H}
      style:width="{W * zoom}px"
      style:height="{H * zoom}px"
      aria-label="프레임 캔버스 {W}×{H}, {zoom}배 확대"
    ></canvas>
    <canvas bind:this={grid} class="grid" data-frame-grid width={W * zoom} height={H * zoom} aria-hidden="true"></canvas>
    <canvas
      bind:this={hits}
      class="hits"
      data-hit-canvas
      data-tool={motion.tool}
      data-hit-area={motion.hit.area}
      data-hit-box={motion.hit.box ?? ''}
      width={W * zoom}
      height={H * zoom}
      style:cursor={editing ? cursor : painting ? 'crosshair' : null}
      aria-label={editing ? '터치 상자' : '그리기'}
      {onpointerdown}
      oncontextmenu={(e) => e.preventDefault()}
      {onpointermove}
      {onpointerup}
      onpointercancel={onpointerup}
    ></canvas>
  </div>
</div>

<style>
  /* The stage sits over the well, so its size never changes the box it is fitted
     to; it is placed in whole pixels so the grid stays sharp. */
  .well { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--color-well); }
  .stage { position: absolute; }
  canvas { display: block; image-rendering: pixelated; }
  .grid, .hits { position: absolute; inset: 0; }
  .grid { pointer-events: none; }
  .hits { touch-action: none; }
</style>
