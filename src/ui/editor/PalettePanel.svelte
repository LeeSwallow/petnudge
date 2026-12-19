<script lang="ts">
  import { tick } from 'svelte';
  import { MAX_COLORS } from '../../domain/character/palette';
  import { notice } from './pictures.svelte';
  import { editor, setColors, swapColors, togglePaletteOnly } from './draft.svelte';
  import { acceptOffer, addNewColor, dismissOffer, editColor, exportPalette, gatherColors, importPalette, moveSlot, offer, removeSlot } from './palette.svelte';

  // The palette panel (#26), after Pixelorama and Piskel: a row of colour
  // chips, the first being transparent (the eraser). Left click makes a chip
  // the main colour, right click the second colour; a double click types its
  // hex; drag a chip to reorder. ＋ adds a chip, － takes the main one out.
  // "그림에서 다시 모으기" refills the chips from the pictures. 불러오기 reads a
  // .hex, .gpl or .png; 내보내기 writes a .hex or .gpl. A colour the picker
  // took from outside the palette (팔레트 밖 색 막기 on) asks above the chips.

  const chips = $derived(editor.palette);
  const colors = $derived(editor.colors);
  // The chip being typed into (0: none), what is typed and whether the last try was refused.
  let editSlot = $state(0);
  let editText = $state('');
  let editBad = $state(false);
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  let input = $state<HTMLInputElement>();

  const hexOf = (slot: number) => (slot ? chips[slot - 1] : '');
  const startEdit = async (slot: number) => {
    if (!slot) return;
    editSlot = slot;
    editText = chips[slot - 1];
    editBad = false;
    await tick();
    input?.select();
  };
  const finishEdit = () => {
    if (!editSlot) return;
    if (editText.replace(/^#/, '').toLowerCase() === chips[editSlot - 1]?.slice(1) || editColor(editSlot, editText)) editSlot = 0;
    else editBad = true;
  };
  const add = async () => startEdit(addNewColor());

  const onkey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finishEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      editSlot = 0;
    }
  };

  const drop = (to: number) => {
    if (dragFrom && to) moveSlot(dragFrom, to);
    dragFrom = dragOver = null;
  };
</script>

