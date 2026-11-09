<script lang="ts">
  import { untrack } from 'svelte';
  import { CLIP_LABELS, CLIP_NAMES, DEFAULT_MS, frameAt, type Clip, type ClipName } from '../../domain/character/clips';
  import { resizeCanvas } from '../../domain/character/placement';
  import { cellCount, gridFromCounts, groundOf, placeOnCanvas, sliceSheet, type SheetGrid } from '../../domain/character/sheet';
  import { Button } from '../components';
  import { imageOf } from './canvas';
  import { editor } from './draft.svelte';
  import { bringInSheet, imports, sheetCanvas, sheetCellIn, sheetCellKey, sheetRows } from './imports.svelte';

  // 시트 불러오기 (#26): one PNG cut on a grid (cell size, or how many cells
  // across and down; margin and gap), shown under the grid at a whole-number
  // zoom. Each row gets an action (or none); its cells that go in become the
  // action's frames. Empty cells are dimmed and left out; a click on a cell
  // puts it in or takes it out. Cells bigger than the canvas grow it first
  // (said before), too big for the limits is refused. One undo step.
  // The sheet is cut a moment after typing stops, and not at all while the
  // grid is too fine (a 4096px sheet in 1px cells is 16M cells).
  // A row with an action plays its cells beside it (미리 재생), each placed on
  // the canvas as the import will place it, 120ms a frame; walk plays as it
  // walks left (the pictures mirrored when they look right). Only while open.

  const VIEW = { w: 560, h: 320, maxZoom: 8 };
  const CUT = { minSide: 8, maxCells: 1024, waitMs: 150 };

  let dialog = $state<HTMLDialogElement>();
  let view = $state<HTMLCanvasElement>();
  const sheet = $derived(imports.sheet);

  let mode = $state<'size' | 'counts'>('size');
  let cellW = $state(1);
  let cellH = $state(1);
  let cols = $state(1);
  let rows = $state(1);
  let x0 = $state(0);
  let y0 = $state(0);
  let gapX = $state(0);
  let gapY = $state(0);
  let actions = $state<Record<number, ClipName | ''>>({});
  let facing = $state<'left' | 'right'>('left');
  let flipped = $state.raw<ReadonlySet<string>>(new Set());
  let error = $state('');

  // A first guess at the cells: the canvas size when the sheet is made of it,
  // square cells when it is one strip, else the whole sheet.
  const start = (w: number, h: number) => {
    const { w: cw, h: ch } = editor.draft.canvas;
    [cellW, cellH] = w % cw === 0 && h % ch === 0 ? [cw, ch] : w % h === 0 ? [h, h] : [w, h];
    cols = Math.max(1, Math.floor(w / cellW));
    rows = Math.max(1, Math.floor(h / cellH));
    mode = 'size';
    x0 = y0 = gapX = gapY = 0;
    actions = {};
    facing = 'left';
    flipped = new Set();
    error = '';
  };

  $effect(() => {
    if (!dialog) return;
    if (sheet && !dialog.open) {
      const { w, h } = sheet.pixels;
      untrack(() => start(w, h));
      dialog.showModal();
    } else if (!sheet && dialog.open) dialog.close();
  });

  // Whole numbers; sizes and counts at least 1 (gridFromCounts divides by them), margins at least 0.
  const atLeast = (n: number, min: number) => (Number.isFinite(n) ? Math.max(min, Math.floor(n)) : min);
  const grid = $derived.by((): SheetGrid => {
    const margin = { x0: atLeast(x0, 0), y0: atLeast(y0, 0), gapX: atLeast(gapX, 0), gapY: atLeast(gapY, 0) };
    if (!sheet) return { cellW: 1, cellH: 1, ...margin };
    if (mode === 'counts') return gridFromCounts(sheet.pixels, atLeast(cols, 1), atLeast(rows, 1), margin);
    return { cellW: atLeast(cellW, 1), cellH: atLeast(cellH, 1), ...margin };
  });
  const tooFine = $derived(grid.cellW < CUT.minSide || grid.cellH < CUT.minSide || (sheet ? cellCount(sheet.pixels, grid) > CUT.maxCells : false));
  // The grid the cells are cut on: `grid` once typing has stopped, none while it is too fine.
  let cut = $state.raw<SheetGrid | null>(null);
  $effect(() => {
    const next = tooFine ? null : grid;
    if (!next) {
      cut = null;
      return;
    }
    const timer = setTimeout(() => (cut = next), CUT.waitMs);
    return () => clearTimeout(timer);
  });
  const cells = $derived(sheet && cut ? sliceSheet(sheet.pixels, cut) : []);
  const rowCount = $derived(cells.length ? cells[cells.length - 1].row + 1 : 0);
  const fit = $derived(sheet && cut ? sheetCanvas(cut) : null);
  const chosen = $derived(sheetRows(cells, actions, facing, flipped));
  const zoom = $derived(sheet ? Math.max(1, Math.min(VIEW.maxZoom, Math.floor(Math.min(VIEW.w / sheet.pixels.w, VIEW.h / sheet.pixels.h)))) : 1);

  // Another grid makes other cells: the clicks on the old ones are forgotten.
  $effect(() => {
    void cut;
    flipped = new Set();
  });

  // The sheet at `zoom`, the grid over it, the cells that stay out dimmed.
  $effect(() => {
    const ctx = view?.getContext('2d');
    if (!ctx || !sheet) return;
    const { w, h, data } = sheet.pixels;
    const source = new OffscreenCanvas(w, h);
    source.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), w, h), 0, 0);
    ctx.clearRect(0, 0, w * zoom, h * zoom);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, w * zoom, h * zoom);
    const g = cut;
    if (!g) return;
    for (const cell of cells) {
      const x = (g.x0 + cell.col * (g.cellW + g.gapX)) * zoom;
      const y = (g.y0 + cell.row * (g.cellH + g.gapY)) * zoom;
      if (!sheetCellIn(cell, flipped)) {
        ctx.fillStyle = 'rgba(20, 16, 28, 0.6)';
        ctx.fillRect(x, y, g.cellW * zoom, g.cellH * zoom);
      }
      ctx.strokeStyle = actions[cell.row] ? '#ffd166' : 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, g.cellW * zoom - 1, g.cellH * zoom - 1);
    }
  });

  // A click on a cell puts it in or takes it out.
  const toggleAt = (e: MouseEvent) => {
    const g = cut;
    if (!g) return;
    const rect = view!.getBoundingClientRect();
    const sx = (e.clientX - rect.left) / zoom;
    const sy = (e.clientY - rect.top) / zoom;
    const cell = cells.find((c) => {
      const x = g.x0 + c.col * (g.cellW + g.gapX);
      const y = g.y0 + c.row * (g.cellH + g.gapY);
      return sx >= x && sx < x + g.cellW && sy >= y && sy < y + g.cellH;
    });
    if (!cell) return;
    const next = new Set(flipped);
    if (!next.delete(sheetCellKey(cell))) next.add(sheetCellKey(cell));
    flipped = next;
  };

  const framesIn = (row: number) => cells.filter((c) => c.row === row && sheetCellIn(c, flipped)).length;
  const cancel = () => {
    imports.sheet = null;
  };
  const ok = () => {
    if (!sheet || !cut) return;
    try {
      bringInSheet(sheet.name, cut, chosen);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  };
  // 미리 재생: each row's cells that go in, placed as importSheetRows will
  // (the canvas grown first, standing on its ground), as a clip.
  const target = $derived.by(() => {
    if (!fit || !('canvas' in fit)) return null;
    const { w, h } = fit.canvas;
    const draft = w === editor.draft.canvas.w && h === editor.draft.canvas.h ? editor.draft : resizeCanvas(editor.draft, w, h).draft;
    return { canvas: fit.canvas, ground: groundOf(draft) };
  });
  const rowClips = $derived.by(() => {
    const out: Record<number, Clip> = {};
    if (!target) return out;
    for (const cell of cells) {
      if (!actions[cell.row] || !sheetCellIn(cell, flipped)) continue;
      const clip = (out[cell.row] ??= { frames: [], loopFrom: 0 });
      clip.frames.push({ pixels: placeOnCanvas(cell.pixels, target.canvas, target.ground), ms: DEFAULT_MS, hit: {} });
    }
    return out;
  });
  const players: Record<number, HTMLCanvasElement> = {};
  $effect(() => {
    const clips = rowClips;
    if (!sheet || !Object.keys(clips).length) return;
    const shown: Record<number, number> = {};
    const began = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      for (const [row, clip] of Object.entries(clips)) {
        const canvas = players[Number(row)];
        const i = frameAt(clip, now - began);
        if (!canvas || shown[Number(row)] === i) continue;
        const px = clip.frames[i].pixels;
        [canvas.width, canvas.height] = [px.w, px.h];
        canvas.getContext('2d')!.putImageData(imageOf(px), 0, 0);
        shown[Number(row)] = i;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  const grows = $derived(fit && 'canvas' in fit && (fit.canvas.w !== editor.draft.canvas.w || fit.canvas.h !== editor.draft.canvas.h) ? fit.canvas : null);
</script>

<dialog bind:this={dialog} class="dialog" data-sheet-dialog aria-labelledby="sheet-dialog-title" oncancel={cancel}>
  {#if sheet}
    <h2 id="sheet-dialog-title">시트 불러오기 <small>{sheet.name} · {sheet.pixels.w}×{sheet.pixels.h}</small></h2>
    <div class="grid-set" role="group" aria-label="격자">
      <span class="modes" role="radiogroup" aria-label="격자 정하기">
        <button type="button" class="toggle" role="radio" data-grid-mode="size" aria-checked={mode === 'size'} onclick={() => (mode = 'size')}>칸 크기</button>
        <button type="button" class="toggle" role="radio" data-grid-mode="counts" aria-checked={mode === 'counts'} onclick={() => (mode = 'counts')}>칸 수</button>
      </span>
      {#if mode === 'size'}
        <label><span>칸</span><input type="number" min="1" data-grid="cellW" bind:value={cellW} /></label>
        <span aria-hidden="true">×</span>
        <label><input type="number" min="1" data-grid="cellH" bind:value={cellH} aria-label="칸 높이" /></label>
      {:else}
        <label><span>가로</span><input type="number" min="1" data-grid="cols" bind:value={cols} /></label>
        <label><span>세로</span><input type="number" min="1" data-grid="rows" bind:value={rows} /></label>
        <small data-grid-cell>칸 {grid.cellW}×{grid.cellH}</small>
      {/if}
      <label><span>여백</span><input type="number" min="0" data-grid="x0" bind:value={x0} aria-label="여백 x" /></label>
      <label><input type="number" min="0" data-grid="y0" bind:value={y0} aria-label="여백 y" /></label>
      <label><span>간격</span><input type="number" min="0" data-grid="gapX" bind:value={gapX} aria-label="간격 x" /></label>
      <label><input type="number" min="0" data-grid="gapY" bind:value={gapY} aria-label="간격 y" /></label>
    </div>

    <div class="view-well">
      <canvas bind:this={view} data-sheet-view width={sheet.pixels.w * zoom} height={sheet.pixels.h * zoom} data-zoom={zoom} onclick={toggleAt} title="칸을 눌러 넣거나 빼요"></canvas>
    </div>

    <ol class="rows" data-sheet-rows>
      {#each { length: rowCount } as _, row (row)}
        <li data-sheet-row={row}>
          <span class="row-name">{row + 1}줄 <small>{framesIn(row)}칸</small></span>
          {#if rowClips[row]}
            <canvas
              class="player"
              bind:this={players[row]}
              data-row-preview={row}
              class:mirrored={actions[row] === 'walk' && facing === 'right'}
              title={actions[row] === 'walk' ? '왼쪽으로 걷는 모습' : '미리 재생'}
            ></canvas>
          {/if}
          <select value={actions[row] ?? ''} data-row-action onchange={(e) => (actions = { ...actions, [row]: e.currentTarget.value as ClipName | '' })}>
            <option value="">없음</option>
            {#each CLIP_NAMES as name (name)}
              <option value={name}>{CLIP_LABELS[name]}</option>
            {/each}
          </select>
          {#if actions[row] && editor.clip(actions[row] as ClipName)}<span class="tag" data-replaces>바꿔요</span>{/if}
          {#if actions[row] === 'walk'}
            <span class="toggles" role="radiogroup" aria-label="걷기 방향">
              <button type="button" class="toggle" role="radio" data-facing="left" aria-checked={facing === 'left'} onclick={() => (facing = 'left')}>왼쪽을 봄</button>
              <button type="button" class="toggle" role="radio" data-facing="right" aria-checked={facing === 'right'} onclick={() => (facing = 'right')}>오른쪽을 봄</button>
            </span>
          {/if}
        </li>
      {/each}
    </ol>

    {#if tooFine}
      <p class="lead error" data-sheet-fine>칸이 너무 작아요 (최소 {CUT.minSide}px, {CUT.maxCells}칸까지)</p>
    {:else if fit && 'error' in fit}
      <p class="lead error" data-sheet-error>{fit.error}</p>
    {:else if grows}
      <p class="lead" data-sheet-grow>캔버스를 {grows.w}×{grows.h}로 키울게요</p>
    {/if}
    {#if error}<p class="lead error" data-sheet-fail>{error}</p>{/if}

    <div class="buttons">
      <Button variant="ghost" data-dialog-cancel onclick={cancel}>취소</Button>
      <Button variant="primary" data-dialog-ok disabled={cut !== grid || !fit || 'error' in fit || !chosen.length} onclick={ok}>불러오기</Button>
    </div>
  {/if}
</dialog>

<style>
  .dialog {
    width: min(640px, 92vw);
    max-height: 90vh;
    padding: 0;
    color: var(--color-ink);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-edge);
    box-shadow: var(--shadow-md) var(--shadow-md) 0 var(--color-shadow);
  }
  .dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
  h2 { margin: 0; padding: var(--space-2); font: var(--type-body) var(--font); border-bottom: var(--stroke-frame) solid var(--color-edge-lo); }
  h2 small, .row-name small, .grid-set small { font: var(--type-small) var(--font-small); color: var(--color-muted); }
  .grid-set { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); padding: var(--space-2) var(--space-2) 0; font: var(--type-small) var(--font-small); color: var(--color-ink-2); }
  .grid-set label { display: flex; align-items: center; gap: 2px; }
  .grid-set label span { color: var(--color-muted); }
  .modes { display: flex; margin-right: var(--space-1); }
  input[type='number'] { width: 52px; font: var(--type-small) var(--font-small); color: var(--color-ink); background: var(--color-well); border: var(--stroke-frame) solid var(--color-shadow); border-radius: 0; padding: 2px; }
  input:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .view-well {
    display: grid;
    place-items: center;
    margin: var(--space-2);
    max-height: 340px;
    overflow: auto;
    background: repeating-conic-gradient(#3a2f4f 0% 25%, #2f2642 0% 50%) 0 0 / 16px 16px;
    border: var(--stroke-frame) solid var(--color-shadow);
  }
  canvas { display: block; image-rendering: pixelated; cursor: pointer; }
  .player { height: 40px; width: auto; cursor: default; background: repeating-conic-gradient(#3a2f4f 0% 25%, #2f2642 0% 50%) 0 0 / 8px 8px; border: 1px solid var(--color-shadow); }
  .player.mirrored { transform: scaleX(-1); }
  .rows { list-style: none; margin: 0; padding: 0 var(--space-2); display: grid; gap: var(--space-1); max-height: 160px; overflow-y: auto; }
  .rows li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
  .row-name { min-width: 64px; font: var(--type-small) var(--font-small); }
  select { font: var(--type-small) var(--font-small); color: var(--color-ink); background: var(--color-well); border: var(--stroke-frame) solid var(--color-shadow); border-radius: 0; padding: 2px; }
  .tag { font: var(--type-small) var(--font-small); color: var(--color-well); background: var(--color-focus); padding: 0 var(--space-1); }
  .toggles { display: flex; }
  .toggle {
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .toggle + .toggle { border-left: none; }
  .toggle[aria-checked='true'] { color: var(--color-well); background: var(--color-focus); }
  .toggle:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .lead { margin: var(--space-2) var(--space-2) 0; font: var(--type-small) var(--font-small); color: var(--color-ink-2); }
  .error { color: var(--color-focus); }
  .buttons { display: flex; justify-content: flex-end; gap: var(--space-2); padding: var(--space-2); border-top: var(--stroke-frame) solid var(--color-edge-lo); }
</style>
