<script lang="ts">
  import { onDestroy } from 'svelte';
  import { CLIP_LABELS, CLIP_NAMES } from '../../domain/character/clips';
  import { editor, setClip, swapColors } from './draft.svelte';
  import FrameCanvas from './FrameCanvas.svelte';
  import { chosenBox, clipKind, clipNow, deleteChosenBox, frameNow, framesOnly, motion, previewState, selectClip, setTool, SPEEDS, step, stop, togglePlay, TOOLS } from './motion.svelte';
  import PalettePanel from './PalettePanel.svelte';
  import Preview from './Preview.svelte';
  import Timeline from './Timeline.svelte';
  import ToolBar from './ToolBar.svelte';

  // The 동작 tab (#26): the actions on the left (frames, the template, or no
  // frames for a character drawn as frames only), the frame canvas with its
  // onion skin in the middle, the palette (PalettePanel) under the actions, the preview on the right, the frames below.
  // Space plays and stops, , and . step a frame back and forth; they act
  // only while this tab is shown, and not in a text field. Playback stops
  // when the tab goes. The canvas tools (ToolBar.svelte) have Pixelorama's
  // keys: P 연필, E 지우개, B 채우기, O 스포이트, L 직선, S 사각형, H 터치 영역;
  // X swaps the two colours. With 터치 영역, Delete takes the chosen box away
  // and Esc lets it go.

  let { zoom }: { zoom: number } = $props();

  const clip = $derived(clipNow());
  const label = $derived(CLIP_LABELS[motion.clip]);

  const onkeydown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    if (e.key === ' ') togglePlay();
    else if (e.key === ',') step(-1);
    else if (e.key === '.') step(1);
    else if (!e.shiftKey && clip && TOOLS.some((t) => t.key === e.key.toLowerCase())) setTool(TOOLS.find((t) => t.key === e.key.toLowerCase())!.id);
    else if (e.key.toLowerCase() === 'x' && !e.shiftKey) swapColors();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && motion.tool === 'hit' && chosenBox()) deleteChosenBox();
    else if (e.key === 'Escape' && motion.tool === 'hit' && chosenBox()) motion.hit.box = null;
    else return;
    e.preventDefault();
  };

  onDestroy(stop);
</script>

<svelte:window {onkeydown} />

