<script lang="ts">
  import { DEFAULT_MS, duplicateFrame, MS_LIMITS, moveFrame, removeFrame, setFrameMs, setLoopFrom, type Clip } from '../../domain/character/clips';
  import { EmptyState } from '../components';
  import { imageOf } from './canvas';
  import { editClip, editor } from './draft.svelte';
  import { clipNow, frameNow, motion, selectFrame } from './motion.svelte';

  // The 동작 tab's frame row (#26): a thumbnail and a time (ms) per frame.
  // Drag a frame to move it, 복제 / 지우기 act on the chosen frame, a time can
  // be set for every frame at once. The 반복 mark sits before the first frame
  // that loops (the ones before it play once): drag it, or ←/→ on it. Every
  // change is one undo step.

  const THUMB_H = 48;

  const clip = $derived(clipNow());
  const index = $derived(frameNow());
  const W = $derived(editor.draft.canvas.w);
  const H = $derived(editor.draft.canvas.h);
  const sum = (frames: Clip['frames']) => frames.reduce((n, f) => n + f.ms, 0);
  const total = $derived(clip ? sum(clip.frames) : 0);
  const start = $derived(clip ? sum(clip.frames.slice(0, clip.loopFrom)) : 0);

  let list = $state<HTMLOListElement>();
  const cells = () => [...(list?.querySelectorAll<HTMLElement>('[data-timeline-frame]') ?? [])];

  const thumb = (canvas: HTMLCanvasElement, pixels: Clip['frames'][number]['pixels']) => {
    const draw = (px: typeof pixels) => {
      [canvas.width, canvas.height] = [px.w, px.h];
      canvas.getContext('2d')!.putImageData(imageOf(px), 0, 0);
    };
    draw(pixels);
    return { update: draw };
  };

  const capture = (el: Element, e: PointerEvent) => {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // a synthetic pointer (the editor check) cannot be captured
    }
  };

  // Moving a frame: where it would land while the pointer is down (null: not moved yet).
  let drag = $state<{ from: number; to: number | null } | null>(null);
  // The frame index the pointer is over: the cell under it, or the nearest end.
  const slotAt = (x: number) => {
    const all = cells();
    const i = all.findIndex((c) => x < c.getBoundingClientRect().right);
    return i < 0 ? all.length - 1 : i;
  };
  const onframedown = (e: PointerEvent, i: number) => {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('input'))) return;
    selectFrame(i);
    drag = { from: i, to: null };
    capture(e.currentTarget as Element, e);
  };
  const onframemove = (e: PointerEvent) => {
    if (!drag) return;
    const to = slotAt(e.clientX);
    if (drag.to !== null || to !== drag.from) drag = { ...drag, to };
  };
  const onframeup = () => {
    if (!drag) return;
    const { from, to } = drag;
    drag = null;
    if (to === null || to === from) return;
    editClip(motion.clip, (c) => moveFrame(c, from, to));
    selectFrame(to);
  };

  // The 반복 mark: dragged to the gap before a frame.
  let loopDrag = $state<number | null>(null);
  const gapAt = (x: number) => {
    const all = cells();
    let best = 0;
    all.forEach((c, i) => {
      if (Math.abs(x - c.getBoundingClientRect().left) < Math.abs(x - all[best].getBoundingClientRect().left)) best = i;
    });
    return best;
  };
  const onloopdown = (e: PointerEvent) => {
    if (e.button !== 0 || !clip) return;
    e.stopPropagation();
    loopDrag = clip.loopFrom;
    capture(e.currentTarget as Element, e);
  };
  const onloopmove = (e: PointerEvent) => {
    if (loopDrag !== null) loopDrag = gapAt(e.clientX);
  };
  const onloopup = () => {
    if (loopDrag === null) return;
    const at = loopDrag;
    loopDrag = null;
    editClip(motion.clip, (c) => setLoopFrom(c, at));
  };
  const onloopkey = (e: KeyboardEvent) => {
    if (!clip || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    e.stopPropagation();
    editClip(motion.clip, (c) => setLoopFrom(c, c.loopFrom + (e.key === 'ArrowLeft' ? -1 : 1)));
  };
  const loopShown = $derived(loopDrag ?? clip?.loopFrom ?? 0);

  // A time typed in: kept within the limits, the field shows what was kept.
  const setMs = (e: Event & { currentTarget: HTMLInputElement }, which: number | 'all') => {
    const ms = Number(e.currentTarget.value);
    if (Number.isFinite(ms) && e.currentTarget.value !== '') editClip(motion.clip, (c) => setFrameMs(c, which, ms));
    if (which === 'all') e.currentTarget.value = '';
    else e.currentTarget.value = String(clipNow()?.frames[which]?.ms ?? '');
  };

  const duplicate = () => {
    const i = index;
    editClip(motion.clip, (c) => duplicateFrame(c, i));
    selectFrame(i + 1);
  };
  const remove = () => {
    const i = index;
    editClip(motion.clip, (c) => removeFrame(c, i));
    selectFrame(i);
  };
</script>

<section class="timeline" data-timeline aria-label="타임라인">
  {#if clip}
    <div class="tools" role="toolbar" aria-label="프레임">
      <button type="button" class="tool" data-frame-duplicate onclick={duplicate} title="고른 프레임을 바로 뒤에 하나 더 넣어요">복제</button>
      <button type="button" class="tool" data-frame-remove disabled={clip.frames.length < 2} onclick={remove} title="고른 프레임을 빼요 (마지막 한 장은 템플릿으로 되돌리기로)">지우기</button>
      <label class="all"><span>모든 프레임</span><input type="number" min={MS_LIMITS[0]} max={MS_LIMITS[1]} step="10" placeholder={String(DEFAULT_MS)} data-ms-all onchange={(e) => setMs(e, 'all')} aria-label="모든 프레임 시간(ms)" /><span>ms</span></label>
      <span class="total" data-total>전체 {total}ms{#if clip.loopFrom > 0}<small>{` · 처음 ${start}ms 한 번, 반복 ${total - start}ms`}</small>{/if}</span>
    </div>
    <ol class="frames" bind:this={list} data-timeline-frames onpointermove={onloopmove} onpointerup={onloopup} onpointercancel={onloopup}>
      {#each clip.frames as frame, i (frame)}
        <li
          class="frame"
          class:chosen={i === index}
          class:once={i < loopShown}
          class:dragging={drag?.from === i && drag.to !== null}
          class:drop-before={drag && drag.to === i && drag.to < drag.from}
          class:drop-after={drag && drag.to === i && drag.to > drag.from}
          data-timeline-frame={i}
          aria-current={i === index ? 'true' : undefined}
          onpointerdown={(e) => onframedown(e, i)}
          onpointermove={onframemove}
          onpointerup={onframeup}
          onpointercancel={onframeup}
        >
          {#if i === loopShown}
            <button type="button" class="loop-mark" data-loop-mark aria-label="반복 시작: {i + 1}번째 프레임부터 반복해요 (←/→로 옮겨요)" title="끌어서 반복 시작을 옮겨요" onpointerdown={onloopdown} onkeydown={onloopkey}>반복</button>
          {/if}
          <span class="num">{i + 1}</span>
          <canvas use:thumb={frame.pixels} style:height="{THUMB_H}px" style:width="{(W * THUMB_H) / H}px" aria-hidden="true"></canvas>
          <label class="ms"><input type="number" min={MS_LIMITS[0]} max={MS_LIMITS[1]} step="10" value={frame.ms} data-frame-ms={i} onchange={(e) => setMs(e, i)} aria-label="{i + 1}번째 프레임 시간(ms)" /><span>ms</span></label>
        </li>
      {/each}
    </ol>
  {:else}
    <EmptyState text="프레임이 없는 동작이에요. 시트 불러오기로 프레임을 넣으면 여기에 줄지어 보여요" />
  {/if}
</section>

<style>
  .timeline { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-2); min-width: 0; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); font: var(--type-small) var(--font-small); color: var(--color-ink-2); }
  .tool {
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .tool:disabled { opacity: 0.5; cursor: default; }
  .tool:focus-visible, input:focus-visible, .loop-mark:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .all { display: flex; align-items: center; gap: 2px; }
  .all span, .ms span, .total small { color: var(--color-muted); }
  .total { margin-left: auto; }
  input[type='number'] { width: 52px; font: var(--type-small) var(--font-small); color: var(--color-ink); background: var(--color-well); border: var(--stroke-frame) solid var(--color-shadow); border-radius: 0; padding: 1px 2px; }
  .frames { list-style: none; margin: 0; padding: var(--space-1) 0 var(--space-1) var(--space-2); display: flex; gap: var(--space-2); overflow-x: auto; }
  .frame {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border: var(--stroke-frame) solid var(--color-shadow);
    background: var(--color-panel);
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .frame.once { border-style: dashed; }
  .frame.chosen { border-color: var(--color-goal); box-shadow: 0 0 0 1px var(--color-goal); }
  .frame.dragging { opacity: 0.5; cursor: grabbing; }
  .frame.drop-before { box-shadow: -4px 0 0 var(--color-focus); }
  .frame.drop-after { box-shadow: 4px 0 0 var(--color-focus); }
  .num { font: var(--type-small) var(--font-small); color: var(--color-muted); }
  canvas { display: block; image-rendering: pixelated; background: repeating-conic-gradient(#3a2f4f 0% 25%, #2f2642 0% 50%) 0 0 / 8px 8px; }
  .ms { display: flex; align-items: center; gap: 2px; font: var(--type-small) var(--font-small); }
  .ms input { width: 44px; }
  /* The loop mark: a flag on the gap before the first frame that repeats. */
  .loop-mark {
    position: absolute;
    left: calc(-1 * var(--space-2) - 2px);
    top: -2px;
    bottom: -2px;
    width: 6px;
    padding: 0;
    font-size: 0;
    background: var(--color-focus);
    border: none;
    cursor: ew-resize;
    touch-action: none;
  }
</style>
