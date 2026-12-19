import { writeFileSync } from 'node:fs';

// The pixel tools of the 동작 tab (#26 O): 연필 P, 지우개 E, 채우기 B, 스포이트 O,
// 직선 L, 사각형 S, painting the frame shown. Runs inside editor-check.mjs after
// the touch-box scenarios, on 쓰다듬기's first frame (the sheet made there).
//
// Where to draw is data, not scattered literals: SPOTS names pixels of that
// frame that are transparent, and every scenario derives its points from them.

// Transparent places on the frame (96×112, the figure stands at 32..64 × 64..112).
const SPOTS = {
  strip: { y: 10, x: 10, len: 5 }, // a row of 5 for the pencil and eraser
  corner: { x: 30, y: 40 }, // an L: right, then down
  line: { from: [30, 60], to: [38, 62] }, // Shift+pencil
  box: { from: [70, 90], to: [78, 98] }, // 사각형, then 채우기 inside it
  mirror: { x: 5, y: 50 }, // 좌우 대칭 (the other side is w - 1 - x)
  pick: { x: 22, y: 60 } // 스포이트
};
const at = ({ x, y }, dx = 0, dy = 0) => [x + dx, y + dy];
const centre = ([x0, y0], [x1, y1]) => [(x0 + x1) >> 1, (y0 + y1) >> 1];

// Page-side helpers (the window's `$`, `key`, `st`, `undoButton`, `hitOf` come from editor-check.mjs).
const HELPERS = `
  // A drag over the frame canvas with a button and modifiers, in a few moves.
  window.paintDrag = (from, to, { button = 0, alt = false, shift = false, steps = 3 } = {}) => { const c = $('[data-hit-canvas]'); const r = c.getBoundingClientRect(); const z = Number($('[data-frame-canvas]').dataset.zoom);
    const at = ([x, y]) => [r.left + (x + 0.5) * z, r.top + (y + 0.5) * z]; const buttons = button === 2 ? 2 : 1;
    const fire = (type, [x, y]) => c.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button, buttons: type === 'pointerup' ? 0 : buttons, altKey: alt, shiftKey: shift, pointerId: 41, isPrimary: true, bubbles: true, cancelable: true }));
    const a = at(from); const b = at(to); fire('pointerdown', a); for (let i = 1; i <= steps; i++) fire('pointermove', [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]); fire('pointerup', b); };
  // A chip's colour as a pixel (0xAABBGGRR).
  window.chipPx = (slot) => { const hex = $('[data-chip="' + slot + '"]').dataset.color; const n = parseInt(hex.slice(1, 7), 16); return ((255 << 24) | ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)) >>> 0; };
  window.fp = (x, y) => __editorTest.framePixel('patted', 0, x, y);
  window.drawn = (x, y) => fp(x, y) !== 0;
  window.frow = (y, x0, x1) => { const out = []; for (let x = x0; x <= x1; x++) out.push(fp(x, y)); return out; };
  window.pressedTool = () => $('[data-hit-canvas]').dataset.tool;
  return true;`;

