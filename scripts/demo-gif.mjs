// An animated GIF of the built-in characters walking, for the README, from a
// throwaway profile: node scripts/demo-gif.mjs [out.gif]
// Starts the app with PETNUDGE_PROFILE in a temp folder, opens every
// character as a friend, makes them walk right and back over the DevTools
// protocol, records each pet window and lays the frames side by side with
// ffmpeg (needs ffmpeg on PATH).
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? 'docs/images/walk.gif');
const port = 9341;
const fps = 10;
const profile = mkdtempSync(path.join(tmpdir(), 'petnudge-gif-'));
const frames = mkdtempSync(path.join(tmpdir(), 'petnudge-frames-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Captured transparent, then laid on the README's night purple by ffmpeg.
const background = '0x1c1338';
const canvasRect = "(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()";

execFileSync('node', ['build.mjs'], { stdio: 'inherit' });
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, ['.', `--remote-debugging-port=${port}`], { env: { ...process.env, PETNUDGE_PROFILE: profile }, stdio: 'ignore' });
let launchError = null;
app.on('error', (error) => (launchError = error));

const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
const connect = async (url) => {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  let next = 0;
  const pending = new Map();
  ws.addEventListener('message', (message) => {
    const data = JSON.parse(message.data);
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, (data) => (data.error ? reject(new Error(data.error.message)) : resolve(data.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { ws, send, evaluate };
};

try {
  let main;
  for (let i = 0; i < 40 && !main; i++) {
    if (launchError) throw launchError;
    try {
      main = (await pages()).find((t) => t.url.endsWith('index.html'));
    } catch {}
    if (!main) await sleep(250);
  }
  if (!main) throw new Error('the app did not open a debuggable window');
  const lead = await connect(main.webSocketDebuggerUrl);
  const ids = await lead.evaluate('window.petApi.listCharacters().then((list) => list.map((c) => c.id))');
  const mainId = await lead.evaluate('window.petApi.db.getSettings().then((s) => s.characterId)');
  for (const id of ids.filter((id) => id !== mainId)) await lead.evaluate(`window.petApi.openFriend('${id}')`);
  await sleep(3000);

  // Every pet window, in a fixed order: lila, maru, moa, then any others.
  const order = ['lila', 'maru', 'moa'];
  const nameOf = (t) => new URL(t.url).searchParams.get('friend') ?? mainId;
  const targets = (await pages()).sort((a, b) => ((order.indexOf(nameOf(a)) + 1) || 99) - ((order.indexOf(nameOf(b)) + 1) || 99));
  const pets = [];
  for (const target of targets) {
    const pet = target === main ? lead : await connect(target.webSocketDebuggerUrl);
    await pet.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await pet.evaluate("document.getElementById('bubble').style.visibility = 'hidden'; true");
    pets.push({ name: nameOf(target), pet });
  }
  console.log(`recording ${pets.map((p) => p.name).join(', ')}`);

  // Right, a breath, back left, a breath: about seven seconds.
  const script = [[0, 'petWalk(140)'], [32, ''], [44, 'petWalk(-140)'], [76, '']];
  const total = 88;
  pets.forEach((_, i) => mkdirSync(path.join(frames, String(i)), { recursive: true }));
  for (let n = 0; n < total; n++) {
    const step = script.find(([at]) => at === n);
    if (step?.[1]) await Promise.all(pets.map(({ pet }) => pet.evaluate(`window.${step[1]}; true`)));
    const started = Date.now();
    // At the edge of the screen the window stops and the pet moves inside it,
    // so the clip follows the canvas every frame.
    const shots = await Promise.all(pets.map(async ({ pet }) => {
      const rect = await pet.evaluate(canvasRect);
      return pet.send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 } });
    }));
    shots.forEach((shot, i) => writeFileSync(path.join(frames, String(i), `${String(n).padStart(3, '0')}.png`), Buffer.from(shot.data, 'base64')));
    await sleep(Math.max(0, 1000 / fps - (Date.now() - started)));
  }
  for (const { pet } of pets) pet.ws.close();

  const inputs = pets.flatMap((_, i) => ['-framerate', String(fps), '-i', path.join(frames, String(i), '%03d.png')]);
  const flat = pets.map((_, i) => `[${i}]format=rgba,split[f${i}][g${i}];[f${i}]drawbox=c=${background}:t=fill[b${i}];[b${i}][g${i}]overlay[p${i}]`).join(';');
  const stack = pets.length > 1 ? pets.map((_, i) => `[p${i}]`).join('') + `hstack=${pets.length}` : '[p0]null';
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex',
    `${flat};${stack},split[a][b];[a]palettegen=reserve_transparent=0[pal];[b][pal]paletteuse=dither=none`, out], { stdio: 'inherit' });
  console.log(`saved ${path.relative(process.cwd(), out)}`);
} finally {
  app.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
  rmSync(frames, { recursive: true, force: true });
}
