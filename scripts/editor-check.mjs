// Checks the character editor window in the real app: npm run check:editor
// (it builds first). Starts the built app with a throwaway profile and HOME
// (your data is never touched), opens the editor from Settings › 캐릭터 꾸미기,
// and drives both windows over Chrome DevTools Protocol. Fails on a wrong
// result, a console error or a CSP violation in either window.
// EDITOR_CHECK_PORT runs it beside another check; EDITOR_CHECK_SHOT=<file.png>
// saves a screenshot of the editor. The app runs with PETNUDGE_EDITOR_TEST=1,
// so the editor has its dev-only test hooks (window.__editorTest, #58) to put
// parts in without the import UI, and main answers editor:test-import (#57):
// a picture or a layered file as bytes, where a real run opens a file dialog.
// The app runs in the background (PETNUDGE_BACKGROUND=1: no focus taken, so
// the check does not pull it forward); CHECK_FOREGROUND=1 runs it as usual.
// EDITOR_CHECK_CUTOUT_SHOT=<file.png> saves a screenshot mid cut-out (the
// 원본 underlay, a selection and a filled part). EDITOR_CHECK_TEMPLATE_SHOTS=<dir>
// saves the editor with the critter and the tall templates, synthetic art in
// their parts (#71). EDITOR_CHECK_MOTION_SHOT=<file.png> saves the 동작 tab
// with a sheet's frames in, the onion skin on and the 터치 영역 tool drawing a frame's boxes (#26).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writePxo } from './character/pxo.mjs';

const port = Number(process.env.EDITOR_CHECK_PORT ?? 9353);
const profile = mkdtempSync(path.join(tmpdir(), 'petnudge-editor-check-'));
const home = path.join(profile, 'home');
mkdirSync(home, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The app runs in the background (no focus taken) unless CHECK_FOREGROUND=1.
const background = process.env.CHECK_FOREGROUND === '1' ? {} : { PETNUDGE_BACKGROUND: '1' };
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, ['.', `--remote-debugging-port=${port}`], { env: { ...process.env, PETNUDGE_PROFILE: profile, HOME: home, ...background, PETNUDGE_EDITOR_TEST: '1' }, stdio: 'ignore' });
const cleanup = () => {
  app.kill();
  rmSync(profile, { recursive: true, force: true });
};

const targets = async () => {
  try {
    return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
  } catch {
    return [];
  }
};
const isPet = (t) => t.url.endsWith('/renderer/index.html');
const isEditor = (t) => t.url.split('?')[0].endsWith('/editor/index.html');
const findTarget = async (match, tries = 80) => {
  for (let i = 0; i < tries; i++) {
    const found = (await targets()).find(match);
    if (found) return found;
    await sleep(250);
  }
  return null;
};

let current = 'boot'; // the check running when a problem shows up
const problems = [];