export const paintScenarios = async ({ editor, check }) => {
  await editor.run(HELPERS);
  const { strip, corner, line, box, mirror, pick } = SPOTS;
  const row = [strip.y, strip.x, strip.x + strip.len - 1];
  const [x0, x1] = [strip.x, strip.x + strip.len - 1];
  const J = JSON.stringify;
  const boxCentre = centre(box.from, box.to);

  await check('paint: the pencil drags a line in the main colour, one undo step, and the frame\'s touch boxes stay', editor, `
    __editorTest.selectFrame(0); await wait(30); const boxes = JSON.stringify(hitOf('patted')[0]); const was = frow(${row}); const color = chipPx(1);
    paintDrag(${J(at(strip))}, ${J([x1, strip.y])}); await wait(30); const painted = frow(${row}); const kept = JSON.stringify(hitOf('patted')[0]) === boxes; const steps = st().canUndo;
    undoButton().click(); await wait(30); const undone = frow(${row}); $('[data-history=redo]').click(); await wait(30);
    return [was.every((p) => p === 0), painted.every((p) => p === color), kept, steps, undone.every((p) => p === 0), frow(${row}).every((p) => p === color), fp(${x0 - 1}, ${strip.y}), fp(${x1 + 1}, ${strip.y})];`,
    [true, true, true, true, true, true, 0, 0]);

  await check('paint: a right drag paints the second colour (transparent: it erases); the eraser always erases', editor, `
    $('[data-chip="0"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await wait(30);
    paintDrag(${J([x0 + 1, strip.y])}, ${J([x0 + 2, strip.y])}, { button: 2 }); await wait(30); const right = frow(${row}).map((p) => (p === 0 ? 0 : 1));
    key('e'); await wait(30); paintDrag(${J([x0 + 3, strip.y])}, ${J([x1, strip.y])}); await wait(30); const eraser = frow(${row}).map((p) => (p === 0 ? 0 : 1)); key('p'); await wait(30);
    return [right, eraser, pressedTool()];`,
    [[1, 0, 0, 1, 1], [1, 0, 0, 0, 0], 'pencil']);

  const { x: cx, y: cy } = corner;
  await check('paint: a stroke that doubles back keeps no corner (픽셀 퍼펙트), and Shift+pencil draws a straight line', editor, `
    const base = st().canUndo; const was = [drawn(${cx}, ${cy}), drawn(${cx + 1}, ${cy}), drawn(${cx + 1}, ${cy + 1})];
    const c = $('[data-hit-canvas]'); const r = c.getBoundingClientRect(); const z = Number($('[data-frame-canvas]').dataset.zoom);
    const fire = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { clientX: r.left + (x + 0.5) * z, clientY: r.top + (y + 0.5) * z, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 42, isPrimary: true, bubbles: true, cancelable: true }));
    fire('pointerdown', ${cx}, ${cy}); fire('pointermove', ${cx + 1}, ${cy}); fire('pointermove', ${cx + 1}, ${cy + 1}); fire('pointerup', ${cx + 1}, ${cy + 1}); await wait(30);
    const corner = [drawn(${cx}, ${cy}), drawn(${cx + 1}, ${cy}), drawn(${cx + 1}, ${cy + 1})]; undoButton().click(); await wait(30);
    paintDrag(${J(line.from)}, ${J(line.to)}, { shift: true }); await wait(30);
    const straight = [drawn(${line.from}), drawn(${centre(line.from, line.to)}), drawn(${line.to}), drawn(${line.from[0]}, ${line.to[1]})]; undoButton().click(); await wait(30);
    return [was, corner, straight, st().canUndo === base];`,
    [[false, false, false], [true, false, true], [true, true, true, false], true]);

  await check('paint: 사각형 draws an outline, 채우기 fills what it closes in and not what is outside, each one step', editor, `
    key('s'); await wait(30); paintDrag(${J(box.from)}, ${J(box.to)}); await wait(30);
    const outline = [drawn(${box.from}), drawn(${box.to}), !drawn(${boxCentre}), drawn(${boxCentre[0]}, ${box.from[1]})];
    key('b'); await wait(30); paintDrag(${J(boxCentre)}, ${J(boxCentre)}, { steps: 1 }); await wait(30);
    const filled = [drawn(${boxCentre}), drawn(${box.from[0] + 1}, ${box.from[1] + 1}), drawn(${box.from[0] - 1}, ${boxCentre[1]}), drawn(${box.to[0] + 1}, ${boxCentre[1]})];
    undoButton().click(); await wait(30); const unfilled = [drawn(${boxCentre}), drawn(${box.from})];
    undoButton().click(); await wait(30); const gone = [drawn(${box.from}), drawn(${box.to})]; key('p'); await wait(30);
    return [outline, filled, unfilled, gone];`,
    [[true, true, true, true], [true, true, false, false], [false, true], [false, false]]);

  const [mx, my] = at(mirror);
  await check('paint: 좌우 대칭 paints the other side too (x → w-1-x), also for the eraser', editor, `
    const w = st().canvas.w; const other = w - 1 - ${mx};
    $('[data-paint-mirror]').click(); await wait(30); paintDrag(${J([mx, my])}, ${J([mx, my])}, { steps: 1 }); await wait(30);
    const both = [drawn(${mx}, ${my}), drawn(other, ${my}), fp(${mx}, ${my}) === fp(other, ${my})];
    key('e'); await wait(30); paintDrag([other, ${my}], [other, ${my}], { steps: 1 }); await wait(30); const erased = [fp(${mx}, ${my}), fp(other, ${my})];
    undoButton().click(); await wait(30); undoButton().click(); await wait(30); const gone = [fp(${mx}, ${my}), fp(other, ${my})];
    key('p'); $('[data-paint-mirror]').click(); await wait(30); return [both, erased, gone, $('[data-paint-mirror]')?.getAttribute('aria-pressed') ?? 'pencil gone'];`,
    [[true, true, true], [0, 0], [0, 0], 'false']);

  const p = [pick.x, pick.y];
  await check('paint: Alt+click picks a colour with any tool; the picker takes the left or right button', editor, `
    $('[data-chip="2"]').click(); await wait(30); paintDrag(${J(p)}, ${J(p)}, { steps: 1 }); await wait(30); const second = fp(${p}) === chipPx(2);
    $('[data-chip="1"]').click(); await wait(30); const before = $('[data-chip="1"]').getAttribute('aria-pressed');
    paintDrag(${J(p)}, ${J(p)}, { alt: true, steps: 1 }); await wait(30); const alt = [$('[data-chip="2"]').getAttribute('aria-pressed'), fp(${p}) === chipPx(2)];
    $('[data-chip="1"]').click(); key('o'); await wait(30); paintDrag(${J(p)}, ${J(p)}, { button: 2, steps: 1 }); await wait(30);
    const right = [$('[data-chip="2"]').dataset.second, $('[data-chip="2"]').getAttribute('aria-pressed')];
    undoButton().click(); await wait(30); key('p'); await wait(30); return [second, before, alt, right, fp(${p})];`,
    [true, 'true', ['true', true], ['true', 'false'], 0]);

  await check('paint: nothing is painted while the frames play', editor, `
    $('[data-clip=patted]').click(); await wait(30); __editorTest.selectFrame(0); key(' '); await wait(60); const playing = __editorTest.motion().playing; const before = frow(${row}).join();
    paintDrag(${J(at(strip))}, ${J([x1, strip.y])}); await wait(30); const same = frow(${row}).join() === before; key(' '); await wait(30);
    return [playing, same, __editorTest.motion().playing];`,
    [true, true, false]);

  if (process.env.EDITOR_CHECK_MOTION_SHOT) {
    // The 동작 tab with the pencil chosen, the onion skin on and a few pixels painted on frame 2.
    await editor.run(`$('[data-clip=patted]').click(); __editorTest.selectFrame(1); $('[data-onion-count="2"]').click(); await wait(50);
      paintDrag([20, 20], [30, 24], { steps: 6 }); await wait(30); paintDrag([20, 24], [30, 20], { steps: 6 }); await wait(400); return true;`);
    const { data } = await editor.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(process.env.EDITOR_CHECK_MOTION_SHOT, Buffer.from(data, 'base64'));
    console.log(`  screenshot: ${process.env.EDITOR_CHECK_MOTION_SHOT}`);
    await editor.run(`undoButton().click(); await wait(30); undoButton().click(); await wait(30); $('[data-onion-count="1"]').click(); await wait(30); return true;`);
  }
};
