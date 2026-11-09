<script lang="ts">
  import type { Pixels } from '../../domain/character/pixels';
  import { composite } from '../../domain/character/placement';
  import { drawChecker, imageOf } from './canvas';
  import { editor } from './draft.svelte';
  import { clipNow, frameNow, framesOnly, onionNow } from './motion.svelte';

  // The 동작 tab's canvas (#26): the frame shown, at the largest whole-number
  // zoom that fits (at most the top bar's), over the checkerboard, with a 1px
  // pixel grid. The onion skin goes under it: the frames before tinted red,
  // after tinted blue, fainter the farther they are; it is drawn here only,
  // never in the preview. An action without frames shows the parts at rest
  // (a character of frames only: its first idle frame).

  let { zoom: maxZoom }: { zoom: number } = $props();

  const TINTS = { prev: 'rgba(255, 70, 70, 0.6)', next: 'rgba(70, 140, 255, 0.6)' } as const;
  // The grid only once a pixel is big enough to see it between the lines.
  const GRID_FROM = 4;

  let art = $state<HTMLCanvasElement>();
  let grid = $state<HTMLCanvasElement>();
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
  </div>
</div>

<style>
  /* The stage sits over the well, so its size never changes the box it is fitted
     to; it is placed in whole pixels so the grid stays sharp. */
  .well { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--color-well); }
  .stage { position: absolute; }
  canvas { display: block; image-rendering: pixelated; }
  .grid { position: absolute; inset: 0; pointer-events: none; }
</style>
