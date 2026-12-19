<script lang="ts">
  import { hitColor } from '../../domain/character/clips';
  import { addHitName, chooseArea, chosenBox, clipNow, deleteChosenBox, hitAreas, hitOnAllFrames, motion, setTool, TOOLS, type Tool } from './motion.svelte';

  // The 동작 tab's tool bar (#26), one row over the frame canvas: the canvas
  // tools as pixel icons (their names and keys in the tooltips), then the
  // options of the tool chosen — 픽셀 퍼펙트 and 대칭 for 연필 and 지우개,
  // 이어진 색 / 같은 색 전부 and 대칭 for 채우기, 테두리 / 채움 for 사각형, and
  // for 터치 영역 the areas, a name to add one, 지우기 and 모든 프레임에.
  // Without frames there is nothing to draw on and the tools are off.

  // 8×8 icons, one string a row, # drawn.
  const ICONS: Record<Tool, string[]> = {
    pencil: ['......##', '.....###', '....###.', '...###..', '..###...', '.###....', '##......', '#.......'],
    eraser: ['........', '....###.', '...#####', '..#####.', '.#..##..', '#....#..', '.#..#...', '..##....'],
    fill: ['..#.....', '.#.#....', '#...#...', '#######.', '.#####.#', '..###..#', '...#...#', '........'],
    picker: ['.....##.', '....####', '...####.', '....##..', '...#.#..', '..#.#...', '.#.#....', '##......'],
    line: ['.......#', '......#.', '.....#..', '....#...', '...#....', '..#.....', '.#......', '#.......'],
    rect: ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########'],
    hit: ['###..###', '#......#', '#..##..#', '..####..', '..####..', '#..##..#', '#......#', '###..###']
  };
  const cells = (rows: string[]) => rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [[x, y]] : [])));

  const clip = $derived(clipNow());
  const tool = $derived(motion.tool);

  // A name typed for a new area: Enter adds it and chooses it.
  let newName = $state('');
  let nameError = $state(false);
  const onnamekey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    nameError = !addHitName(newName.trim());
    if (!nameError) newName = '';
  };
</script>

<div class="toolbar" role="toolbar" aria-label="도구" data-toolbar>
  <span class="group" role="radiogroup" aria-label="캔버스 도구">
    {#each TOOLS as t (t.id)}
      <button type="button" class="toggle icon" role="radio" data-tool={t.id} aria-checked={tool === t.id} aria-label={t.label} title="{t.label} ({t.key.toUpperCase()})" disabled={!clip} onclick={() => setTool(t.id)}>
        <svg viewBox="0 0 8 8" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">
          {#each cells(ICONS[t.id]) as [x, y] (`${x},${y}`)}<rect {x} {y} width="1" height="1" />{/each}
        </svg>
      </button>
    {/each}
  </span>
  {#if clip}
    {#if tool === 'pencil' || tool === 'eraser'}
      <button type="button" class="toggle" data-paint-perfect aria-pressed={motion.paint.perfect} onclick={() => (motion.paint.perfect = !motion.paint.perfect)} title="L자 모서리 픽셀을 빼서 1px 선으로 그려요">픽셀 퍼펙트</button>
    {:else if tool === 'fill'}
      <span class="group" role="radiogroup" aria-label="채우기 방식">
        <button type="button" class="toggle" role="radio" data-paint-fill="area" aria-checked={motion.paint.fill === 'area'} onclick={() => (motion.paint.fill = 'area')} title="이어진 같은 색만 채워요">이어진 색</button>
        <button type="button" class="toggle" role="radio" data-paint-fill="all" aria-checked={motion.paint.fill === 'all'} onclick={() => (motion.paint.fill = 'all')} title="떨어져 있어도 같은 색은 모두 바꿔요">같은 색 전부</button>
      </span>
    {:else if tool === 'rect'}
      <span class="group" role="radiogroup" aria-label="사각형">
        <button type="button" class="toggle" role="radio" data-paint-rect="outline" aria-checked={!motion.paint.rectFilled} onclick={() => (motion.paint.rectFilled = false)}>테두리</button>
        <button type="button" class="toggle" role="radio" data-paint-rect="filled" aria-checked={motion.paint.rectFilled} onclick={() => (motion.paint.rectFilled = true)}>채움</button>
      </span>
    {:else if tool === 'picker'}
      <small class="tip">왼쪽 클릭 주 색 · 오른쪽 클릭 보조 색 · 어느 도구에서나 Alt+클릭</small>
    {/if}
    {#if tool === 'pencil' || tool === 'eraser' || tool === 'fill'}
      <button type="button" class="toggle" data-paint-mirror aria-pressed={motion.paint.mirror} onclick={() => (motion.paint.mirror = !motion.paint.mirror)} title="캔버스 가운데를 기준으로 반대쪽에도 함께 그려요">좌우 대칭</button>
    {/if}
    {#if tool === 'hit'}
      <span class="group" role="radiogroup" aria-label="터치 영역">
        {#each hitAreas() as area (area)}
          <button type="button" class="toggle" role="radio" data-hit-choose={area} aria-checked={motion.hit.area === area} onclick={() => chooseArea(area)}>
            <i class="swatch" style:background={hitColor(area)}></i>{area}
          </button>
        {/each}
      </span>
      <input class="name" class:bad={nameError} data-hit-name bind:value={newName} onkeydown={onnamekey} oninput={() => (nameError = false)} placeholder="+ 이름" maxlength="16" title="영어 소문자로 시작하는 이름(16자까지)을 쓰고 Enter" aria-label="터치 영역 더하기" />
      <button type="button" class="toggle" data-hit-delete disabled={!chosenBox()} onclick={deleteChosenBox} aria-label="상자 지우기" title="고른 상자를 지워요 (Delete)">지우기</button>
      <button type="button" class="toggle" data-hit-all onclick={hitOnAllFrames} aria-label="모든 프레임에 적용" title="이 프레임의 상자를 모든 프레임에 똑같이 넣어요">모든 프레임에</button>
    {/if}
  {/if}
</div>

<style>
  .toolbar { display: flex; align-items: center; gap: var(--space-1) var(--space-2); flex-wrap: wrap; padding: var(--space-1) var(--space-2); }
  .group { display: flex; }
  .toggle {
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .toggle.icon { display: flex; padding: 2px 3px; }
  .icon svg { fill: currentColor; }
  .group .toggle + .toggle { border-left: none; }
  .toggle:disabled { opacity: 0.5; cursor: default; }
  .toggle[aria-pressed='true'], .toggle[aria-checked='true'] { color: var(--color-well); background: var(--color-focus); }
  .toggle:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .swatch { display: inline-block; width: 8px; height: 8px; margin-right: 4px; vertical-align: middle; border: 1px solid var(--color-shadow); }
  .tip { font: var(--type-small) var(--font-small); color: var(--color-muted); }
  .name {
    width: 56px;
    font: var(--type-small) var(--font-small);
    color: var(--color-ink);
    background: var(--color-well);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
  }
  .name.bad { border-color: var(--color-long); }
</style>