<section class="palette" data-palette aria-labelledby="palette-title">
  <h2 id="palette-title">팔레트 <small data-palette-count>{chips.length}/{MAX_COLORS}</small></h2>
  <div class="now" data-palette-now>
    <button type="button" class="pair" data-colors-swap onclick={swapColors} title="주 색과 보조 색을 바꿔요" aria-label="주 색과 보조 색 바꾸기">
      <i class="main" class:clear={!colors.primary} style:background={hexOf(colors.primary) || undefined}></i>
      <i class="second" class:clear={!colors.secondary} style:background={hexOf(colors.secondary) || undefined}></i>
    </button>
    <small>왼쪽 클릭 주 색 · 오른쪽 클릭 보조 색 · 두 번 클릭 고치기</small>
  </div>
  {#if offer.hex}
    <p class="offer" data-palette-offer={offer.hex}>
      <i style:background={offer.hex}></i><span>팔레트에 더할까요?</span>
      <button type="button" class="tool" data-palette-offer-add onclick={acceptOffer} title="{offer.hex}를 팔레트에 더하고 {offer.which === 'primary' ? '주 색' : '보조 색'}으로 골라요">더하기</button>
      <button type="button" class="tool" data-palette-offer-no onclick={dismissOffer} aria-label="더하지 않기" title="더하지 않아요">✕</button>
    </p>
  {/if}
  <ol class="chips" data-chips>
    {#each [0, ...chips.map((_, i) => i + 1)] as slot (slot)}
      <li>
        <button
          type="button"
          class="chip"
          class:clear={slot === 0}
          class:over={dragOver === slot && dragFrom !== slot}
          data-chip={slot}
          data-color={hexOf(slot) || null}
          aria-label={slot ? chips[slot - 1] : '투명'}
          aria-pressed={colors.primary === slot}
          data-second={colors.secondary === slot}
          style:background={hexOf(slot) || undefined}
          title={slot ? chips[slot - 1] : '투명 (지우개)'}
          draggable={slot > 0}
          onclick={() => setColors({ primary: slot })}
          oncontextmenu={(e) => {
            e.preventDefault();
            setColors({ secondary: slot });
          }}
          ondblclick={() => startEdit(slot)}
          ondragstart={() => (dragFrom = slot)}
          ondragover={(e) => {
            if (dragFrom && slot) {
              e.preventDefault();
              dragOver = slot;
            }
          }}
          ondrop={(e) => {
            e.preventDefault();
            drop(slot);
          }}
          ondragend={() => (dragFrom = dragOver = null)}
        ></button>
      </li>
    {/each}
  </ol>
  {#if editSlot}
    <label class="edit">
      <i style:background={`#${editText.replace(/^#/, '')}`}></i>
      <input bind:this={input} data-chip-hex class:bad={editBad} bind:value={editText} oninput={() => (editBad = false)} onkeydown={onkey} onblur={finishEdit} maxlength="9" spellcheck="false" aria-label="색 (rrggbb)" />
    </label>
  {/if}
  <div class="tools">
    <button type="button" class="tool" data-palette-add disabled={chips.length >= MAX_COLORS} onclick={add} title="색을 더해요">＋</button>
    <button type="button" class="tool" data-palette-remove disabled={!colors.primary || colors.primary > chips.length} onclick={() => removeSlot(colors.primary)} title="주 색을 팔레트에서 빼요">－</button>
    <button type="button" class="tool wide" data-palette-gather disabled={!editor.draft.palette} onclick={gatherColors} title="팔레트를 그림에 쓰인 색으로 다시 채워요">그림에서 다시 모으기</button>
  </div>
  <div class="tools">
    <button type="button" class="tool" data-palette-import onclick={importPalette} title=".hex, .gpl, .png 팔레트를 불러와요">불러오기</button>
    <button type="button" class="tool" data-palette-export="hex" onclick={() => exportPalette('hex')} title="Lospec .hex로 내보내요">.hex</button>
    <button type="button" class="tool" data-palette-export="gpl" onclick={() => exportPalette('gpl')} title="GIMP .gpl로 내보내요">.gpl</button>
  </div>
  <label class="only" title="그릴 때 팔레트에 없는 색은 쓰지 못하게 해요">
    <input type="checkbox" data-palette-only checked={editor.paletteOnly} onchange={togglePaletteOnly} /> 팔레트 밖 색 막기
  </label>
  <p class="note" role="status" data-palette-notice>{notice.text}</p>
</section>

<style>
  .palette {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: 0;
    overflow-y: auto;
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-edge);
    box-shadow: var(--shadow-md) var(--shadow-md) 0 var(--color-shadow);
  }
  h2 {
    margin: 0;
    padding: var(--space-1) var(--space-2);
    font: var(--type-body) var(--font);
    color: var(--color-ink);
    border-bottom: var(--stroke-frame) solid var(--color-edge-lo);
  }
  small { font: var(--type-small) var(--font-small); color: var(--color-muted); }
  .now { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-2); }
  .pair { position: relative; width: 36px; height: 30px; flex: none; padding: 0; background: none; border: none; cursor: pointer; }
  .pair i { position: absolute; width: 20px; height: 20px; border: 1px solid var(--color-shadow); }
  .main { left: 0; top: 0; z-index: 1; }
  .second { right: 0; bottom: 0; }
  .clear, .chip.clear { background: repeating-conic-gradient(#3a2f4f 0% 25%, #2f2642 0% 50%) 0 0 / 8px 8px; }
  .offer { display: flex; align-items: center; gap: var(--space-1); margin: 0; padding: 0 var(--space-2); font: var(--type-small) var(--font-small); color: var(--color-ink); }
  .offer i { width: 12px; height: 12px; flex: none; border: 1px solid var(--color-shadow); }
  .offer span { flex: 1; }
  .chips { list-style: none; margin: 0; padding: 0 var(--space-2); display: grid; grid-template-columns: repeat(auto-fill, 18px); gap: 2px; }
  .chip { display: block; width: 18px; height: 18px; padding: 0; border: 1px solid var(--color-shadow); border-radius: 0; cursor: pointer; }
  .chip[aria-pressed='true'] { outline: 2px solid var(--color-focus); outline-offset: 1px; }
  .chip[data-second='true'] { box-shadow: 0 0 0 1px var(--color-goal); }
  .chip.over { outline: 2px dashed var(--color-goal); }
  .chip:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: 1px; }
  .edit { display: flex; align-items: center; gap: var(--space-1); padding: 0 var(--space-2); }
  .edit i { width: 16px; height: 16px; border: 1px solid var(--color-shadow); }
  .edit input {
    width: 80px;
    font: var(--type-small) var(--font-small);
    color: var(--color-ink);
    background: var(--color-well);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
  }
  .edit input.bad { border-color: var(--color-long); }
  .tools { display: flex; gap: var(--space-1); padding: 0 var(--space-2); }
  .tool {
    font: var(--type-small) var(--font-small);
    color: var(--color-ink-2);
    background: var(--color-panel);
    border: var(--stroke-frame) solid var(--color-shadow);
    border-radius: 0;
    padding: 2px var(--space-1);
    cursor: pointer;
  }
  .tool.wide { flex: 1; }
  .tool:disabled { opacity: 0.5; cursor: default; }
  .tool:focus-visible { outline: var(--stroke-frame) solid var(--color-goal); outline-offset: -2px; }
  .note { margin: 0; padding: 0 var(--space-2) var(--space-1); min-height: 1.5em; font: var(--type-small) var(--font-small); color: var(--color-focus); }
  .only { display: flex; align-items: center; gap: var(--space-1); padding: 0 var(--space-2) var(--space-1); font: var(--type-small) var(--font-small); color: var(--color-ink-2); }
</style>