// One DevTools connection to a window; `run` evaluates the inside of an
// async function there and returns its value.
const connect = async (target, label) => {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  let next = 0;
  const pending = new Map();
  ws.addEventListener('message', (message) => {
    const d = JSON.parse(message.data);
    if (d.id) {
      pending.get(d.id)?.(d);
      pending.delete(d.id);
      return;
    }
    const where = `[${label} · ${current}]`;
    if (d.method === 'Runtime.exceptionThrown') problems.push(`${where} exception: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push(`${where} console.error: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push(`${where} log: ${d.params.entry.text}`);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, (d) => (d.error ? reject(new Error(d.error.message)) : resolve(d.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const run = async (body) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  // Listen first, then reload, so nothing from the page's start is missed.
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__csp = []; addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI + ' at ' + e.sourceFile + ':' + e.lineNumber));` });
  await send('Page.reload');
  await sleep(2000);
  await run(HELPERS);
  return { target, send, run, close: () => ws.close() };
};

const HELPERS = `
  window.$ = (s) => document.querySelector(s);
  window.$$ = (s) => [...document.querySelectorAll(s)];
  window.wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
  window.text = (s) => (document.querySelector(s)?.textContent ?? '').replace(/\\s+/g, ' ').trim();
  window.shown = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  return true;`;

// Page helpers for the placement checks: synthetic parts, keys, pointer drags
// and list drags, and reads of the art canvas and the overlay.
const PLACE_HELPERS = `
  window.rgbaOn = (w, h, x0, y0, x1, y1, [r, g, b]) => {
    const a = new Array(w * h * 4).fill(0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a.splice((y * w + x) * 4, 4, r, g, b, 255);
    return a;
  };
  window.rgba = (x0, y0, x1, y1, color) => rgbaOn(96, 112, x0, y0, x1, y1, color);
  window.twoParts = async () => {
    __editorTest.reset();
    __editorTest.setPart('body', rgba(30, 40, 66, 100, [255, 0, 0]));
    __editorTest.setPart('head', rgba(34, 20, 62, 48, [0, 0, 255]));
    await wait(80);
  };
  window.previewPixels = () => { const c = $('[data-preview-canvas]'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
  window.previewInk = () => { const d = previewPixels(); let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
  // Whether the preview shows colour #rrggbb anywhere.
  window.previewHas = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const d = previewPixels(); for (let i = 0; i < d.length; i += 4) if (d[i] === r && d[i + 1] === g && d[i + 2] === b && d[i + 3] === 255) return true; return false; };
  window.st = () => __editorTest.state();
  window.box = (layer) => st().boxes[layer];
  window.zoom = () => Number($('[data-canvas]').dataset.zoom);
  window.key = (k, mods = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
  window.undoButton = () => $('[data-history=undo]');
  window.art = (x, y) => [...$('[data-canvas]').getContext('2d').getImageData(x, y, 1, 1).data].join(',');
  window.overlayAt = (x, y) => $('[data-overlay]').getContext('2d').getImageData(x, y, 1, 1).data[3] > 0;
  // The outline's top-left corner at canvas pixel (x, y), or \`inset\` screen pixels inside it.
  window.outline = (x, y, inset = 0) => { const z = zoom(); const d = $('[data-overlay]').getContext('2d').getImageData(x * z + inset, y * z + inset, 1, 1).data; return d[3] === 255 && d[0] === 255 && d[1] === 255 && d[2] === 255; };
  // Presses on canvas pixel (x, y), moves by each [dx, dy] (canvas pixels), lets go; answers the selection.
  window.drag = (x, y, steps) => {
    const o = $('[data-overlay]'); const r = o.getBoundingClientRect(); const z = zoom();
    const sx = r.left + (x + 0.5) * z, sy = r.top + (y + 0.5) * z;
    const fire = (type, cx, cy) => o.dispatchEvent(new PointerEvent(type, { clientX: cx, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, isPrimary: true, bubbles: true, cancelable: true }));
    fire('pointerdown', sx, sy);
    const selected = st().selected;
    let last = [sx, sy];
    for (const [dx, dy] of steps) { last = [sx + dx * z, sy + dy * z]; fire('pointermove', ...last); }
    fire('pointerup', ...last);
    return selected;
  };
  window.row = (layer) => $('[data-layer="' + layer + '"]');
  // The rows of drawn parts, front first (empty parts have rows too).
  window.rows = () => $$('[data-layer][data-empty=false]').map((e) => e.dataset.layer);
  window.pickRow = (layer) => row(layer).querySelector('[data-pick]').click();
  // Drags a layer row by its handle to just in front of (above) or behind (below) another; answers the drop line seen on the way.
  window.dragLayerRow = async (from, to, side) => {
    const a = row(from).querySelector('[data-pick]').getBoundingClientRect(); const b = row(to).getBoundingClientRect();
    const fire = (type, el, y) => el.dispatchEvent(new PointerEvent(type, { clientX: a.left + 10, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 9, isPrimary: true, bubbles: true, cancelable: true }));
    const y = side === 'front' ? b.top + 2 : b.bottom - 2;
    fire('pointerdown', row(from).querySelector('[data-pick]'), a.top + a.height / 2);
    fire('pointermove', document.body, y);
    await wait(30);
    const line = $('[data-drop-indicator]')?.dataset.dropIndicator + ':' + $('[data-drop-indicator]')?.closest('[data-layer]').dataset.layer;
    fire('pointerup', document.body, y);
    return line;
  };
  // Drags a row onto the middle of another (hang it there); answers the hint seen on the way.
  window.dragOntoRow = async (from, to) => {
    const a = row(from).querySelector('[data-pick]').getBoundingClientRect(); const b = row(to).getBoundingClientRect();
    const fire = (type, el, y) => el.dispatchEvent(new PointerEvent(type, { clientX: a.left + 10, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 9, isPrimary: true, bubbles: true, cancelable: true }));
    const y = b.top + b.height / 2;
    fire('pointerdown', row(from).querySelector('[data-pick]'), a.top + a.height / 2);
    fire('pointermove', document.body, y);
    await wait(30);
    const hint = $('[data-drop-indicator]');
    const seen = [hint?.dataset.dropIndicator + ':' + hint?.closest('[data-layer]').dataset.layer, hint?.textContent.trim()];
    fire('pointerup', document.body, y);
    return seen;
  };
  // A w×h PNG of one colour, as a dropped File.
  window.png = (w, h, color, name = 'part.png') => new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    c.toBlob((blob) => resolve(new File([blob], name, { type: 'image/png' })), 'image/png');
  });
  window.dropFile = async (el, file) => {
    const dt = new DataTransfer(); dt.items.add(file);
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    await wait(250);
  };
  // The thumbnail of a layer row: its size and whether its middle is drawn.
  window.thumb = (layer) => { const c = row(layer).querySelector('[data-thumb]'); const d = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return [c.width, c.height, d[3] === 255]; };
  return true;`;

// Page helpers for the import checks (#57): a 96×112 picture of known blocks
// as PNG bytes, presses with modifier keys, and pixel colours as uint32
// (0xAABBGGRR, ImageData order).
const CUT_HELPERS = `
  // blue head 36..60 × 10..34, red body 30..66 × 40..100, yellow tab 66..70 × 40..60 (touching the body), green dot 10..14 × 10..14
  window.BLOCKS = [['#0000ff', 36, 10, 24, 24], ['#ff0000', 30, 40, 36, 60], ['#ffff00', 66, 40, 4, 20], ['#00ff00', 10, 10, 4, 4]];
  window.pngBytes = (w, h, blocks) => new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    for (const [color, x, y, bw, bh] of blocks) { ctx.fillStyle = color; ctx.fillRect(x, y, bw, bh); }
    c.toBlob(async (blob) => resolve([...new Uint8Array(await blob.arrayBuffer())]), 'image/png');
  });
  window.BLUE = 0xffff0000; window.RED = 0xff0000ff; window.GREEN = 0xff00ff00;
  window.loadPicture = async () => { __editorTest.reset(); return __editorTest.importBytes('image', 'char.png', await pngBytes(96, 112, BLOCKS)); };
  window.px = (layer, x, y) => __editorTest.pixel(layer, x, y);
  window.under = (x, y) => __editorTest.underlayPixel(x, y);
  // Presses canvas pixel (x, y) with modifier keys, moves by each [dx, dy], lets go.
  window.press = (x, y, steps = [], mods = {}) => {
    const o = $('[data-overlay]'); const r = o.getBoundingClientRect(); const z = zoom();
    const at = (cx, cy) => [r.left + (cx + 0.5) * z, r.top + (cy + 0.5) * z];
    const fire = (type, [cx, cy]) => o.dispatchEvent(new PointerEvent(type, { clientX: cx, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 11, isPrimary: true, bubbles: true, cancelable: true, ...mods }));
    let last = at(x, y);
    fire('pointerdown', last);
    for (const [dx, dy] of steps) { last = at(x + dx, y + dy); fire('pointermove', last); }
    fire('pointerup', last);
  };
  window.tool = async (id) => { $('[data-tool-option=' + id + ']').click(); await wait(50); };
  window.cutTo = async (layer) => { const s = $('[data-cut-target]'); s.value = layer; s.dispatchEvent(new Event('change', { bubbles: true })); await wait(30); $('[data-cut]').click(); await wait(80); };
  window.pick = () => [st().picked, st().pickedBox];
  return true;`;

// Settings › 설정 in the pet window, then 에디터 열기.
const OPEN_FROM_SETTINGS = `
  if ($('#panel').hidden) { $('#pet').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })); await wait(); }
  $('[data-group=settings]').click(); $('[data-module=settings]').click(); await wait(400);
  const button = $('#open-editor');
  if (!button) return 'no #open-editor';
  button.click(); await wait(200);
  return [text('#open-editor'), button.closest('.setting-group')?.previousElementSibling?.textContent.trim().startsWith('캐릭터 꾸미기')];`;

let failed = 0;
let total = 0;
const result = (name, actual, expected) => {
  total++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`}`);
};
const check = async (name, win, body, expected) => {
  current = name;
  let actual;
  try {
    actual = await win.run(body);
  } catch (error) {
    actual = `THREW ${error.message.split('\n')[0]}`;
  }
  result(name, actual, expected);
};

const windows = [];
try {
  const petTarget = await findTarget(isPet);
  if (!petTarget) throw new Error('the app did not open a debuggable pet window (run npm run build first)');
  const pet = await connect(petTarget, 'pet');
  windows.push(pet);

  await check('settings: 에디터 열기 is under 캐릭터 꾸미기', pet, OPEN_FROM_SETTINGS, ['에디터 열기', true]);
  current = 'editor opens';
  const editorTarget = await findTarget(isEditor, 40);
  result('editor: a window opens on the editor page', Boolean(editorTarget), true);
  if (!editorTarget) throw new Error('no editor window');
  const editor = await connect(editorTarget, 'editor');
  windows.push(editor);

  await check('editor: own page, editorApi only (no petApi)', editor, `return [document.title, typeof window.editorApi, typeof window.petApi, Object.keys(window.editorApi).sort()];`,
    ['캐릭터 에디터', 'object', 'undefined', ['apply', 'close', 'exportPalette', 'importCharacter', 'importImage', 'importLayered', 'importPalette', 'importSheet', 'listCharacters', 'log', 'save', 'testImport']]);
  await check('editor: an ordinary window about 960×640', editor, `return [outerWidth >= 900 && outerWidth <= 1000, outerHeight >= 600 && outerHeight <= 700];`, [true, true]);
  await check('editor: the three panes render, in order', editor, `return [$$('[data-pane]').map((e) => e.dataset.pane), $$('[data-pane]').map(shown), $$('[data-pane] h2').map((e) => e.firstChild.textContent.trim())];`,
    [['slots', 'canvas', 'preview'], [true, true, true], ['레이어', '캔버스', '미리보기']]);
  await check('editor: the panes sit left, centre, right', editor, `const [a, b, c] = $$('[data-pane]').map((e) => e.getBoundingClientRect()); return [a.right <= b.left, b.right <= c.left, Math.round(a.top) === Math.round(b.top) && Math.round(b.top) === Math.round(c.top)];`, [true, true, true]);
  // The default draft is the lila-like template (#71): its parts, empty, front first, indented under their parents.
  const LILA_ROWS = ['hair.front', 'mouth', 'eye.r', 'eye.l', 'head', 'arm.r', 'arm.l', 'leg.r', 'leg.l', 'body', 'hair.back'];
  await check('editor: the layer panel lists the template\'s empty parts, front first, indented by parent', editor, `return [$$('[data-layer]').map((e) => e.dataset.layer), $$('[data-layer]').every((e) => e.dataset.empty === 'true'), ['body', 'head', 'eye.l'].map((id) => $('[data-layer="' + id + '"]').dataset.depth), $$('[data-layer] .part-label').slice(0, 4).map((e) => e.textContent.trim())];`,
    [LILA_ROWS, true, ['1', '2', '3'], ['앞머리', '입', '오른눈', '왼눈']]);
  await check('editor: empty parts say so, and the requirements show what is missing', editor, `return [$$('[data-layer] small').every((e) => e.textContent.includes('비어 있음')), text('[data-requirements]')];`, [true, '필수 몸 없음 발 없음 (선택) 머리 없음']);
  await check('editor: an empty part can be selected, its properties show', editor, `$('[data-layer="eye.l"] [data-pick]').click(); await wait(100); return [__editorTest.state().selected, $('[data-part-props]')?.dataset.partProps, $('[data-prop=label]').value, $('[data-prop=role]').value, $('[data-prop=parent]').value];`, ['eye.l', 'eye.l', '왼눈', 'eye', 'head']);
  await check('editor: the canvas is 96×112 at 4×', editor, `const c = $('[data-canvas]'); return [c.width, c.height, c.dataset.zoom, c.clientWidth, c.clientHeight, getComputedStyle(c).imageRendering, text('#canvas-title'), $('[data-canvas-w]').value, $('[data-canvas-h]').value];`,
    [96, 112, '4', 384, 448, 'pixelated', '캔버스 96×112 · 4배', '96', '112']);
  await check('editor: the canvas shows a checkerboard', editor, `const ctx = $('[data-canvas]').getContext('2d'); const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].join(','); return [px(0, 0) === px(8, 0), px(0, 0) !== px(4, 0), px(0, 0) !== px(0, 4), px(95, 111) !== '0,0,0,0'];`, [true, true, true, true]);
  await check('editor: the preview waits for parts and says what is missing', editor, `await wait(300); return [shown($('[data-preview-frame]')), shown($('[data-preview-canvas]')), text('[data-preview]'), text('[data-preview-problem]')];`, [true, false, '부위를 넣으면 여기서 움직여요', '몸 부위를 그리거나 대기 동작에 프레임을 넣어 주세요']);
  await check('editor: 열기 / 저장 wait for a later issue, 새로 만들기 and 불러오기 are on', editor, `return [$$('.topbar [data-action]').map((b) => b.textContent.trim() + (b.disabled ? ':off' : '')), $$('.topbar [data-import]').map((b) => b.textContent.trim() + (b.disabled ? ':off' : ''))];`,
    [['새로 만들기', '열기:off', '저장:off'], ['그림 불러오기', '레이어 파일', '시트 불러오기', '다른 캐릭터에서']]);
  await check('editor: the 캐릭터 tab is a placeholder, and back', editor, `$('[data-editor-tab=character]').click(); await wait(150); const placeholder = [shown($('[data-pane=character]')), $$('[data-pane=slots]').length]; $('[data-editor-tab=parts]').click(); await wait(150); return [$$('[data-editor-tab]').map((e) => e.textContent.trim()), placeholder, $$('[data-pane]').length];`,
    [['부위', '동작', '캐릭터'], [true, 0], 3]);
  await check('editor: lists characters over editor:list-characters', editor, `const r = await editorApi.listCharacters(); return [r.ok, r.value.find((c) => c.id === 'lila'), Object.keys(r.value[0]).sort(), text('[data-character-count]') === '캐릭터 ' + r.value.length + '개'];`,
    [true, { id: 'lila', name: '리라', builtin: true }, ['builtin', 'id', 'name'], true]);
  await check('editor: save and apply answer not_implemented', editor, `const rs = await Promise.all([editorApi.save(), editorApi.apply()]); return rs.map((r) => r.ok === false && r.error.code);`, Array(2).fill('not_implemented'));

  // Placement and undo (#58), with two synthetic parts put in over the test hooks.
  await check('editor: test hooks are on under PETNUDGE_EDITOR_TEST', editor, `return [new URLSearchParams(location.search).get('test'), typeof window.__editorTest, Object.keys(window.__editorTest).sort()];`, ['1', 'object', ['drawHit', 'importBytes', 'importPalette', 'importSheet', 'motion', 'openSheet', 'pixel', 'reset', 'selectClip', 'selectFrame', 'setPart', 'state', 'underlayPixel']]);
  await editor.run(PLACE_HELPERS);
  await check('placement: two parts get drawn rows, front-most on top, with thumbnails', editor, `await twoParts(); return [st().drawn, st().selected, rows(), [row('body').dataset.empty, row('head').dataset.empty], thumb('head'), thumb('body'), ['head', 'body'].map((id) => row(id).querySelector('.part-label').textContent.trim()), text('[data-requirements]')];`,
    [['body', 'head'], 'head', ['head', 'body'], ['false', 'false'], [28, 28, true], [36, 60, true], ['머리', '몸'], '필수 몸 ✓ 발 없음 (선택) 머리 ✓']);
  await check('placement: the canvas draws them back to front over the checkerboard', editor, `return [art(40, 44), art(32, 90), art(0, 0) === art(8, 0), art(0, 0) !== art(4, 0)];`, ['0,0,255,255', '255,0,0,255', true, true]);
  // The preview (#26 F): the pet's renderer drawing the built draft.
  await check('preview: drawn parts show in the preview; a draft that cannot be built keeps the picture and says why', editor, `await wait(400); const c = $('[data-preview-canvas]'); const drawn = [shown(c), previewInk() > 0, $$('[data-preview-problem]').length];
    __editorTest.setPart('head', rgba(0, 0, 0, 0, [0, 0, 0])); await wait(400); const broken = [shown(c), previewInk() > 0, text('[data-preview-problem]')]; undoButton().click(); await wait(400); return [drawn, broken, $$('[data-preview-problem]').length];`,
    [[true, true, 0], [true, true, '머리 부위를 그리거나, 몸을 한 덩어리로 정해 주세요'], 0]);
  await check('placement: the selected part has a 1px outline', editor, `const o = $('[data-overlay]'); return [o.dataset.selection, outline(34, 20), outline(34, 20, 1)];`, ['34,20,62,48', true, false]);
  await check('placement: clicking a layer row selects its part', editor, `pickRow('body'); await wait(80); return [st().selected, $('[data-overlay]').dataset.selection, $$('[data-layer] [data-pick][aria-pressed=true]').map((e) => e.closest('[data-layer]').dataset.layer)];`, ['body', '30,40,66,100', ['body']]);
  await check('placement: arrows move 1px, Shift+arrows 8px', editor, `key('ArrowRight'); key('ArrowRight'); key('ArrowRight'); key('ArrowDown', { shiftKey: true }); key('ArrowLeft'); await wait(80); return [box('body'), $('[data-overlay]').dataset.selection];`, [[32, 48, 68, 108], '32,48,68,108']);
  await check('placement: quick nudges are one undo step, and redo', editor, `key('z', { metaKey: true }); await wait(80); const undone = box('body'); key('z', { metaKey: true, shiftKey: true }); await wait(80); return [undone, box('body'), st().canRedo];`, [[30, 40, 66, 100], [32, 48, 68, 108], false]);
  await check('placement: a part stops at the canvas edge', editor, `await wait(600); for (let i = 0; i < 4; i++) key('ArrowDown', { shiftKey: true }); for (let i = 0; i < 6; i++) key('ArrowRight', { shiftKey: true }); await wait(80); return box('body');`, [60, 52, 96, 112]);
  await check('placement: dragging moves the part under the pointer, snapped to pixels', editor, `await twoParts(); const at = drag(40, 30, [[2, 1], [5.3, -2.8], [5, -3]]); await wait(80); return [at, st().selected, box('head')];`, ['head', 'head', [39, 17, 67, 45]]);
  await check('placement: a drag is one undo step', editor, `undoButton().click(); await wait(80); return [box('head'), st().canRedo];`, [[34, 20, 62, 48], true]);
  await check('placement: a drag stops at the canvas edge', editor, `drag(40, 30, [[-50, -50]]); await wait(80); return box('head');`, [0, 0, 28, 28]);
  await check('placement: dragging a row onto the bottom edge of another draws it behind, with a drop line', editor, `await twoParts(); const line = await dragLayerRow('head', 'body', 'back'); await wait(80); return [line, rows(), st().drawn, art(40, 44), st().selected, st().parts.head.parent];`,
    ['back:body', ['body', 'head'], ['head', 'body'], '255,0,0,255', 'head', 'body']);
  await check('placement: Alt+↑ brings it forward again, undo and redo restore the order', editor, `row('head').querySelector('[data-pick]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true })); await wait(80); const front = [st().drawn, art(40, 44), document.activeElement === row('head').querySelector('[data-pick]')]; undoButton().click(); await wait(50); const behind = st().drawn; undoButton().click(); await wait(50); const start = st().drawn; $('[data-history=redo]').click(); await wait(80); return [front, behind, start, st().drawn];`,
    [[['body', 'head'], '0,0,255,255', true], ['head', 'body'], ['body', 'head'], ['head', 'body']]);
  await check('placement: clicking the canvas picks the top-most part under the pointer', editor, `await twoParts(); const a = drag(40, 44, []); const b = drag(32, 90, []); const c = drag(2, 2, []); return [a, b, c];`, ['head', 'body', 'body']);
  await check('placement: hovering a row lights its part and dims the others', editor, `row('body').dispatchEvent(new PointerEvent('pointerenter')); await wait(80); const lit = [$('[data-overlay]').dataset.hovered, art(32, 90), art(40, 25) !== '0,0,255,255']; row('body').dispatchEvent(new PointerEvent('pointerleave')); await wait(80); return [lit, $('[data-overlay]').dataset.hovered, art(40, 25)];`,
    [['body', '255,0,0,255', true], '', '0,0,255,255']);
  await check('placement: the eye hides a part on the canvas only, and adds no undo step', editor, `await twoParts(); row('head').querySelector('[data-eye]').click(); await wait(80); const hidden = [row('head').dataset.hidden, art(40, 25) !== '0,0,255,255', art(40, 44), drag(40, 44, [])]; undoButton().click(); await wait(80); const undone = st().drawn; $('[data-history=redo]').click(); await wait(80); const back = [st().drawn, st().hidden]; row('head').querySelector('[data-eye]').click(); await wait(80); return [hidden, undone, back, art(40, 25)];`,
    [['true', true, '255,0,0,255', 'body'], ['body'], [['body', 'head'], ['head']], '0,0,255,255']);
  await check('placement: a locked part cannot be picked or moved on the canvas', editor, `await twoParts(); row('head').querySelector('[data-lock]').click(); await wait(50); pickRow('body'); await wait(50); const picked = drag(40, 25, [[5, 5]]); await wait(50); pickRow('head'); await wait(50); key('ArrowRight'); key('Delete'); await wait(80); const after = [box('head'), row('head').dataset.locked]; row('head').querySelector('[data-lock]').click(); await wait(50); return [picked, after, drag(40, 25, [[1, 0]])];`,
    ['body', [[34, 20, 62, 48], 'true'], 'head']);
  await check('placement: a PNG dropped on an empty part fills it (centred), too big is refused', editor, `await twoParts(); await dropFile(row('hair.back'), await png(10, 6, '#00ff00', 'hair.png')); const filled = [st().drawn, box('hair.back'), st().selected, thumb('hair.back'), row('hair.back').dataset.empty]; await dropFile(row('leg.l'), await png(100, 20, '#00ff00')); return [filled, text('[data-notice]').includes('96×112'), box('leg.l')];`,
    [[['hair.back', 'body', 'head'], [43, 53, 53, 59], 'hair.back', [10, 6, true], 'false'], true, null]);
  await check('placement: a PNG dropped on a row replaces it, on the canvas fills the selected part, on ＋ 부위 makes a new part', editor, `await dropFile(row('head'), await png(8, 8, '#ffff00')); const replaced = box('head'); pickRow('mouth'); await wait(50); await dropFile($('[data-overlay]'), await png(4, 2, '#ff00ff')); const mouth = box('mouth'); await dropFile($('[data-add-part-open]'), await png(2, 2, '#ffffff', 'bow.png')); return [replaced, mouth, rows(), st().parts.bow, text('[data-notice]')];`,
    [[44, 52, 52, 60], [46, 55, 50, 57], ['bow', 'mouth', 'head', 'body', 'hair.back'], { parent: 'root', role: null, depth: 1, pivot: [48, 56], label: 'bow', variants: [] }, '']);
  await check('placement: Delete empties the selected part (it stays listed), undo brings it back', editor, `await twoParts(); pickRow('body'); await wait(50); key('Delete'); await wait(80); const gone = [st().drawn, rows(), row('body').dataset.empty, art(32, 90) !== '255,0,0,255']; key('z', { ctrlKey: true }); await wait(80); return [gone, box('body'), rows(), art(32, 90)];`,
    [[['head'], ['head'], 'true', true], [30, 40, 66, 100], ['head', 'body'], '255,0,0,255']);
  await check('placement: the guides show the feet line and head box, and toggle off', editor, `const o = $('[data-overlay]'); const on = [o.dataset.feet, o.dataset.head, overlayAt(2, 100 * zoom()), overlayAt(0, 60 * zoom())]; $('[data-guide=feet]').click(); $('[data-guide=border]').click(); await wait(80); const off = [overlayAt(2, 100 * zoom()), overlayAt(0, 60 * zoom()), $$('[data-guide][aria-pressed=false]').map((e) => e.dataset.guide)]; $('[data-guide=feet]').click(); $('[data-guide=border]').click(); await wait(50); return [on, off];`,
    [['100', '34,20,62,48', true, true], [false, false, ['border', 'feet']]]);
  for (const z of [6, 2, 4]) {
    await check(`placement: at ${z}× the canvas, overlay and pointer stay on the pixel grid`, editor, `$('[data-zoom-option="${z}"]').click(); await wait(100); const c = $('[data-canvas]'); const o = $('[data-overlay]'); const [cr, or] = [c.getBoundingClientRect(), o.getBoundingClientRect()];
      const same = cr.left === or.left && cr.top === or.top && cr.width === or.width && cr.height === or.height;
      const at = drag(35, 21, [[1, 1]]); await wait(80); const moved = box('head'); undoButton().click(); await wait(50);
      return [c.dataset.zoom, c.clientWidth, c.clientHeight, o.width, same, text('#canvas-title'), at, moved, outline(34, 20), $$('[data-zoom-option][aria-pressed=true]').map((e) => e.dataset.zoomOption)];`,
      [String(z), 96 * z, 112 * z, 96 * z, true, `캔버스 96×112 · ${z}배`, 'head', [35, 21, 63, 49], true, [String(z)]]);
  }

  // Free parts (#71): adding a part, hanging it on another by dragging, its properties, its pivot.
  await check('parts: ＋ 부위 adds a named part with a role and a parent, selected, one undo step', editor, `await twoParts(); $('[data-add-part-open]').click(); await wait(50); const f = $('[data-add-part]');
    const set = (sel, v) => { const el = f.querySelector(sel); el.value = v; el.dispatchEvent(new Event(el.tagName === 'INPUT' ? 'input' : 'change', { bubbles: true })); };
    set('[name=label]', 'Tail'); set('[name=role]', 'tail'); set('[name=parent]', 'body'); await wait(30); f.querySelector('[data-add-part-ok]').click(); await wait(80);
    const added = [st().selected, st().parts.tail, row('tail')?.dataset.depth, row('tail')?.dataset.parent, row('tail').querySelector('small').textContent.trim(), $$('[data-layer]')[0].dataset.layer, !!$('[data-add-part]')];
    undoButton().click(); await wait(80); return [added, 'tail' in st().parts];`,
    [['tail', { parent: 'body', role: 'tail', depth: 2, pivot: [48, 56], label: 'Tail', variants: [] }, '2', 'body', '꼬리 · 비어 있음', 'tail', false], false]);
  await check('parts: dropping a row on the middle of another hangs it there, with a drop hint; the pixels stay', editor, `await twoParts(); __editorTest.setPart('hair.front', rgba(30, 14, 66, 22, [0, 200, 0])); await wait(50);
    const was = [st().parts['hair.front'].parent, box('hair.front')]; const hint = await dragOntoRow('hair.front', 'body'); await wait(80);
    const hung = [hint, st().parts['hair.front'].parent, st().parts['hair.front'].depth, row('hair.front').dataset.depth, box('hair.front'), text('[data-notice]')]; undoButton().click(); await wait(80); return [was, hung, st().parts['hair.front'].parent];`,
    [['head', [30, 14, 66, 22]], [['parent:body', '↳ 몸에 붙이기'], 'body', 2, '2', [30, 14, 66, 22], '앞머리을(를) 몸에 붙였어요'], 'head']);
  await check('parts: a part cannot hang on what hangs on it: the hint says so and nothing changes', editor, `const hint = await dragOntoRow('body', 'eye.l'); await wait(80); return [hint, st().parts.body.parent, text('[data-notice]').includes('자기')];`,
    [['parent:eye.l', '붙일 수 없어요'], 'root', true]);
  await check('parts: the properties box renames, re-roles and re-parents the selected part', editor, `await wait(350); pickRow('hair.front'); await wait(50); const set = (sel, v, ev) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event(ev, { bubbles: true })); };
    set('[data-prop=label]', '앞머리카락', 'change'); await wait(30); set('[data-prop=role]', 'accessory', 'change'); await wait(30); set('[data-prop=parent]', 'root', 'change'); await wait(50);
    const p = st().parts['hair.front']; return [p.label, p.role, p.parent, row('hair.front').dataset.depth, row('hair.front').querySelector('.part-label').textContent.trim(), [...$('[data-prop=parent]').options].map((o) => o.value).includes('hair.front')];`,
    ['앞머리카락', 'accessory', 'root', '1', '앞머리카락', false]);
  await check('parts: the pivot is a cross on the canvas; dragging it moves the pivot only, one undo step', editor, `pickRow('head'); await wait(50); const o = $('[data-overlay]'); const before = [o.dataset.pivot, text('[data-prop=pivot]')];
    const at = drag(48, 34, [[1, 1], [3, 2]]); await wait(80); const after = [o.dataset.pivot, box('head'), st().parts.head.pivot, text('[data-prop=pivot]')]; undoButton().click(); await wait(80); return [before, at, after, o.dataset.pivot];`,
    [['48,34', '기준점48, 34 (가운데)'], 'head', ['51,36', [34, 20, 62, 48], [51, 36], '기준점51, 36'], '48,34']);
  await check('parts: 부위 지우기 takes a part out; what hung on it hangs on its parent', editor, `pickRow('head'); await wait(50); $('[data-delete-part]').click(); await wait(80); const gone = ['head' in st().parts, st().parts['eye.l'].parent, st().selected]; undoButton().click(); await wait(80); return [gone, st().parts['eye.l'].parent];`,
    [[false, 'body', null], 'head']);

  // The canvas size (#71): clamped, parts keep their ground, shrinking asks first.
  await check('canvas: a bigger canvas keeps the parts standing on the same ground', editor, `await twoParts(); const set = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('[data-canvas-w]', '112'); set('[data-canvas-h]', '125'); await wait(30); $('[data-canvas-apply]').click(); await wait(100);
    return [st().canvas, box('body'), text('#canvas-title'), $('[data-canvas]').width, $('[data-canvas-h]').value, !!$('[data-resize-confirm]')];`,
    [{ w: 112, h: 128 }, [38, 56, 74, 116], '캔버스 112×128 · 4배', 112, '128', false]);
  await check('canvas: shrinking that cuts pixels asks first, naming the parts; cancel keeps it, ok cuts', editor, `const set = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('[data-canvas-w]', '48'); set('[data-canvas-h]', '48'); await wait(30); $('[data-canvas-apply]').click(); await wait(80); const asked = text('[data-resize-confirm] span');
    $('[data-resize-cancel]').click(); await wait(50); const kept = [st().canvas, !!$('[data-resize-confirm]')]; $('[data-canvas-apply]').click(); await wait(80); $('[data-resize-ok]').click(); await wait(100);
    const cut = [st().canvas, box('body'), $('[data-canvas]').width]; undoButton().click(); await wait(80); undoButton().click(); await wait(80); return [asked, kept, cut, st().canvas];`,
    ['48×48로 줄이면 잘려요: 몸 864픽셀, 머리 784픽셀', [{ w: 112, h: 128 }, false], [{ w: 48, h: 48 }, [6, 0, 42, 36], 48], { w: 96, h: 112 }]);

  // Bringing pictures in (#57): one picture cut into parts, a layered file, another character's parts.
  await editor.run(CUT_HELPERS);
  await check('import: 그림 불러오기 (bytes over editor:test-import) shows the picture as the 원본 underlay', editor, `const r = await loadPicture(); await wait(100); const u = st().underlay;
    return [r, u.name, u.rest, u.restCount, st().tool, st().drawn, $('[data-underlay] .part-label')?.textContent, shown($('[data-cutout]')), Number(art(40, 60).split(',')[0]) > 120, art(40, 60) !== '255,0,0,255'];`,
    ['ok', 'char.png', [10, 10, 70, 100], 24 * 24 + 36 * 60 + 4 * 20 + 16, 'box', [], '원본', true, true, true]);
  await check('import: a picture bigger than the canvas gets the size guidance', editor, `const r = await __editorTest.importBytes('image', 'big.png', await pngBytes(100, 120, [['#ff0000', 0, 0, 4, 4]])); return [r.includes('96×112 이하'), st().underlay.name];`, [true, 'char.png']);
  await check('cutout: dragging a box selects the pixels in it', editor, `press(36, 10, [[10, 10], [23, 23]]); await wait(80); return [...pick(), $('[data-overlay]').dataset.picked, text('[data-picked-chip]')];`,
    [576, [36, 10, 60, 34], '576', '576픽셀']);
  await check('cutout: 부위에 넣기 puts the selection in the part at the same coordinates and takes it out of the 원본', editor, `await cutTo('head'); const u = st().underlay;
    return [box('head'), px('head', 36, 10) === BLUE, px('head', 59, 33) === BLUE, under(36, 10), u.restCount, u.rest, st().picked, rows(), st().selected, text('[data-notice]')];`,
    [[36, 10, 60, 34], true, true, 0, 36 * 60 + 80 + 16, [10, 10, 70, 100], 0, ['head'], 'head', '']);
  await check('cutout: undo puts the pixels back in the 원본 and empties the part, redo cuts again', editor, `undoButton().click(); await wait(80); const undone = [box('head'), under(36, 10) === BLUE, st().underlay.restCount]; $('[data-history=redo]').click(); await wait(80); return [undone, box('head'), under(36, 10)];`,
    [[null, true, 2832], [36, 10, 60, 34], 0]);
  await check('cutout: same-colour select takes the touching region of exactly that colour', editor, `await tool('color'); press(40, 60); await wait(80); return [st().tool, ...pick()];`, ['color', 2160, [30, 40, 66, 100]]);
  if (process.env.EDITOR_CHECK_CUTOUT_SHOT) {
    const { data } = await editor.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(process.env.EDITOR_CHECK_CUTOUT_SHOT, Buffer.from(data, 'base64'));
    console.log(`  screenshot: ${process.env.EDITOR_CHECK_CUTOUT_SHOT}`);
  }
  await check('cutout: Shift adds a region, Alt takes a box away', editor, `press(67, 45, [], { shiftKey: true }); await wait(50); const added = pick(); await tool('box'); press(30, 40, [[35, 29]], { altKey: true }); await wait(80); return [added, pick()];`,
    [[2240, [30, 40, 70, 100]], [1160, [30, 40, 70, 100]]]);
  await check('cutout: the cut keeps exact positions for a combined selection', editor, `await cutTo('body'); return [box('body'), px('body', 30, 70) === RED, px('body', 30, 69), px('body', 69, 59) !== 0, under(30, 69) === RED, under(30, 70)];`,
    [[30, 40, 70, 100], true, 0, true, true, 0]);
  await check('cutout: Esc clears the selection, ⌘A selects the whole picture', editor, `key('a', { metaKey: true }); await wait(50); const all = st().picked; key('Escape'); await wait(50); return [all, st().picked, $('[data-select=clear]').disabled];`, [96 * 112, 0, true]);
  await check('cutout: a selection with nothing drawn in it is refused and adds no step', editor, `press(80, 100, [[10, 10]]); await wait(50); const picked = st().picked; await cutTo('arm.l'); return [picked, text('[data-notice]').includes('고른 픽셀이 없어요'), box('arm.l'), st().picked];`,
    [121, true, null, 121]);
  await check('cutout: the selection dropped on a part row goes into that part', editor, `key('Escape'); await tool('color'); press(11, 11); await wait(50); const dt = new DataTransfer(); dt.setData('application/x-petnudge-selection', '16'); const target = row('hair.front');
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); await wait(80);
    return [box('hair.front'), px('hair.front', 10, 10) === GREEN, under(10, 10), st().picked];`, [[10, 10, 14, 14], true, 0, 0]);
  await check('cutout: a cut can go into a closed eye or a new part', editor, `await tool('box'); press(30, 40, [[5, 5]]); await wait(50); await cutTo('eye.l:closed'); const eye = st().parts['eye.l'].variants; key('a', { metaKey: true }); await wait(30); await cutTo('new'); return [eye, st().drawn.at(-1), st().parts[st().drawn.at(-1)].label.startsWith('새 부위'), st().underlay.restCount];`,
    [['closed'], 'part', true, 0]);
  await check('cutout: the 원본 has its own eye, view only (no undo step)', editor, `undoButton().click(); await wait(80); const undoBefore = st().canUndo; const before = art(30, 69); $('[data-underlay] [data-eye]').click(); await wait(80); const hidden = [st().underlay.shown, $('[data-underlay]').dataset.hidden, art(30, 69) !== before]; $('[data-underlay] [data-eye]').click(); await wait(50); return [hidden, st().underlay.shown, st().canUndo === undoBefore];`,
    [[false, 'true', true], true, true]);
  await check('cutout: the move tool picks and drags parts again', editor, `await tool('move'); const at = drag(40, 20, [[2, 0]]); await wait(80); const moved = box('head'); undoButton().click(); await wait(50); return [at, moved, $('[data-overlay]').dataset.tool];`, ['head', [38, 10, 62, 34], 'move']);
  await check('import: a PNG dropped on the canvas with nothing selected becomes the 원본', editor, `__editorTest.reset(); await wait(50); await dropFile($('[data-overlay]'), await png(10, 6, '#00ff00', 'dropped.png')); return [st().underlay?.name, st().underlay?.rest, st().drawn, st().tool];`,
    ['dropped.png', [43, 53, 53, 59], [], 'box']);

  // A small layered file made here: a part name, an old fixed name, two other names, one empty layer.
  const pxoFile = path.join(profile, 'parts.pxo');
  const block = ([x0, y0, x1, y1], [r, g, b]) => {
    const rgba = new Uint8Array(96 * 112 * 4);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set([r, g, b, 255], (y * 96 + x) * 4);
    return rgba;
  };
  await writePxo(pxoFile, { width: 96, height: 112, layers: [
    { name: 'torso.chest', group: '', rgba: block([30, 50, 66, 100], [255, 0, 0]) },
    { name: 'head', group: 'face', rgba: block([34, 20, 62, 48], [0, 0, 255]) },
    { name: 'Ribbon 1', group: '', rgba: block([50, 14, 58, 20], [255, 0, 255]) },
    { name: 'Sketch', group: '', rgba: block([0, 0, 96, 112], [9, 9, 9]) },
    { name: 'empty', group: '', rgba: new Uint8Array(96 * 112 * 4) }
  ] });
  const pxoBytes = JSON.stringify([...readFileSync(pxoFile)]);
  await check('layered: a .pxo fills parts by name and makes new parts for the rest, nothing asked, one undo step', editor, `__editorTest.reset(); await wait(30); const r = await __editorTest.importBytes('layered', 'parts.pxo', ${pxoBytes}); await wait(100);
    const placed = [r, st().drawn, box('ribbon1'), box('head'), st().parts.sketch?.label, text('[data-notice]')]; undoButton().click(); await wait(80); return [placed, st().drawn, 'ribbon1' in st().parts, st().canUndo];`,
    [['ok', ['body', 'head', 'ribbon1', 'sketch'], [50, 14, 58, 20], [34, 20, 62, 48], 'Sketch', 'parts.pxo에서 레이어 4개를 넣었어요 (새 부위 2개)'], [], false, false]);
  await check('layered: a file other than .pxo/.aseprite is refused with a message', editor, `return await __editorTest.importBytes('layered', 'art.psd', [1, 2, 3]);`, '레이어 파일은 .pxo나 .aseprite만 읽을 수 있어요: art.psd');

  // Sprite sheets (#26): an original sheet made here, 72×72 cells in 5 columns,
  // 4 rows: idle 2 cells, walk 4 (an empty cell in the middle), patted 2, sleep 2.
  // Each figure is 32×48 at (20, 20) in its cell, 4px further right in each
  // column (so the frames differ and the onion skin shows); on the 96×112
  // canvas without parts the first stands at the bottom: 32..64 × 64..112.
  const SHEET = `window.sheetBytes = (cell = 72, figure = [20, 20, 32, 48]) => {
    const used = [[0, 1], [0, 1, 3, 4], [0, 1], [0, 1]]; const colors = ['#4080ff', '#40c080', '#ff8040', '#a060e0'];
    const [fx, fy, fw, fh] = figure;
    return pngBytes(cell * 5, cell * 4, used.flatMap((cols, row) => cols.map((col) => [colors[row], col * cell + fx + col * 4, row * cell + fy, fw, fh])));
  };
  window.ROWS = { 0: 'idle', 1: 'walk', 2: 'patted', 3: 'sleep' };
  window.GRID = { cellW: 72, cellH: 72, x0: 0, y0: 0, gapX: 0, gapY: 0 };
  window.setInput = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  window.setAction = (row, name) => { const el = $('[data-sheet-row="' + row + '"] [data-row-action]'); el.value = name; el.dispatchEvent(new Event('change', { bubbles: true })); };
  window.sheetCell = (col, row) => { const c = $('[data-sheet-view]'); const r = c.getBoundingClientRect(); const z = Number(c.dataset.zoom); c.dispatchEvent(new MouseEvent('click', { clientX: r.left + (col * 72 + 36) * z, clientY: r.top + (row * 72 + 36) * z, bubbles: true })); };
  window.rowCells = () => $$('[data-sheet-row] .row-name small').map((e) => e.textContent.trim());
  return true;`;
  await editor.run(SHEET);
  const HIT = { head: [[32, 64, 64, 83]], chest: [[32, 83, 64, 97]], belly: [[32, 97, 64, 112]] };
  await check('sheet: one row per action, the empty cell left out, 120ms frames with touch boxes from the outline', editor, `__editorTest.reset(); await wait(30); const r = await __editorTest.importSheet(await sheetBytes(), GRID, ROWS, 'right'); await wait(80); const c = st().clips;
    return [r, Object.keys(c).sort(), ['idle', 'walk', 'patted', 'sleep'].map((n) => c[n].frames), c.walk.ms, c.idle.loopFrom, c.idle.hit[0], c.walk.hit.length, c.walk.facing, c.idle.facing, st().canvas, text('[data-notice]')];`,
    ['ok', ['idle', 'patted', 'sleep', 'walk'], [2, 4, 2, 2], [120, 120, 120, 120], 0, HIT, 4, 'right', null, { w: 96, h: 112 }, 'sheet.png에서 동작 4개(프레임 10장)를 넣었어요']);
  await check('preview: with the sheet in, 쓰다듬기 (chosen in the 동작 tab) shows its own frames, not the idle ones', editor, `await wait(400); const idle = [previewHas('#4080ff'), previewHas('#ff8040')]; __editorTest.selectClip('patted'); await wait(100); const patted = [previewHas('#4080ff'), previewHas('#ff8040')]; __editorTest.selectClip('idle'); await wait(100); return [idle, patted];`,
    [[true, false], [false, true]]);
  await check('sheet: one undo takes all four clips away, redo brings them back', editor, `undoButton().click(); await wait(80); const undone = [Object.keys(st().clips), st().canUndo]; $('[data-history=redo]').click(); await wait(80); return [undone, Object.keys(st().clips).length];`,
    [[[], false], 4]);
  await check('sheet: cells bigger than the canvas grow it first, past the limits it is refused', editor, `__editorTest.reset(); await wait(30); const grid = { ...GRID, cellW: 120, cellH: 120 };
    const grown = await __editorTest.importSheet(await sheetBytes(120, [20, 20, 80, 90]), grid, { 0: 'idle' }); const g = [grown, st().canvas, st().clips.idle.frames, text('[data-notice]').endsWith('캔버스 120×120')];
    __editorTest.reset(); await wait(30); const refused = await __editorTest.importSheet(await sheetBytes(170, [0, 0, 10, 10]), { ...GRID, cellW: 170, cellH: 170 }, { 0: 'idle' });
    return [g, refused, st().clips, st().canvas];`,
    [['ok', { w: 120, h: 120 }, 2, true], '칸이 170×170예요. 캔버스는 160×192까지라 담을 수 없어요', {}, { w: 96, h: 112 }]);
  await check('sheet: shrinking the canvas over frame art asks first, naming the action', editor, `__editorTest.reset(); await wait(30); await __editorTest.importSheet(await sheetBytes(120, [20, 20, 80, 90]), { ...GRID, cellW: 120, cellH: 120 }, { 0: 'idle' }); await wait(50);
    setInput('[data-canvas-w]', '48'); setInput('[data-canvas-h]', '48'); await wait(30); $('[data-canvas-apply]').click(); await wait(80); const asked = text('[data-resize-confirm] span'); $('[data-resize-cancel]').click(); await wait(50);
    return [/^48×48로 줄이면 잘려요: 대기 동작 \\d+픽셀$/.test(asked), st().canvas];`,
    [true, { w: 120, h: 120 }]);
  await check('sheet dialog: opens on the sheet, cut on the grid typed in; empty cells are left out', editor, `__editorTest.reset(); await wait(30); await __editorTest.openSheet(await sheetBytes()); await wait(100);
    const open = [$('[data-sheet-dialog]').open, text('#sheet-dialog-title')]; setInput('[data-grid=cellW]', 72); setInput('[data-grid=cellH]', 72); await wait(250);
    const v = $('[data-sheet-view]'); return [open, $$('[data-sheet-row]').length, rowCells(), v.width / Number(v.dataset.zoom), $('[data-dialog-ok]').disabled];`,
    [[true, '시트 불러오기 sheet.png · 360×288'], 4, ['2칸', '4칸', '2칸', '2칸'], 360, true]);
  await check('sheet dialog: a click puts an empty cell in and a drawn one out; walk asks which way it looks', editor, `sheetCell(2, 1); await wait(50); const added = rowCells()[1]; sheetCell(2, 1); sheetCell(0, 0); await wait(50); const taken = rowCells(); sheetCell(0, 0); await wait(30);
    setAction(0, 'idle'); setAction(1, 'walk'); await wait(50); const walk = [$$('[data-facing]').map((b) => b.textContent.trim()), $('[data-facing=left]').getAttribute('aria-checked'), $$('[data-replaces]').length, $('[data-dialog-ok]').disabled];
    return [added, taken, walk];`,
    ['5칸', ['1칸', '4칸', '2칸', '2칸'], [['왼쪽을 봄', '오른쪽을 봄'], 'true', 0, false]]);
  await check('sheet dialog: a grid too fine is not cut (under 8px, over 1024 cells): it says so and blocks 불러오기', editor, `const fine = async (w, h) => { setInput('[data-grid=cellW]', w); setInput('[data-grid=cellH]', h); await wait(30); return [text('[data-sheet-fine]'), $$('[data-sheet-row]').length, $('[data-dialog-ok]').disabled]; };
    const tiny = await fine(4, 72); const many = await fine(8, 8); const typing = [await fine(1, 1), await fine(72, 72)]; await wait(250); return [tiny, many, typing, $$('[data-sheet-fine]').length, rowCells(), $('[data-dialog-ok]').disabled];`,
    [['칸이 너무 작아요 (최소 8px, 1024칸까지)', 0, true], ['칸이 너무 작아요 (최소 8px, 1024칸까지)', 0, true], [['칸이 너무 작아요 (최소 8px, 1024칸까지)', 0, true], ['', 0, true]], 0, ['2칸', '4칸', '2칸', '2칸'], false]);
  await check('sheet dialog: cells too big say why and block 불러오기; a bigger canvas is said first', editor, `setInput('[data-grid=cellW]', 170); await wait(250); const refused = [text('[data-sheet-error]'), $('[data-dialog-ok]').disabled];
    setInput('[data-grid=cellW]', 120); await wait(250); const grow = [text('[data-sheet-grow]'), $('[data-dialog-ok]').disabled]; setInput('[data-grid=cellW]', 72); await wait(250); return [refused, grow, $$('[data-sheet-grow]').length];`,
    [['칸이 170×72예요. 캔버스는 160×192까지라 담을 수 없어요', true], ['캔버스를 120×112로 키울게요', false], 0]);
  await check('sheet dialog: 불러오기 brings the chosen rows in, one step; an action with a clip says 바꿔요 next time', editor, `$('[data-facing=right]').click(); await wait(30); $('[data-sheet-dialog] [data-dialog-ok]').click(); await wait(100);
    const done = [$('[data-sheet-dialog]').open, Object.keys(st().clips).sort(), st().clips.walk.facing, st().clips.walk.frames, st().canUndo];
    await __editorTest.openSheet(await sheetBytes()); await wait(100); setInput('[data-grid=cellW]', 72); setInput('[data-grid=cellH]', 72); await wait(250); setAction(0, 'idle'); setAction(2, 'patted'); await wait(50);
    const marks = $$('[data-sheet-row]').map((r) => r.querySelector('[data-replaces]') ? 1 : 0); $('[data-sheet-dialog] [data-dialog-cancel]').click(); await wait(80);
    return [done, marks, $('[data-sheet-dialog]').open, Object.keys(st().clips).sort()];`,
    [[false, ['idle', 'walk'], 'right', 4, true], [1, 0, 0, 0], false, ['idle', 'walk']]);

  // The 동작 tab (#26): the actions, playing and stepping frames, the onion skin, the timeline.
  await check('sheet dialog: a row with an action plays its cells beside it; walk plays as it walks left', editor, `await __editorTest.openSheet(await sheetBytes()); await wait(100); setInput('[data-grid=cellW]', 72); setInput('[data-grid=cellH]', 72); await wait(250);
    const none = $$('[data-row-preview]').length; setAction(0, 'idle'); setAction(1, 'walk'); await wait(150); const p = $('[data-row-preview="0"]'); const d = p.getContext('2d').getImageData(48, 90, 1, 1).data;
    const walk = getComputedStyle($('[data-row-preview="1"]')).transform; $('[data-facing=right]').click(); await wait(50); const mirrored = getComputedStyle($('[data-row-preview="1"]')).transform; $('[data-sheet-dialog] [data-dialog-cancel]').click(); await wait(50);
    return [none, $$('[data-row-preview]').length, [p.width, p.height], [...d].join(','), walk, mirrored];`,
    [0, 0, [96, 112], '64,128,255,255', 'none', 'matrix(-1, 0, 0, 1, 0, 0)']);
  await check('motion: the 동작 tab lists the actions with frames, and no frames for a sheet-only character', editor, `__editorTest.reset(); await wait(30); await __editorTest.importSheet(await sheetBytes(), GRID, ROWS); $('[data-editor-tab=motion]').click(); await wait(200);
    return [$$('[data-pane]').map((e) => e.dataset.pane), $$('[data-clip]').map((b) => b.textContent.trim().replace(/\\s+/g, ' ')), __editorTest.motion(), $('[data-frame-canvas]').dataset.zoom > 0, $$('[data-timeline-frame]').length];`,
    [['clips', 'frames', 'preview'], ['대기 프레임 2장', '걷기 프레임 4장', '쓰다듬기 프레임 2장', '삐짐 프레임 없음', '콕 프레임 없음', '끌림 프레임 없음', '잠 프레임 2장', '축하 프레임 없음'], { clip: 'idle', frame: 0, playing: false, onion: [] }, true, 2]);
  const PALETTE = `window.chips = () => $$('[data-chip]').map((b) => b.dataset.color ?? '');
    window.hexBytes = (text) => [...new TextEncoder().encode(text)];
    window.enter = (sel) => $(sel).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return true;`;
  await editor.run(PALETTE);
  await check('palette: the panel shows the colours of the sheet, most used first, after a transparent chip', editor, `return [chips(), st().palette, st().hasPalette, st().colors, text('[data-palette-count]'), $('[data-palette-only]').checked];`,
    [['', '#40c080', '#4080ff', '#ff8040', '#a060e0'], ['#40c080', '#4080ff', '#ff8040', '#a060e0'], false, { primary: 1, secondary: 0 }, '4/64', true]);
  await check('palette: ＋ adds a chip and opens its hex; typing a colour sets it; undo takes both back', editor, `$('[data-palette-add]').click(); await wait(80); const added = [chips().length, st().palette.at(-1), !!$('[data-chip-hex]'), st().colors.primary, st().hasPalette];
    setInput('[data-chip-hex]', 'ff00ff'); enter('[data-chip-hex]'); await wait(80); const typed = [st().palette.at(-1), chips().at(-1), !!$('[data-chip-hex]')];
    undoButton().click(); await wait(50); undoButton().click(); await wait(80); return [added, typed, st().palette, st().hasPalette];`,
    [[6, '#000000', true, 5, true], ['#ff00ff', '#ff00ff', false], ['#40c080', '#4080ff', '#ff8040', '#a060e0'], false]);
  await check('palette: left click is the main colour, right click the second one, and a duplicate hex is refused', editor, `$('[data-chip="3"]').click(); $('[data-chip="2"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await wait(50); const picked = st().colors;
    $('[data-chip="2"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(80); setInput('[data-chip-hex]', '40c080'); enter('[data-chip-hex]'); await wait(50);
    const refused = [!!$('[data-chip-hex]'), $('[data-chip-hex]')?.classList.contains('bad'), st().palette, text('[data-palette-notice]')]; $('[data-chip-hex]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait(30);
    return [picked, refused, !!$('[data-chip-hex]')];`,
    [{ primary: 3, secondary: 2 }, [true, true, ['#40c080', '#4080ff', '#ff8040', '#a060e0'], '이미 팔레트에 있는 색이에요'], false]);
  await check('palette: a .hex file through the test door replaces the palette, as one undo step', editor, `const r = await __editorTest.importPalette('mine.hex', hexBytes('ff0000\\n#00ff00\\n0000ff\\n')); await wait(80); const got = [r, chips(), st().hasPalette, text('[data-palette-notice]')];
    undoButton().click(); await wait(80); return [got, st().palette, st().hasPalette];`,
    [['ok', ['', '#ff0000', '#00ff00', '#0000ff'], true, 'mine.hex에서 색 3개를 가져왔어요'], ['#40c080', '#4080ff', '#ff8040', '#a060e0'], false]);
  await check('palette: a file that is neither .hex nor .gpl is refused and leaves the palette alone', editor, `const r = await __editorTest.importPalette('notes.txt', hexBytes('hello there')); return [r, st().hasPalette];`, ['notes.txt은 .hex나 .gpl 팔레트 파일이 아니에요', false]);
  await check('palette: 그림에서 다시 모으기 puts the pictures colours back', editor, `await __editorTest.importPalette('mine.hex', hexBytes('ff0000\\n')); await wait(50); const had = [st().palette, $('[data-palette-gather]').disabled]; $('[data-palette-gather]').click(); await wait(80);
    const back = [st().palette, st().hasPalette, $('[data-palette-gather]').disabled]; undoButton().click(); await wait(50); undoButton().click(); await wait(80); return [had, back, st().hasPalette];`,
    [[['#ff0000'], false], [['#40c080', '#4080ff', '#ff8040', '#a060e0'], false, true], false]);
  await check('motion: pressing the head in the preview plays 쓰다듬기, as on the pet', editor, `await wait(500); const c = $('[data-preview-canvas]'); const r = c.getBoundingClientRect(); const scale = c.width / (96 + 12);
    window.__press = [r.left + (6 + 48) * scale, r.top + (6 + 70) * scale]; return [previewHas('#4080ff'), previewHas('#ff8040')];`, [true, false]);
  {
    const [x, y] = await editor.run(`return window.__press;`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await editor.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  }
  await check('motion: (the press) the preview plays 쓰다듬기 for a while', editor, `await wait(150); return [previewHas('#ff8040'), previewHas('#4080ff')];`, [true, false]);
  await check('motion: 쓰다듬기 chosen, Space plays (the frame changes), Space stops', editor, `$('[data-clip=patted]').click(); await wait(80); key(' '); const seen = new Set(); for (let i = 0; i < 12; i++) { seen.add(__editorTest.motion().frame); await wait(40); }
    const playing = __editorTest.motion(); key(' '); await wait(30); return [playing.clip, playing.playing, playing.onion, seen.size, __editorTest.motion().playing, $('[data-play]').getAttribute('aria-pressed')];`,
    ['patted', true, [], 2, false, 'false']);
  await check('motion: . steps a frame forward with the frame before under it (onion), , steps back', editor, `__editorTest.selectFrame(0); await wait(30); key('.'); await wait(50); const next = [__editorTest.motion(), $('[data-frame-canvas]').dataset.onion, $('[data-frame-canvas]').dataset.frame]; key(','); await wait(30); return [next, __editorTest.motion().frame, __editorTest.motion().onion];`,
    [[{ clip: 'patted', frame: 1, playing: false, onion: [0] }, '0', '1'], 0, []]);
  await check('motion: the keys do nothing in a text field, nor on another tab', editor, `const input = $('[data-frame-ms="0"]'); input.focus(); input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })); await wait(30); const inField = __editorTest.motion().playing; input.blur();
    $('[data-editor-tab=parts]').click(); await wait(100); key('.'); await wait(30); const other = __editorTest.motion().frame; $('[data-editor-tab=motion]').click(); await wait(150); return [inField, other];`, [false, 0]);
  await check('motion: the onion skin shows up to 3 frames each way, the next ones when asked', editor, `$('[data-frame-duplicate]').click(); await wait(30); $('[data-frame-duplicate]').click(); await wait(30); __editorTest.selectFrame(2); await wait(30); const one = __editorTest.motion().onion;
    $('[data-onion-count="2"]').click(); $('[data-onion-next]').click(); await wait(30); const two = __editorTest.motion().onion; $('[data-onion-on]').click(); await wait(30); const off = __editorTest.motion().onion;
    $('[data-onion-on]').click(); $('[data-onion-count="1"]').click(); $('[data-onion-next]').click(); await wait(30); return [st().clips.patted.frames, one, two, off];`,
    [4, [1], [1, 0, 3], []]);

  // Touch boxes per frame (#26 N), drawn over the frame canvas with the 터치 영역 tool (H).
  await editor.run(`
    window.hitPx = (x, y) => { const c = $('[data-hit-canvas]'); const z = Number($('[data-frame-canvas]').dataset.zoom); return c.getContext('2d').getImageData(Math.floor((x + 0.5) * z), Math.floor((y + 0.5) * z), 1, 1).data[3]; };
    window.hitEdge = (x, y) => { const c = $('[data-hit-canvas]'); const z = Number($('[data-frame-canvas]').dataset.zoom); return c.getContext('2d').getImageData(x * z, y * z, 1, 1).data[3]; };
    window.artPx = (x, y) => [...$('[data-frame-canvas]').getContext('2d').getImageData(x, y, 1, 1).data].join(',');
    // A drag over the frame canvas between two canvas pixels, in a few moves (a click when they are the same).
    window.hitDrag = (from, to, steps = 3) => { const c = $('[data-hit-canvas]'); const r = c.getBoundingClientRect(); const z = Number($('[data-frame-canvas]').dataset.zoom);
      const at = ([x, y]) => [r.left + (x + 0.5) * z, r.top + (y + 0.5) * z]; const fire = (type, [x, y]) => c.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 31, isPrimary: true, bubbles: true, cancelable: true }));
      const a = at(from); const b = at(to); fire('pointerdown', a); for (let i = 1; i <= steps; i++) fire('pointermove', [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]); fire('pointerup', b); };
    // Where sprite pixel (x, y) is on screen in the preview (6px margin around the 96×112 frame).
    window.previewAt = (x, y) => { const c = $('[data-preview-canvas]'); const r = c.getBoundingClientRect(); const s = r.width / (96 + 12); return [r.left + (6 + x + 0.5) * s, r.top + (6 + y + 0.5) * s]; };
    window.hitOf = (name) => st().clips[name].hit;
    return true;`);
  // A press in the preview over CDP, as the user's; answers the action it plays ('' for none).
  const pressPreview = async (x, y) => {
    const [px, py] = await editor.run(`return previewAt(${x}, ${y});`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await editor.send('Input.dispatchMouseEvent', { type, x: px, y: py, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    return editor.run(`await wait(60); return $('[data-preview-canvas]').dataset.reaction;`);
  };
  const reactionOver = () => editor.run(`for (let i = 0; i < 40 && $('[data-preview-canvas]').dataset.reaction; i++) await wait(100); return $('[data-preview-canvas]').dataset.reaction;`);
  await check('hit: the boxes show as faint outlines; H picks 터치 영역 and they fill see-through, the art unchanged', editor, `__editorTest.selectFrame(0); await wait(50); const art = artPx(48, 73);
    const view = [$('[data-hit-canvas]').dataset.tool, hitPx(48, 73), hitEdge(32, 64)]; key('h'); await wait(50);
    const hit = [$('[data-hit-canvas]').dataset.tool, hitPx(48, 73), hitEdge(32, 64), hitPx(48, 90), $$('[data-hit-choose]').map((b) => b.dataset.hitChoose), artPx(48, 73) === art];
    hitDrag([48, 73], [48, 73]); await wait(30); return [view, hit, $('[data-hit-canvas]').dataset.hitBox, hitPx(48, 73), artPx(48, 73) === art, hitOf('patted')[0].head];`,
    [['view', 0, 89], ['hit', 64, 255, 64, ['head', 'chest', 'belly'], true], '0', 102, true, [[32, 64, 64, 83]]]);
  await check('hit: dragging 쓰다듬기 frame 1\'s head box moves it there only, one undo step', editor, `const before = JSON.stringify(hitOf('patted').slice(1)); hitDrag([48, 73], [18, 13], 5); await wait(30);
    const moved = [hitOf('patted')[0].head, JSON.stringify(hitOf('patted').slice(1)) === before, $('[data-hit-canvas]').dataset.hitArea]; undoButton().click(); await wait(30); const undone = hitOf('patted')[0].head;
    $('[data-history=redo]').click(); await wait(30); return [moved, undone, hitOf('patted')[0].head];`,
    [[[[2, 4, 34, 23]], true, 'head'], [[32, 64, 64, 83]], [[2, 4, 34, 23]]]);
  await check('hit: a corner drag resizes down to 1×1; a drag on an empty spot draws a box for the area chosen; Delete takes it out', editor, `__editorTest.selectFrame(0); hitDrag([18, 13], [18, 13]); await wait(30); hitDrag([33, 22], [0, 0]); await wait(30); const small = hitOf('patted')[0].head; undoButton().click(); await wait(30);
    $('[data-hit-choose=chest]').click(); await wait(30); hitDrag([70, 10], [80, 20]); await wait(30); const drawn = [hitOf('patted')[0].chest, $('[data-hit-canvas]').dataset.hitBox, $('[data-hit-delete]').disabled];
    key('Delete'); await wait(30); return [small, hitOf('patted')[0].head, drawn, hitOf('patted')[0].chest, $('[data-hit-canvas]').dataset.hitBox];`,
    [[[2, 4, 3, 5]], [[2, 4, 34, 23]], [[[32, 83, 64, 97], [70, 10, 81, 21]], '1', false], [[32, 83, 64, 97]], '']);
  await check('hit: an area the user names gets a box of its own (drawHit); a name not lowerCamel is refused', editor, `const name = $('[data-hit-name]'); const enter = (v) => { name.value = v; name.dispatchEvent(new Event('input', { bubbles: true })); name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
    enter('Tail'); await wait(30); const refused = [name.classList.contains('bad'), $$('[data-hit-choose]').length]; enter('tail'); await wait(30); const added = [$$('[data-hit-choose]').map((b) => b.dataset.hitChoose), $('[data-hit-canvas]').dataset.hitArea];
    __editorTest.drawHit('tail', [0, 100, 8, 112]); await wait(30); const tail = hitOf('patted')[0].tail; undoButton().click(); await wait(30); $('[data-hit-choose=head]').click(); return [refused, added, tail, hitOf('patted')[0].tail];`,
    [[true, 3], [['head', 'chest', 'belly', 'tail'], 'tail'], [[0, 100, 8, 112]], undefined]);
  await check('hit: 모든 프레임에 적용 puts frame 1\'s boxes on every frame, one step', editor, `const first = JSON.stringify(hitOf('patted')[0]); $('[data-hit-all]').click(); await wait(30); const all = hitOf('patted').map((h) => JSON.stringify(h) === first);
    undoButton().click(); await wait(30); const undone = hitOf('patted').map((h) => JSON.stringify(h) === first); $('[data-history=redo]').click(); await wait(500); return [all, undone.slice(1).every((same) => !same)];`,
    [[true, true, true, true], true]);
  {
    const old = await pressPreview(48, 70);
    const moved = await pressPreview(18, 13);
    result('hit: in the preview the old head spot does nothing, the moved box plays 쓰다듬기', [old, moved], ['', 'patted']);
    await reactionOver();
  }
  await check('hit: on 걷기 frame 1 the head box moves, on every frame, the preview walking right (mirrored)', editor, `$('[data-clip=walk]').click(); await wait(50); hitDrag([48, 73], [18, 13], 4); await wait(30); $('[data-hit-all]').click(); $('[data-walk-way=R]').click(); await wait(600);
    return [$('[data-hit-canvas]').dataset.tool, hitOf('walk').map((h) => JSON.stringify(h.head)), st().clips.walk.facing];`,
    ['hit', Array(4).fill('[[2,4,34,23]]'), 'left']);
  {
    // walkR draws the left-facing art flipped: the box at x 2..34 shows at 62..94.
    const straight = await pressPreview(18, 13);
    const mirrored = await pressPreview(95 - 18, 13);
    result('hit: walkR (flipped) reacts at the mirrored spot only', [straight, mirrored], ['', 'patted']);
    await reactionOver();
  }
  if (process.env.EDITOR_CHECK_MOTION_SHOT) {
    // The 동작 tab mid touch-box editing: 걷기 frame 2 chosen, the onion skin 2 frames each way, its head box chosen.
    // (The next frames' toggle is set, not flipped: it is left as it was found.)
    await editor.run(`$('[data-walk-way=L]').click(); __editorTest.selectFrame(1); $('[data-onion-count="2"]').click(); window.__next = $('[data-onion-next]').getAttribute('aria-pressed'); if (__next !== 'true') $('[data-onion-next]').click(); await wait(50); hitDrag([18, 13], [18, 13]); await wait(400); return true;`);
    const { data } = await editor.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(process.env.EDITOR_CHECK_MOTION_SHOT, Buffer.from(data, 'base64'));
    console.log(`  screenshot: ${process.env.EDITOR_CHECK_MOTION_SHOT}`);
    await editor.run(`$('[data-onion-count="1"]').click(); if (__next !== 'true') $('[data-onion-next]').click(); await wait(30); return true;`);
  }
  await check('hit: H again goes back to viewing; another action\'s boxes stay its own', editor, `$('[data-walk-way=L]').click(); key('h'); await wait(30); $('[data-clip=patted]').click(); await wait(30);
    return [$('[data-hit-canvas]').dataset.tool, $$('[data-hit-choose]').length, hitOf('patted')[0].head, hitOf('idle')[0].head];`,
    ['view', 0, [[2, 4, 34, 23]], [[32, 64, 64, 83]]]);
  await check('motion: a frame taken out on the timeline comes back with undo', editor, `__editorTest.selectFrame(1); await wait(30); $('[data-frame-remove]').click(); await wait(80); const removed = [st().clips.patted.frames, $$('[data-timeline-frame]').length]; undoButton().click(); await wait(80); return [removed, st().clips.patted.frames, $$('[data-timeline-frame]').length];`,
    [[3, 3], 4, 4]);
  await check('motion: frame times one by one and all at once, with the total', editor, `const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set($('[data-frame-ms="0"]'), '200'); await wait(30); set($('[data-frame-ms="1"]'), '9'); await wait(50); const each = [st().clips.patted.ms, $('[data-frame-ms="1"]').value, text('[data-total]')]; set($('[data-ms-all]'), '100'); await wait(50);
    return [each, st().clips.patted.ms, text('[data-total]')];`,
    [[[200, 20, 120, 120], '20', '전체 460ms'], [100, 100, 100, 100], '전체 400ms']);
  await check('motion: dragging a frame moves it, dragging the 반복 mark splits start from loop; each one step', editor, `const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }; set($('[data-frame-ms="0"]'), '50'); await wait(50);
    const cell = (i) => $('[data-timeline-frame="' + i + '"]'); const fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 21, isPrimary: true, bubbles: true, cancelable: true }));
    const a = cell(0).getBoundingClientRect(); const b = cell(3).getBoundingClientRect(); fire(cell(0).querySelector('canvas'), 'pointerdown', a.left + 10, a.top + 20); fire(cell(0), 'pointermove', b.right - 5, b.top + 20); fire(cell(0), 'pointerup', b.right - 5, b.top + 20); await wait(50);
    const moved = [st().clips.patted.ms, __editorTest.motion().frame];
    const m = $('[data-loop-mark]').getBoundingClientRect(); const to = cell(2).getBoundingClientRect(); fire($('[data-loop-mark]'), 'pointerdown', m.left + 2, m.top + 10); fire($('[data-timeline-frames]'), 'pointermove', to.left + 1, to.top + 10); fire($('[data-timeline-frames]'), 'pointerup', to.left + 1, to.top + 10); await wait(50);
    const looped = [st().clips.patted.loopFrom, text('[data-total]'), $$('[data-timeline-frame]').findIndex((e) => e.querySelector('[data-loop-mark]'))];
    undoButton().click(); await wait(50); const undone = st().clips.patted.loopFrom; undoButton().click(); await wait(50); return [moved, looped, undone, st().clips.patted.ms];`,
    [[[100, 100, 100, 50], 3], [2, '전체 350ms · 처음 200ms 한 번, 반복 150ms', 2], 0, [50, 100, 100, 100]]);
  await check('motion: 템플릿으로 되돌리기 takes the frames out (프레임 없음), undo puts them back', editor, `$('[data-clip-reset]').click(); await wait(80); const reset = [st().clips.patted, text('[data-clip=patted] [data-clip-kind]'), $$('[data-timeline-frame]').length, $('[data-clip-reset]').disabled, text('[data-clip-hint]').length > 0];
    undoButton().click(); await wait(80); return [reset, st().clips.patted.frames, text('[data-clip=patted] [data-clip-kind]')];`,
    [[undefined, '프레임 없음', 0, true, true], 4, '프레임 4장']);
  await check('motion: walk previews either way; a character with parts shows 템플릿 for actions without frames', editor, `$('[data-clip=walk]').click(); await wait(50); const ways = $$('[data-walk-way]').map((b) => b.dataset.walkWay + ':' + b.getAttribute('aria-checked'));
    __editorTest.setPart('body', rgba(30, 40, 66, 100, [255, 0, 0])); await wait(50); const kind = text('[data-clip=pouty] [data-clip-kind]'); $('[data-clip=idle]').click(); $('[data-editor-tab=parts]').click(); await wait(150); return [ways, kind];`,
    [['L:true', 'R:false'], '템플릿']);

  await check('character: 다른 캐릭터에서 가져오기 lists lila\'s parts (converted) and what is dropped', editor, `__editorTest.reset(); await wait(30); $('[data-import=character]').click(); await wait(100); const s = $('[data-character-select]'); s.value = 'lila'; s.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
    for (let i = 0; i < 50 && ($('[data-loading]') || !$('[data-parts]')); i++) await wait(100);
    await wait(150);
    const parts = $$('[data-part]').map((e) => e.dataset.part);
    return [$('[data-character-dialog]').dataset.characterDialog, parts.includes('head') && parts.includes('body') && parts.includes('hair.front'), $$('[data-part] input:not(:checked)').map((e) => e.closest('[data-part]').dataset.part), /빠지는 것 \\d+개/.test(text('[data-dropped] summary')), $('[data-dropped]').open];`,
    ['parts', true, [], true, false]);
  await check('character: the ticked parts are copied in, one undo step', editor, `for (const input of $$('[data-part] input')) if (!['head', 'body'].includes(input.closest('[data-part]').dataset.part)) input.click(); await wait(50); $('[data-character-dialog] [data-dialog-ok]').click(); await wait(100);
    const copied = [$('[data-character-dialog]').open, st().drawn.slice().sort(), text('[data-notice]').includes('부위 2개')]; undoButton().click(); await wait(80); return [copied, st().drawn, st().canUndo];`,
    [[false, ['body', 'head'], true], [], false]);
  await check('character: 새로 만들기 › 기존 캐릭터에서 시작 shows what is dropped and starts from lila, undoable', editor, `$('[data-action=new]').click(); await wait(50); $('[data-new=character]').click(); await wait(100); const s = $('[data-character-select]'); if (s.value !== 'lila') { s.value = 'lila'; s.dispatchEvent(new Event('change', { bubbles: true })); } await wait(50);
    for (let i = 0; i < 50 && ($('[data-loading]') || !$('[data-dropped]')); i++) await wait(100);
    const dialog = [$('[data-character-dialog]').dataset.characterDialog, $('[data-dropped]').open, $$('[data-dropped] li').length > 0]; $('[data-character-dialog] [data-dialog-ok]').click(); await wait(150);
    const started = [st().drawn.length > 5, st().drawn.includes('head'), st().parts['eye.l'].parent, st().canUndo]; undoButton().click(); await wait(80); return [dialog, started, st().drawn];`,
    [['start', true, true], [true, true, 'head', true], []]);

  // Starter templates (#71): 새로 만들기 offers five, each its own canvas and parts.
  await check('templates: 새로 만들기 offers the five starter templates and an existing character', editor, `$('[data-action=new]').click(); await wait(50); const items = $$('[data-new-menu] [data-new]').map((b) => b.dataset.new); $('[data-action=new]').click(); await wait(50); return items;`,
    ['floater', 'critter', 'chibi', 'lila', 'tall', 'character']);
  const TEMPLATE_CASES = [
    ['tall', { w: 64, h: 160 }, 'biped', false],
    ['critter', { w: 72, h: 72 }, 'biped', true],
    ['floater', { w: 64, h: 64 }, 'legless', true],
    ['chibi', { w: 80, h: 96 }, 'biped', false]
  ];
  for (const [id, canvas, kind, merged] of TEMPLATE_CASES) {
    await check(`templates: ${id} starts a ${canvas.w}×${canvas.h} draft of empty parts, undoable`, editor, `await twoParts(); $('[data-action=new]').click(); await wait(50); $('[data-new=${id}]').click(); await wait(120);
      const c = $('[data-canvas]'); const s = st(); const started = [s.canvas, s.drawn, s.order.length > 3, c.width, c.height, text('#canvas-title'), $('[data-body-kind]').value, $('[data-merged]').checked, s.merged, $$('[data-new-menu]').length];
      undoButton().click(); await wait(80); return [started, st().canvas, st().drawn];`,
      [[canvas, [], true, canvas.w, canvas.h, `캔버스 ${canvas.w}×${canvas.h} · 4배`, kind, merged, merged, 0], { w: 96, h: 112 }, ['body', 'head']]);
  }
  await check('templates: a body without feet or head is enough once it is one piece', editor, `$('[data-action=new]').click(); await wait(50); $('[data-new=floater]').click(); await wait(100); __editorTest.setPart('body', rgbaOn(64, 64, 16, 16, 48, 52, [120, 200, 255])); await wait(80);
    const need = text('[data-requirements]'); $('[data-merged]').click(); await wait(80); const unmerged = [st().merged, text('[data-requirements]')]; undoButton().click(); await wait(50); return [need, unmerged, st().merged];`,
    ['필수 몸 ✓ 발 없음 (선택) 머리: 한 덩어리', [false, '필수 몸 ✓ 발 없음 (선택) 머리 없음'], true]);

  // Screenshots of the editor with the critter and the tall templates, synthetic art in their parts.
  if (process.env.EDITOR_CHECK_TEMPLATE_SHOTS) {
    const SHOT_ART = {
      critter: { 'foot.l': [22, 58, 32, 66, [90, 70, 60]], 'foot.r': [40, 58, 50, 66, [90, 70, 60]], body: [16, 18, 56, 60, [240, 190, 120]], 'eye.l': [26, 32, 30, 37, [30, 30, 40]], 'eye.r': [42, 32, 46, 37, [30, 30, 40]], mouth: [33, 42, 39, 44, [180, 60, 60]] },
      tall: { 'hair.back': [20, 6, 44, 34, [70, 50, 40]], body: [22, 40, 42, 96, [80, 120, 200]], 'leg.l': [24, 96, 31, 152, [50, 50, 70]], 'leg.r': [33, 96, 40, 152, [50, 50, 70]], 'arm.l': [16, 42, 22, 90, [230, 190, 160]], 'arm.r': [42, 42, 48, 90, [230, 190, 160]], head: [23, 10, 41, 36, [240, 200, 170]], 'eye.l': [27, 20, 30, 23, [30, 30, 40]], 'eye.r': [34, 20, 37, 23, [30, 30, 40]], mouth: [30, 28, 34, 29, [180, 60, 60]], 'hair.front': [22, 8, 42, 16, [90, 60, 45]] }
    };
    for (const [id, art] of Object.entries(SHOT_ART)) {
      await editor.run(`$('[data-action=new]').click(); await wait(50); $('[data-new=${id}]').click(); await wait(100); const { w, h } = st().canvas;
        for (const [part, [x0, y0, x1, y1, color]] of Object.entries(${JSON.stringify(art)})) __editorTest.setPart(part, rgbaOn(w, h, x0, y0, x1, y1, color));
        $('[data-zoom-option="${id === 'tall' ? 2 : 4}"]').click(); await wait(100); $('[data-layer="head"] [data-pick]')?.click(); $('[data-layer="body"] [data-pick]')?.click(); await wait(150); return true;`);
      const file = path.join(process.env.EDITOR_CHECK_TEMPLATE_SHOTS, `editor-${id}.png`);
      const { data } = await editor.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(`  screenshot: ${file}`);
    }
    await editor.run(`$('[data-zoom-option="4"]').click(); __editorTest.reset(); await wait(80); return true;`);
  }

  // Opened again: the same window comes forward, the page is not reloaded.
  await check('editor: marked before opening again', editor, `window.__sameEditor = true; return true;`, true);
  await check('settings: 에디터 열기 again', pet, `$('#open-editor').click(); await wait(800); return true;`, true);
  current = 'reuse';
  const editors = (await targets()).filter(isEditor);
  result('editor: opening twice reuses the one window', [editors.length, editors[0]?.id === editorTarget.id], [1, true]);
  await check('editor: same page, not reloaded', editor, `return window.__sameEditor === true;`, true); // focus is not checked: an unfocused desktop (other apps, CI) cannot give it

  if (process.env.EDITOR_CHECK_SHOT) {
    const { data } = await editor.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(process.env.EDITOR_CHECK_SHOT, Buffer.from(data, 'base64'));
    console.log(`  screenshot: ${process.env.EDITOR_CHECK_SHOT}`);
  }

  // zod (bundled in the pet window) probes once whether eval is allowed, in a
  // try/catch, and turns it off when the CSP says no: expected, so not counted.
  const ZOD_EVAL_PROBE = /^script-src eval at /;
  for (const [label, win] of [['pet', pet], ['editor', editor]]) {
    await check(`${label}: no CSP violations`, win, `return window.__csp.filter((v) => !${label === 'pet' ? ZOD_EVAL_PROBE : /$^/}.test(v));`, []);
  }

  await check('editor: editor:close closes it', editor, `setTimeout(() => editorApi.close(), 0); return true;`, true);
  current = 'close';
  await sleep(800);
  result('editor: the window is gone, the pet stays', [(await targets()).filter(isEditor).length, (await targets()).filter(isPet).length], [0, 1]);
} catch (error) {
  failed++;
  console.log(`✗ ${current}: ${error.message}`);
} finally {
  total++;
  if (problems.length) {
    failed++;
    console.log(`✗ console stayed clean in both windows\n    ${problems.join('\n    ')}`);
  } else console.log('✓ console stayed clean in both windows');
  for (const win of windows) win.close();
  cleanup();
}
console.log(failed ? `\n${failed} check(s) failed` : `\nall ${total} checks passed`);
process.exit(failed ? 1 : 0);