<main class="motion" data-motion>
  <div class="side">
    <section class="pane clips" data-pane="clips" aria-labelledby="clips-title">
      <h2 id="clips-title">동작</h2>
      <ol class="clip-list" data-clip-list>
        {#each CLIP_NAMES as name (name)}
          <li>
            <button type="button" data-clip={name} aria-pressed={motion.clip === name} onclick={() => selectClip(name)}>
              {CLIP_LABELS[name]} <small data-clip-kind>{clipKind(name)}</small>
            </button>
          </li>
        {/each}
      </ol>
      <button type="button" class="reset" data-clip-reset disabled={!clip} onclick={() => setClip(motion.clip, undefined)} title="이 동작의 프레임을 빼고 템플릿 움직임으로 돌아가요">템플릿으로 되돌리기</button>
    </section>
    <PalettePanel />
  </div>

  <section class="pane stage" data-pane="frames" aria-labelledby="frames-title">
    <h2 id="frames-title">{label} <small>{clip ? `프레임 ${frameNow() + 1}/${clip.frames.length}` : clipKind(motion.clip)}</small></h2>
    <div class="playbar" role="toolbar" aria-label="재생">
      <button type="button" class="toggle" data-step="-1" disabled={!clip} onclick={() => step(-1)} title="한 프레임 뒤로 (,)">◀︎</button>
      <button type="button" class="toggle" data-play aria-pressed={motion.playing} disabled={!clip} onclick={togglePlay} title="재생/멈춤 (Space)">{motion.playing ? '멈춤' : '재생'}</button>
      <button type="button" class="toggle" data-step="1" disabled={!clip} onclick={() => step(1)} title="한 프레임 앞으로 (.)">▶︎</button>
      <span class="group" role="radiogroup" aria-label="속도">
        {#each SPEEDS as s (s)}
          <button type="button" class="toggle" role="radio" data-speed={s} aria-checked={motion.speed === s} onclick={() => (motion.speed = s)}>{s}×</button>
        {/each}
      </span>
      <span class="group" role="group" aria-label="어니언 스킨">
        <button type="button" class="toggle" data-onion-on aria-pressed={motion.onion.on} onclick={() => (motion.onion.on = !motion.onion.on)} title="앞 프레임을 옅게 겹쳐요 (재생 중에는 꺼져요)">어니언</button>
        <button type="button" class="toggle" data-onion-next aria-pressed={motion.onion.next} disabled={!motion.onion.on} onclick={() => (motion.onion.next = !motion.onion.next)} title="다음 프레임도 겹쳐요">다음도</button>
        {#each [1, 2, 3] as const as n (n)}
          <button type="button" class="toggle" data-onion-count={n} aria-pressed={motion.onion.count === n} disabled={!motion.onion.on} onclick={() => (motion.onion.count = n)} title="앞뒤 {n}장">{n}장</button>
        {/each}
      </span>
    </div>
    <ToolBar />
    <FrameCanvas {zoom} />
    {#if motion.tool === 'hit' && clip}
      <p class="hint" data-hit-hint>빈 곳을 끌어 상자를 그려요 · 가운데를 끌면 옮기고 모서리를 끌면 크기를 바꿔요 · Delete로 지워요</p>
    {/if}
    {#if !clip}
      <p class="hint" data-clip-hint>
        {framesOnly() ? '이 동작은 프레임이 없어요. 대기 첫 프레임으로 서서 템플릿대로 통째로 흔들려요' : '템플릿 동작이에요. 부위가 템플릿대로 움직여요 (미리보기)'}
      </p>
    {/if}
  </section>

  <section class="pane preview" data-pane="preview" aria-labelledby="motion-preview-title">
    <h2 id="motion-preview-title">미리보기</h2>
    {#if motion.clip === 'walk'}
      <span class="group way" role="radiogroup" aria-label="걷는 방향">
        <button type="button" class="toggle" role="radio" data-walk-way="L" aria-checked={motion.walkWay === 'L'} onclick={() => (motion.walkWay = 'L')}>← 왼쪽</button>
        <button type="button" class="toggle" role="radio" data-walk-way="R" aria-checked={motion.walkWay === 'R'} onclick={() => (motion.walkWay = 'R')}>오른쪽 →</button>
      </span>
    {/if}
    <div class="preview-frame" data-preview-frame>
      <Preview draft={editor.draft} state={previewState()} />
    </div>
  </section>

  <div class="pane bottom"><Timeline /></div>
</main>

<style>
  .motion {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 180px 1fr 200px;
    grid-template-rows: 1fr auto;
    gap: var(--space-2);
    padding: var(--space-2);
  }
  .pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-edge);
    box-shadow: var(--shadow-md) var(--shadow-md) 0 var(--color-shadow);
  }
  .bottom { grid-column: 1 / -1; }
  .side { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; min-width: 0; }
  .side .clips { flex: 1 1 120px; }
  .side :global([data-palette]) { flex: none; max-height: 60%; }
  h2 {
    margin: 0;
    padding: var(--space-1) var(--space-2);
    font: var(--type-body) var(--font);
    color: var(--color-ink);
    border-bottom: var(--stroke-frame) solid var(--color-edge-lo);
  }
  h2 small, .clip-list small { font: var(--type-small) var(--font-small); color: var(--color-muted); }
  .clip-list { list-style: none; margin: 0; padding: var(--space-1) 0; flex: 1; overflow-y: auto; }
  .clip-list button {
    width: 100%;
    display: flex;
    justify-content: space-between;
    gap: var(--space-1);
    font: var(--type-body) var(--font);
    color: var(--color-ink);
    text-align: left;
    background: none;
    border: none;
    padding: var(--space-1) var(--space-2);
    cursor: pointer;
  }
  .clip-list button:hover { background: var(--color-well); }
  .clip-list button[aria-pressed='true'] { background: var(--color-well); box-shadow: inset 3px 0 0 var(--color-goal); }
  .clip-list button:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .reset {
    margin: var(--space-2);
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .reset:disabled { opacity: 0.5; cursor: default; }
  .playbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-2); }
  .group { display: flex; }
  .way { margin: var(--space-2) var(--space-2) 0; }
  .toggle {
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .group .toggle + .toggle { border-left: none; }
  .toggle:disabled { opacity: 0.5; cursor: default; }
  .toggle[aria-pressed='true'], .toggle[aria-checked='true'] { color: var(--color-well); background: var(--color-focus); }
  .toggle:focus-visible, .reset:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
    .hint { margin: 0; padding: var(--space-1) var(--space-2); font: var(--type-small) var(--font-small); color: var(--color-muted); }
  .preview-frame {
    flex: 1;
    min-height: 0;
    margin: var(--space-2);
    display: flex;
    flex-direction: column;
    background: var(--color-well);
    border: var(--stroke-frame) dashed var(--color-edge-lo);
  }
</style>
