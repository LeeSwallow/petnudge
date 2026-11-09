<script lang="ts">
  import { EmptyState } from '../components';
  import { buildPack } from '../../domain/character/buildPack';
  import { draftProblems, type CharacterDraft } from '../../domain/character/parts';
  import { drawCharacter, layerAt, pack, poseHitAt, setCharacter } from '../../renderer/character';
  import { actionForArea, areaAt } from '../../renderer/character/actions';
  import { previewAsset } from './preview';

  // The character as the pet draws it (#26 F): the draft is built (150ms after
  // the last change) and handed to the pet's renderer, drawn every animation
  // frame in `state`. A press plays the action of the area under it for its
  // ms, as on the pet. The renderer keeps one character per window, so the
  // editor shows one preview at a time. A draft that cannot be built keeps
  // the last picture (or the empty state) and says why under it.
  let { draft, state: playState, onarea }: { draft: CharacterDraft; state: string; onarea?: (area: string) => void } = $props();

  // Room around the frame (grid pixels) for jumps, steps and the outline.
  const MARGIN = 6;
  let frameW = $state(0);
  let frameH = $state(0);
  let boxW = $state(0);
  let boxH = $state(0);
  let ready = $state(false);
  let problem = $state('');
  let canvas = $state<HTMLCanvasElement>();
  // The action a press is playing (data-reaction shows it to the editor check).
  let playing = $state<{ state: string; until: number } | null>(null);

  const gridW = $derived(frameW + MARGIN * 2);
  const gridH = $derived(frameH + MARGIN * 2);
  const scale = $derived(gridW && boxW ? Math.max(1, Math.floor(Math.min(boxW / gridW, boxH / gridH))) : 1);

  // Built after a pause; loads run one after another, so the latest draft is
  // the one shown. Each draft is a generation: an older load still finishing
  // shows its picture but leaves the message to the newer draft.
  let loading = Promise.resolve();
  let generation = 0;
  $effect(() => {
    const current = draft;
    const timer = setTimeout(() => {
      const mine = ++generation;
      const problems = draftProblems(current);
      if (problems.length) {
        problem = problems[0].message;
        return;
      }
      loading = loading.then(async () => {
        try {
          const built = buildPack(current);
          await setCharacter(previewAsset(built));
          frameW = built.pack.frame.w;
          frameH = built.pack.frame.h;
          playing = null;
          ready = true;
          if (mine === generation) problem = '';
        } catch (e) {
          if (mine === generation) problem = e instanceof Error ? e.message : String(e);
        }
      });
    }, 150);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const ctx = canvas?.getContext('2d');
    if (!ctx || !ready) return;
    let frame = 0;
    const tick = () => {
      const now = Date.now();
      if (playing && now >= playing.until) playing = null;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      drawCharacter(ctx, MARGIN, MARGIN, scale, { state: playing?.state ?? playState, turn: 0, avatar: {}, bob: 0 }, now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });

  // The area under a press, as the pet finds it: the shown pose's own boxes, else the pack's areas.
  const onpointerdown = (event: PointerEvent) => {
    if (event.button !== 0 || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * gridW - MARGIN;
    const y = ((event.clientY - rect.top) / rect.height) * gridH - MARGIN;
    const hit = poseHitAt(x, y);
    const area = hit !== undefined ? hit ?? undefined : areaAt(pack, Math.floor(x), Math.floor(y), layerAt);
    if (!area) return;
    onarea?.(area);
    const id = actionForArea(pack, area);
    const action = id ? pack.actions?.[id] : undefined;
    if (action) playing = { state: action.state, until: Date.now() + action.ms };
  };
</script>

<div class="preview" data-preview bind:clientWidth={boxW} bind:clientHeight={boxH}>
  {#if !ready}<EmptyState text="부위를 넣으면 여기서 움직여요" />{/if}
  <canvas
    bind:this={canvas}
    data-preview-canvas
    data-reaction={playing?.state ?? ''}
    hidden={!ready}
    width={gridW * scale}
    height={gridH * scale}
    {onpointerdown}
  ></canvas>
</div>
{#if problem}<p class="problem" role="status" data-preview-problem>{problem}</p>{/if}

<style>
  /* The canvas sits over the box, so its size never changes the box it is fitted to. */
  .preview { position: relative; flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden; }
  canvas { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: block; image-rendering: pixelated; cursor: pointer; }
  canvas[hidden] { display: none; }
  .problem { margin: 0; padding: 0 var(--space-2) var(--space-2); font: var(--type-small) var(--font-small); color: var(--color-focus); }
</style>
