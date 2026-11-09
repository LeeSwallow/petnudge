# 에디터 시트 불러오기와 프레임 애니메이션 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 캐릭터 에디터에서 PNG 시트를 잘라 동작마다 프레임을 배정하고, 재생·어니언 스킨으로 확인하고, 프레임별 터치 상자를 정하고, 연필로 손볼 수 있게 한다.

**Architecture:** 초안(`CharacterDraft`)에 동작별 클립(`clips`)을 더하고, `buildPack`이 클립을 통그림 포즈(`whole`) + 포즈별 터치 상자(`PoseDef.hit`)로 바꾼다. 렌더러는 지금 그린 포즈의 `hit`으로 클릭을 판정한다. 화면은 에디터에 "동작" 탭을 더하고, 미리보기는 앱 렌더러(`src/renderer/character.ts`)에 `buildPack` 결과를 넣어 그린다.

**Tech Stack:** TypeScript, Svelte 5 (runes), Electron, vitest, CDP 검사(`scripts/editor-check.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-09-editor-frame-animation-design.md` (상위 설계: `docs/superpowers/specs/2026-11-04-character-editor-design.md`)

## Global Constraints

- 레이어 규칙: 순수 규칙은 `src/domain/character/`(패키지 없음), 화면은 `src/ui/editor/`, 파일·IPC는 `src/main`·`src/preload`. `src/architecture.test.ts`가 지켜야 한다.
- 모든 좌표와 크기는 정수다. 상자는 `Box = [x0, y0, x1, y1]`, x1·y1은 끝을 포함하지 않는다(`actions.ts`의 `inside`와 같다).
- 캔버스 한계: 너비 48~160, 높이 48~192, 8의 배수(`CANVAS_LIMITS`).
- 클립 이름은 템플릿 상태로 고정: `idle`, `walk`, `patted`, `pouty`, `poked`, `dragged`, `sleep`, `celebrate`. `walk`는 `walkL`·`walkR` 두 상태가 된다.
- 프레임 기본 시간 120ms, 허용 20~5000ms 정수.
- 자동 터치 상자: 프레임 불투명 외곽을 위에서 `head` 40%, `chest` 30%, `belly` 나머지로 나눈다(`Math.floor`).
- 어니언 스킨: 이전 프레임 붉은 기, 다음 프레임 푸른 기, 기본 투명도 30%, 앞뒤 1~3장, 재생 중 끔.
- 프레임 방식 동작에는 `blink`, `look`, `face`가 없다.
- 프레임이 없는 기존 팩·부위 방식 초안의 `buildPack` 결과는 바뀌지 않는다(지금 `buildPack.test.ts`가 그대로 통과).
- 에디터 화면 문구는 지금 에디터처럼 한국어 문자열이다. main에서 던지는 오류만 `t('error.editor.*')` 키로 ko·en·ja 세 곳에 넣는다.
- 원본 시트 PNG는 저장하지 않는다. `sheet.png`·`character.json`을 손으로 쓰지 않는다.
- 커밋은 Conventional Commits, 한 변경씩. AI 도구 이름 줄을 넣지 않는다.
- 끝내기 전: `npm run typecheck && npm test`, UI 변경은 `npm run check:editor`.

## Review Focus

1. **반전된 걷기 프레임 클릭**: `walkR`가 `flip`으로 그려질 때 상자도 거울처럼 판정돼야 한다. (Task 2 테스트 `hitInPose flips`)
2. **시트가 칸 크기로 나누어떨어지지 않음**: 남는 오른쪽·아래 조각은 칸으로 만들지 않는다. (Task 5 테스트 `drops partial cells`)
3. **완전히 투명한 프레임**: 자동 상자가 비어도 터지지 않고, 불러오기에서 건너뛴다. (Task 3 `autoHit of empty`, Task 5 `marks empty cells`)
4. **칸이 캔버스보다 큰 시트**: 캔버스 키우기 제안, 한계를 넘으면 이유와 함께 거절. (Task 5 `suggestCanvas`)
5. **부위 없는 캐릭터의 템플릿 동작**(끌림, 잠 등): 대기 첫 프레임 + `dx`/`dy`만으로 그려지고 검증을 통과한다. (Task 3 `sheet-only character`)

---

## 파일 구조

| 파일 | 할 일 |
| --- | --- |
| `src/domain/character/pack.ts` | `PoseDef.hit`, `EditorMeta.clips` 타입 |
| `src/shared/characterPack.ts` | `hit` 검증 |
| `src/renderer/character/actions.ts` | `hitInPose` (순수 판정) |
| `src/renderer/character.ts` | `shown`에 포즈 이름, `poseHitAt` |
| `src/renderer/pet/input.ts` | 포즈 판정 먼저 |
| `src/domain/character/clips.ts` (새) | 클립 타입, 자동 상자, 클립 편집, 시간 → 프레임 |
| `src/domain/character/parts.ts` | 초안에 `clips`·`palette`, 문제 검사 |
| `src/domain/character/buildPack.ts` | 클립 → 포즈·칸·상태 |
| `src/domain/character/reopen.ts` | 포즈 레이어 → 클립 |
| `src/domain/character/sheet.ts` (새) | 격자 자르기, 빈 칸, 캔버스에 놓기, 캔버스 제안 |
| `src/domain/character/onion.ts` (새) | 어니언 스킨 겹침 목록 |
| `src/domain/character/palette.ts` (새) | 색 모으기·편집, .hex/.gpl/PNG 읽기·쓰기 |
| `src/domain/character/paint.ts` (새) | 선, 픽셀 퍼펙트, 대칭, 채우기, 사각형, 스포이트 |
| `src/main/editorImport.ts`, `editorIpc.ts`, `src/preload/editor.ts`, `src/domain/character-editor/ipc.ts` | `editor:import-sheet` |
| `src/ui/editor/draft.svelte.ts` | 클립·팔레트 변경 함수 |
| `src/ui/editor/SheetDialog.svelte` (새) | 시트 자르기와 줄 배정 |
| `src/ui/editor/MotionTab.svelte`, `Timeline.svelte`, `FrameCanvas.svelte`, `Preview.svelte`, `preview.ts` (새) | 동작 탭 |
| `src/ui/editor/testHooks.ts`, `scripts/editor-check.mjs` | 검사 |

---

## K. 팩 형식과 렌더러

### Task 1: 포즈별 `hit` 형식과 검증

**Files:**
- Modify: `src/domain/character/pack.ts` (`PoseDef`, `EditorMeta`)
- Modify: `src/shared/characterPack.ts` (`validatePack`)
- Test: 기존 `characterPack` 검증 테스트 파일(`src/shared/characterPack.test.ts`)

**Interfaces:**
- Produces: `PoseDef` 객체형에 `hit?: Record<string, Box[]>`. `EditorMeta`에 `clips?: Record<string, { kind: 'frames'; facing?: 'left' | 'right' }>`.

- [ ] **Step 1: 실패하는 테스트**
  - `accepts pose hit boxes`: `poses: { 'idle-0': { cell: 'pose.idle.0', whole: true, hit: { head: [[2, 0, 10, 4]] } } }`인 팩이 통과.
  - `rejects a hit box outside the frame`: `[[0, 0, W + 1, 4]]` → 오류 문구에 `pose "idle-0" hit "head"` 포함.
  - `rejects a non-integer or empty hit box`: `[[0.5, 0, 4, 4]]`, `[[4, 4, 4, 8]]` 둘 다 실패.
- [ ] **Step 2:** `npx vitest run src/shared/characterPack.test.ts` → 새 테스트 FAIL.
- [ ] **Step 3:** 타입을 더하고, `validatePack`에서 포즈마다 `hit`의 상자가 정수이고 `0 ≤ x0 < x1 ≤ frame.w`, `0 ≤ y0 < y1 ≤ frame.h`인지 본다. 이름 규칙은 `hitAreas`와 같다.
- [ ] **Step 4:** 같은 명령 → PASS. `npm run typecheck` 통과.
- [ ] **Step 5:** `git commit -m "feat(character): hit boxes per pose in a standard pack"`

### Task 2: 렌더러가 지금 그린 포즈의 상자로 판정

**Files:**
- Modify: `src/renderer/character/actions.ts`, `src/renderer/character.ts:205-243`, `src/renderer/pet/input.ts:17`
- Test: `src/renderer/character/character.test.ts` (또는 `actions` 테스트가 있는 곳)

**Interfaces:**
- Produces:
  - `hitInPose(hit: Record<string, Box[]>, x: number, y: number, view: { dx: number; dy: number; flip: boolean; w: number }): string | undefined` — `x, y`는 `layerAt`과 같은 좌표(스프라이트 원점 기준). 프레임 좌표로 바꾸는 식은 `layerAt`과 같다(`fx = flip ? w - 1 - floor(x - dx) : floor(x - dx)`, `fy = floor(y - dy)`). 첫 번째로 맞는 이름(객체 순서).
  - `character.ts`: `shown`에 `pose?: string`을 더하고 `export const poseHitAt = (x: number, y: number): string | null | undefined` — 지금 포즈에 `hit`이 없으면 `undefined`, 있는데 안 맞으면 `null`.
  - `input.ts`: `const p = poseHitAt(x, y); return p !== undefined ? p ?? undefined : areaAt(...)`.

- [ ] **Step 1: 실패하는 테스트**
  - `hitInPose matches a box`: `hit = { head: [[2, 0, 6, 3]], belly: [[2, 3, 6, 8]] }`, view `{ dx: 0, dy: 0, flip: false, w: 8 }` → `(3, 1)`은 `'head'`, `(3, 5)`는 `'belly'`, `(7, 1)`은 `undefined`.
  - `hitInPose flips`: `hit = { head: [[0, 0, 2, 2]] }`, `flip: true, w: 8` → `(7, 0)`은 `'head'`, `(0, 0)`은 `undefined`.
  - `hitInPose follows dx/dy`: `dx: 2, dy: -1` → `(2, -1)`이 `[0,0,1,1]` 상자에 맞는다.
- [ ] **Step 2:** `npx vitest run src/renderer/character` → FAIL.
- [ ] **Step 3:** 위 시그니처대로 구현하고 `drawCharacter`에서 `shown`에 `pose: pose.pose`를 넣는다.
- [ ] **Step 4:** 같은 명령 PASS, `npm run typecheck`.
- [ ] **Step 5:** `git commit -m "feat(pet): touch a frame by the hit boxes of the pose it shows"`

### Task 3: 클립 도메인과 `buildPack`

**Files:**
- Create: `src/domain/character/clips.ts`, `src/domain/character/clips.test.ts`
- Modify: `src/domain/character/parts.ts` (`CharacterDraft`, `draftProblems`, `Problem.code`)
- Modify: `src/domain/character/buildPack.ts`
- Test: `src/domain/character/buildPack.test.ts`

**Interfaces:**
- Produces (`clips.ts`):
  ```ts
  export const CLIP_NAMES = ['idle', 'walk', 'patted', 'pouty', 'poked', 'dragged', 'sleep', 'celebrate'] as const;
  export type ClipName = (typeof CLIP_NAMES)[number];
  export type ClipFrame = { pixels: Pixels; ms: number; hit: Record<string, Box[]> };
  // frames[0..loopFrom) play once (start), frames[loopFrom..] loop.
  export type Clip = { frames: ClipFrame[]; loopFrom: number; facing?: 'left' | 'right' };
  export const DEFAULT_MS = 120; export const MS_LIMITS = [20, 5000] as const;
  export const autoHit = (px: Pixels): Record<string, Box[]>;
  export const clipProblems = (name: string, clip: Clip, canvas: { w: number; h: number }): Problem[];
  ```
- Produces (`parts.ts`): `CharacterDraft.clips?: Partial<Record<ClipName, Clip>>`, `CharacterDraft.palette?: string[]`(Task 11). `Problem.code`에 `'clip'`.
- `buildPack` 규칙:
  - 클립 `c`의 n번째 프레임: 칸·레이어 `pose.<c>.<n>`, 포즈 `<c>-<n>` = `{ cell, whole: true, hit }`. `walk`의 레이어 이름은 `pose.walk.<n>`, 상태는 `walkL`·`walkR` 둘 다 같은 포즈를 쓰고 `facing`의 반대쪽 상태 프레임에 `flip: true`(`facing` 기본 `'left'`).
  - 상태: `{ ...(start 있으면 { start }), loop }`, 프레임 `{ ms, pose }`. `blink`/`look`/`face` 없음.
  - 클립이 하나라도 있으면 맨 뒤 레이어에 `group: 'body'`를 단다(통그림 포즈는 몸 레이어 자리에 그려진다, `layerCells`).
  - **부위가 없는 초안**(그린 부위 0개, `idle` 클립 있음): 레이어 `[{ id: 'still', group: 'body' }]`, 칸 `still` = `idle` 첫 프레임 그림. `regions = {}`, 템플릿 상태는 `move` 없이 `dx`/`dy`·`ms`만, `hitAreas` = `autoHit(still)`, `feetY` = still 외곽 아래끝.
  - `editor.clips[c] = { kind: 'frames', ...(c === 'walk' ? { facing } : {}) }`.
- `draftProblems`: 몸 규칙을 "몸 부위를 그렸거나 `idle` 클립에 프레임이 있다"로 바꾼다. 머리 규칙은 그린 부위가 있을 때만. 각 클립에 `clipProblems`.

- [ ] **Step 1: 실패하는 테스트 (`clips.test.ts`)**
  - `autoHit splits 40/30/30`: 8×10 캔버스, (1,0)~(6,9) 불투명 → `{ head: [[1,0,7,4]], chest: [[1,4,7,7]], belly: [[1,7,7,10]] }`.
  - `autoHit of empty`: 투명 그림 → `{}`.
  - `clipProblems`: 프레임 0개, 크기 다른 프레임, `ms` 10, `loopFrom`이 `frames.length`, 프레임 밖 상자 → 각각 `code: 'clip'` 하나씩.
- [ ] **Step 2: 실패하는 테스트 (`buildPack.test.ts`)**
  - `frame clip becomes whole poses`: 부위 초안 + `patted` 클립 2프레임(ms 100, 200, loopFrom 0) → `pack.poses['patted-0']`가 `{ cell: 'pose.patted.0', whole: true, hit: … }`, `states.patted`가 `{ loop: [{ ms: 100, pose: 'patted-0' }, { ms: 200, pose: 'patted-1' }] }`, 레이어 목록에 `pose.patted.0`·`pose.patted.1`, 첫 레이어 `group === 'body'`, `validatePack` 통과.
  - `walk clip faces left by default`: `walkL` 프레임에 `flip` 없음, `walkR` 프레임 모두 `flip: true`. `facing: 'right'`면 반대.
  - `start and loop`: loopFrom 1 → `start` 1프레임, `loop` 나머지.
  - `sheet-only character`: 부위 없이 `idle` 2프레임 → 레이어 `still`, `states.dragged.loop[0]`에 `move` 없음·`dx: -1`, `hitAreas`가 `autoHit(still)`, `actions.pat` 있음, `validatePack` 통과.
  - `no clips, same pack`: 기존 테스트가 그대로 통과(바꾸지 않는다).
- [ ] **Step 3:** `npx vitest run src/domain/character` → 새 테스트 FAIL.
- [ ] **Step 4:** `clips.ts`, `parts.ts`, `buildPack.ts`를 위 규칙대로 구현. 부위 없는 초안은 `unionBox(bodies)!`에 닿기 전에 갈라야 한다.
- [ ] **Step 5:** 같은 명령 PASS, `npm run typecheck`.
- [ ] **Step 6:** `git commit -m "feat(character): frame clips in the editor draft, built into whole poses"`

### Task 4: 다시 열기에서 클립 되살리기

**Files:**
- Modify: `src/domain/character/reopen.ts`
- Test: `src/domain/character/reopen.test.ts`

**Interfaces:**
- Consumes: Task 3의 레이어·포즈 이름 규칙, `editor.clips`.
- Produces: `draftFromPack`가 `editor.clips`에 있는 클립을 `states`(`walk`는 `walkL`과 `facing`으로)·`poses`·`pose.*` 레이어에서 되살린다. `still`과 `pose.*` 레이어는 `dropped`에 넣지 않는다. 부위 메타가 없어도 클립이 있으면 자유 부위 경로를 탄다.

- [ ] **Step 1: 실패하는 테스트**
  - `round trip keeps clips`: Task 3의 부위 초안 + `patted`·`walk(facing right)` 클립을 `buildPack` → `draftFromPack(pack, layers)` → `draft.clips`가 원래와 같다(그림, ms, loopFrom, hit, facing). `dropped`는 빈 배열.
  - `round trip sheet-only`: 부위 없는 초안도 같다. `parts`는 빈 배열.
- [ ] **Step 2:** `npx vitest run src/domain/character/reopen.test.ts` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** PASS, `npm run typecheck && npm test`.
- [ ] **Step 5:** `git commit -m "feat(editor): open frame clips again from a saved pack"`

## L. 시트 불러오기

### Task 5: 시트 자르기 도메인

**Files:**
- Create: `src/domain/character/sheet.ts`, `src/domain/character/sheet.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SheetGrid = { cellW: number; cellH: number; x0: number; y0: number; gapX: number; gapY: number };
  export type SheetCell = { col: number; row: number; pixels: Pixels; empty: boolean };
  export const gridFromCounts = (sheet: { w: number; h: number }, cols: number, rows: number, margin?: { x0?: number; y0?: number; gapX?: number; gapY?: number }) => SheetGrid;
  export const sliceSheet = (sheet: Pixels, grid: SheetGrid) => SheetCell[];   // row by row, col by col
  export const groundOf = (draft: CharacterDraft) => number;                  // lowest drawn foot row (else any drawn part, else idle frame 0, else canvas.h)
  export const placeOnCanvas = (cell: Pixels, canvas: { w: number; h: number }, ground: number) => Pixels;
  export const suggestCanvas = (cellW: number, cellH: number, canvas: { w: number; h: number }) => { w: number; h: number } | null; // null = over the limits
  ```
- `placeOnCanvas`: 칸을 가로 가운데(`Math.floor((W - cellW) / 2)`)에 두고, 칸 안 그림의 맨 아래 불투명 행이 `ground - 1`에 오게 세로를 맞춘다. 캔버스 밖은 잘린다(크기 검사는 `suggestCanvas`가 먼저 한다).
- `suggestCanvas`: 칸이 들어가면 지금 캔버스, 아니면 8의 배수로 올린 크기, 한계를 넘으면 `null`.

- [ ] **Step 1: 실패하는 테스트**
  - `slices a grid`: 12×8 시트, `gridFromCounts(…, 3, 2)` → 칸 6개, 4×4, `(col 2,row 1)`의 픽셀이 원본 `(8..11, 4..7)`과 같다.
  - `stitches back to the source`: 여백 1, 간격 1인 시트를 잘라 같은 자리에 다시 그리면 칸 영역이 원본과 같다.
  - `drops partial cells`: 10×8 시트에 4×4 칸 → 칸 4개(남는 2px 열 없음).
  - `marks empty cells`: 투명 칸은 `empty: true`.
  - `placeOnCanvas stands on the ground`: 4×4 칸, 맨 아래 불투명 행 2, 캔버스 48×48, ground 40 → 그림 행 2가 캔버스 행 39, x 시작 22.
  - `suggestCanvas`: 칸 100×60, 캔버스 96×112 → `{ w: 104, h: 112 }`; 칸 170×60 → `null`; 칸 40×40 → 지금 캔버스.
- [ ] **Step 2:** `npx vitest run src/domain/character/sheet.test.ts` → FAIL.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** `git commit -m "feat(editor): cut a sprite sheet into frames on a grid"`

### Task 6: 시트 파일 불러오기 IPC

**Files:**
- Modify: `src/domain/character-editor/ipc.ts` (`EDITOR_CHANNEL.importSheet = 'editor:import-sheet'`, `TestImportKind`에 `'sheet'`)
- Modify: `src/main/editorImport.ts` (`sheetFromPng`), `src/main/editorIpc.ts`, `src/preload/editor.ts` (`importSheet`)
- Modify: `src/i18n/ko.ts`, `en.ts`, `ja.ts` (`error.editor.sheetTooBig`)
- Test: `src/main/editorImport.test.ts`, `src/main/editorIpc.test.ts`

**Interfaces:**
- Produces: `sheetFromPng(name: string, bytes: Uint8Array): ImportedImage` — 8MB, 각 변 4096px까지(`MAX_SHEET = 4096`). 넘으면 `t('error.editor.sheetTooBig', { w, h, max: 4096 })`. `editorApi.importSheet(): Promise<ImportedImage | null>`(파일 대화상자, PNG만). 테스트 문 `testImport('sheet', name, bytes)`.
- 문구: ko `'시트가 {w}×{h}예요. 한 변 {max}px 이하로 줄여 주세요'`, en `'The sheet is {w}×{h}. Keep each side at {max}px or less'`, ja `'シートが{w}×{h}です。一辺{max}px以下にしてください'`.

- [ ] **Step 1: 실패하는 테스트**: `sheetFromPng`가 400×200 PNG를 받고(기존 `imageFromPng`는 거절), 5000×10 PNG는 `sheetTooBig`로 거절. IPC 테스트에 `editor:import-sheet`이 에디터 창에서만 답하는지(기존 채널 테스트와 같은 방식).
- [ ] **Step 2:** `npx vitest run src/main/editorImport.test.ts src/main/editorIpc.test.ts` → FAIL.
- [ ] **Step 3:** 구현. `i18n.test.ts`가 세 언어 키를 맞춰 보므로 세 곳에 다 넣는다.
- [ ] **Step 4:** PASS, `npm run typecheck`.
- [ ] **Step 5:** `git commit -m "feat(editor): open a sprite sheet larger than the canvas"`

### Task 7: 클립 편집 함수와 시트 대화 상자

**Files:**
- Modify: `src/domain/character/clips.ts` (+ 테스트)
- Modify: `src/ui/editor/draft.svelte.ts`, `src/ui/editor/testHooks.ts`
- Create: `src/ui/editor/SheetDialog.svelte`
- Modify: `scripts/editor-check.mjs`

**Interfaces:**
- Produces (`clips.ts`, 모두 새 `Clip`을 돌려주는 순수 함수):
  ```ts
  export const clipFromCells = (cells: Pixels[], canvas, ground: number, ms = DEFAULT_MS) => Clip; // placeOnCanvas + autoHit per frame, loopFrom 0
  export const moveFrame = (clip: Clip, from: number, to: number) => Clip;
  export const duplicateFrame = (clip: Clip, i: number) => Clip;   // copy right after i
  export const removeFrame = (clip: Clip, i: number) => Clip;      // loopFrom kept within range
  export const setFrameMs = (clip: Clip, i: number | 'all', ms: number) => Clip; // clamped to MS_LIMITS
  export const setLoopFrom = (clip: Clip, i: number) => Clip;
  ```
- Produces (`draft.svelte.ts`): `setClip(name: ClipName, clip: Clip | undefined)`(한 단계), `editClip(name, (c: Clip) => Clip, how?: RecordOptions)`, `importSheetRows(rows: { name: ClipName; cells: Pixels[] }[], canvas?: { w; h })` — 필요하면 캔버스를 키우고 줄마다 `clipFromCells`, 전체가 한 단계. `editor.clip(name)` 읽기.
- testHooks: `importSheet(bytes, grid: SheetGrid, rows: Record<number, ClipName>, facing?)`, `state().clips: Record<string, { frames: number; ms: number[]; loopFrom: number; hit: Record<string, number[][]>[] }>`.
- 대화 상자: 시트 보기(정수배 확대) 위에 격자, 칸 크기 또는 칸 수 입력, 여백·간격, 빈 칸 흐리게, 줄마다 동작 고르기(없음 포함), 걷기 줄이면 "왼쪽을 봄/오른쪽을 봄", 칸이 크면 "캔버스를 W×H로 키울게요" 안내, `null`이면 불러오기 버튼을 막고 이유를 보인다. 이미 클립이 있는 동작을 고르면 "바꿔요" 표시. 칸 하나씩 빼기는 칸을 눌러 토글.
- 부위 탭의 불러오기 메뉴에 "시트 불러오기"를 더한다.

- [ ] **Step 1: 실패하는 테스트 (`clips.test.ts`)**: `removeFrame`이 `loopFrom`을 범위 안으로, `setFrameMs(…, 'all', 10)`이 20으로, `moveFrame(c, 0, 2)` 순서, `duplicateFrame`이 상자도 복사.
- [ ] **Step 2:** FAIL 확인 → 구현 → `npx vitest run src/domain/character` PASS.
- [ ] **Step 3: 에디터 검사**: `editor-check.mjs`에 "시트" 구간 — 오리지널 합성 시트(72×72 칸, 4줄: idle 2칸, walk 4칸, patted 2칸, sleep 2칸 + 빈 칸 1)를 스크립트 안에서 만들어 `importSheet`로 넣고, `state().clips`의 프레임 수·`ms`·자동 상자를 확인. 실행 취소 한 번에 네 클립이 모두 사라지는지.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run check:editor` 통과.
- [ ] **Step 5:** `git commit -m "feat(editor): bring in a sprite sheet, one row per action"`

## M. 동작 탭

### Task 8: 미리보기 (F의 미리보기 부분)

**Files:**
- Create: `src/ui/editor/preview.ts`, `src/ui/editor/Preview.svelte`
- Test: `src/ui/editor/preview.test.ts`

**Interfaces:**
- Produces: `previewAsset(built: BuiltPack): CharacterAsset` — 레이어를 `pack.cells` 자리에 한 장으로 그려 `data:` URL로(`img-src 'self' data:`가 허용). `Preview.svelte` props: `{ draft: CharacterDraft; state: string; onarea?: (area: string) => void }` — 초안이 바뀌면(150ms 묶어서) `buildPack` → `setCharacter(previewAsset(...))`, `requestAnimationFrame`으로 `drawCharacter`. 누르면 `poseHitAt ?? areaAt`으로 영역을 얻어 그 액션 상태를 `ms`만큼 재생. `buildPack`이 던지면 마지막 그림을 두고 문제 문구를 보인다.
- 미리보기는 펫 렌더러 모듈(`src/renderer/character.ts`)을 그대로 쓴다. 에디터 창 하나에 미리보기 하나만 둔다(모듈 전역 상태).

- [ ] **Step 1: 실패하는 테스트**: `previewAsset`이 만든 시트에서 `pack.cells['pose.patted.0']` 자리의 픽셀이 원래 프레임과 같다(데이터 URL을 다시 읽는 대신, 같은 파일의 `composeSheet(built): Pixels`를 테스트하고 `previewAsset`은 그걸 인코딩만 한다).
- [ ] **Step 2:** FAIL → 구현 → PASS.
- [ ] **Step 3:** `git commit -m "feat(editor): preview the character with the pet's renderer"`

### Task 9: 동작 탭, 타임라인, 재생, 어니언 스킨

**Files:**
- Create: `src/domain/character/onion.ts` (+ 테스트), `src/ui/editor/MotionTab.svelte`, `Timeline.svelte`, `FrameCanvas.svelte`
- Modify: `src/domain/character/clips.ts` (`frameAt`), `src/ui/editor/App.svelte` (`TABS`에 `{ id: 'motion', label: '동작' }`, 부위와 캐릭터 사이), `testHooks.ts`, `scripts/editor-check.mjs`

**Interfaces:**
- Produces:
  - `frameAt(clip: Clip, elapsedMs: number): number` — start는 한 번, 그 뒤 loop 반복(렌더러 타임라인과 같은 규칙).
  - `onionFrames(clip: Clip, i: number, opts: { before: 1 | 2 | 3; after: 0 | 1 | 2 | 3; alpha?: number }): { index: number; tint: 'prev' | 'next'; alpha: number }[]` — 멀수록 옅게(`alpha / distance`), 범위 밖·자기 자신 제외, 반복 구간에서 감싸지 않는다.
- 화면: 왼쪽 동작 목록(이름, "프레임 N장"/"템플릿"/"프레임 없음"(부위 없는 캐릭터의 템플릿 동작)), 가운데 `FrameCanvas`(정수배 확대, 어니언 겹침, 1px 격자), 오른쪽 `Preview`, 아래 `Timeline`(썸네일, ms 입력, 끌어 순서 바꾸기, 복제·지우기, 반복 시작 표시 끌기, "전체 시간"). 재생/멈춤(Space), 한 프레임 앞뒤(`,` `.`), 속도 0.5×/1×/2×. 템플릿으로 되돌리기(`setClip(name, undefined)`).
- testHooks: `motion(): { clip: string; frame: number; playing: boolean; onion: number[] }`, `selectClip(name)`, `selectFrame(i)`.

- [ ] **Step 1: 실패하는 테스트**
  - `frameAt`: ms [100,100,100], loopFrom 1 → 0ms→0, 150→1, 250→2, 350→1.
  - `onionFrames`: 5프레임, i=0, before 2 → 빈 목록; i=3, before 2, after 1, alpha 0.3 → `[{2,'prev',0.3},{1,'prev',0.15},{4,'next',0.3}]`.
- [ ] **Step 2:** FAIL → 구현 → `npx vitest run src/domain/character` PASS.
- [ ] **Step 3: 에디터 검사**: 시트 구간 뒤에 동작 탭을 열고, `patted`를 골라 Space로 재생 → `playing: true`, 프레임이 바뀜; 멈추고 `.` → 프레임 +1, `onion`에 이전 프레임. 타임라인에서 프레임 하나 지우고 실행 취소.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run check:editor`. `npm start`(임시 `PETNUDGE_PROFILE`)로 눈으로 본다.
- [ ] **Step 5:** `git commit -m "feat(editor): an action tab to play frames with onion skin"`

## N. 프레임별 터치 영역

### Task 10: 터치 상자 그리기

**Files:**
- Modify: `src/domain/character/clips.ts` (+ 테스트), `src/ui/editor/FrameCanvas.svelte`, `MotionTab.svelte`, `testHooks.ts`, `scripts/editor-check.mjs`

**Interfaces:**
- Produces:
  ```ts
  export type BoxHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
  export const dragBox = (box: Box, handle: BoxHandle, dx: number, dy: number, canvas: { w; h }) => Box; // stays inside, at least 1×1
  export const setHit = (clip: Clip, i: number, area: string, boxes: Box[]) => Clip; // [] removes the area
  export const hitToAll = (clip: Clip, i: number) => Clip;                           // frame i's boxes onto every frame
  export const HIT_COLORS: Record<'head' | 'chest' | 'belly', string>;
  ```
  새로 더한 프레임(복제)은 앞 프레임 상자를 이어받는다(Task 7 `duplicateFrame`이 이미 함). 이름은 `head`·`chest`·`belly` + 사용자가 더한 이름(`/^[a-z][a-zA-Z0-9]{0,15}$/`).
- 화면: 캔버스 도구 "터치 영역"을 고르면 상자가 영역 색의 **반투명 채움(25%) + 1px 실선 테두리**로 보여 그림이 비쳐 보인다. 고른 상자는 채움 40%와 모서리 손잡이, 다른 영역 상자는 그대로, 터치 영역 도구가 아닐 때는 테두리만 옅게(또는 끔). 상자 그리기는 캔버스 확대 배율에 맞춰 화면 픽셀로 그리고 그림 픽셀은 바꾸지 않는다. 빈 곳을 끌면 고른 영역의 상자를 새로 그리고, 모서리·가운데를 끌면 `dragBox`. 끌기 한 번 = 실행 취소 한 단계. Delete로 상자 지우기. "모든 프레임에 적용" 버튼. 미리보기에서 그 상자를 누르면 반응한다(Task 8).
- testHooks: `drawHit(area, box)`, `state().clips[...].hit`.

- [ ] **Step 1: 실패하는 테스트**: `dragBox`가 캔버스 밖으로 안 나감, `se`로 줄여도 1×1 유지; `hitToAll`; `setHit(…, [])`가 영역을 지움.
- [ ] **Step 2:** FAIL → 구현 → PASS.
- [ ] **Step 3: 에디터 검사**: `patted` 1프레임의 `head` 상자를 옮기고, 미리보기 캔버스에서 옮긴 상자 자리를 CDP로 누르면 미리보기 상태가 `patted`가 된다. 옛 자리는 반응하지 않는다. 걷기 `walkR`(반전)에서도 같은 확인.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run check:editor`.
- [ ] **Step 5:** `git commit -m "feat(editor): draw touch boxes per frame"`

## O. 팔레트와 손보기 도구

도구와 팔레트는 Pixelorama(MIT)·Piskel(Apache-2.0)의 기본 구성에서 골랐다(spec 5·6번). 코드는 가져오지 않는다.

### Task 11: 캐릭터 팔레트

**Files:**
- Create: `src/domain/character/palette.ts` (+ 테스트), `src/ui/editor/PalettePanel.svelte`
- Modify: `src/domain/character/parts.ts` (`palette?: string[]`), `pack.ts` (`EditorMeta.palette?: string[]`), `buildPack.ts`·`reopen.ts`(보관과 복원), `src/ui/editor/draft.svelte.ts`, `imports.svelte.ts`, `src/main/editorIpc.ts`·`src/preload/editor.ts`(`importPalette`, `exportPalette` 파일 대화상자), `testHooks.ts`

**Interfaces:**
- Produces (`palette.ts`, 색은 `'#rrggbb'`, 알파가 255보다 작으면 `'#rrggbbaa'`):
  ```ts
  export const MAX_COLORS = 64;
  export const colorsOf = (pictures: Pixels[], max = MAX_COLORS) => string[];   // most used first, transparent left out (layer.mjs paletteOf와 같은 순서)
  export const paletteOf = (draft: CharacterDraft) => string[];                 // draft.palette ?? colorsOf(every part picture + every clip frame)
  export const addColor = (palette: string[], hex: string, at?: number) => string[]; // no duplicates, MAX_COLORS
  export const removeColor = (palette: string[], i: number) => string[];
  export const moveColor = (palette: string[], from: number, to: number) => string[];
  export const parsePalette = (name: string, text: string) => string[];          // .hex (one rrggbb per line, '#' optional) or .gpl ('R G B name' lines after the header); throws on neither
  export const paletteFromImage = (px: Pixels) => string[];                       // each pixel one colour, left to right, top to bottom, unique
  export const formatPalette = (palette: string[], kind: 'hex' | 'gpl', title: string) => string;
  ```
- `draft.svelte.ts`: `setPalette(colors)`(한 단계), `editor.palette`(= `paletteOf(draft)`), `editor.colors: { primary: number; secondary: number }`(화면 상태, 실행 취소 없음, 보조 기본 0 = 투명), `swapColors()`.
- 화면: 칸 왼쪽 클릭 = 주 색, 오른쪽 클릭 = 보조 색, 두 번 클릭 = 색 고르기(hex 입력), +/−, 끌어 순서 바꾸기, "그림에서 다시 모으기", 불러오기(.hex, .gpl, .png), 내보내기(.hex, .gpl). "팔레트 밖 색 막기"(기본 켬).
- 팔레트 PNG는 시트 통로(`sheetFromPng`)로 읽는다.

- [ ] **Step 1: 실패하는 테스트**
  - `colorsOf`: 빨강 3, 파랑 1, 투명 → `['#ff0000', '#0000ff']`; 알파 128 빨강은 `'#ff000080'`.
  - `addColor`: 같은 색은 안 늘어남, 65번째는 안 들어감.
  - `parsePalette`: `.hex` `"ff0000\n#00ff00\n"` → `['#ff0000', '#00ff00']`; `.gpl` 헤더 + `"255   0   0\tRed"` → `['#ff0000']`; 아무 형식도 아니면 던짐.
  - `formatPalette` → `parsePalette` 왕복이 같다(두 형식).
  - `reopen` 왕복이 `palette`를 지킨다.
- [ ] **Step 2:** FAIL → 구현 → `npx vitest run src/domain/character` PASS.
- [ ] **Step 3:** `npm run typecheck && npm test`.
- [ ] **Step 4:** `git commit -m "feat(editor): a character palette, from its pictures or a .hex/.gpl file"`

### Task 12: 손보기 도구

**Files:**
- Create: `src/domain/character/paint.ts` (+ 테스트), `src/ui/editor/ToolBar.svelte`
- Modify: `src/ui/editor/FrameCanvas.svelte`, `MotionTab.svelte`, `draft.svelte.ts`, `testHooks.ts`, `scripts/editor-check.mjs`

**Interfaces:**
- Produces (`paint.ts`, 모두 새 `Pixels`, 입력은 그대로; `color` 0 = 지우기):
  ```ts
  export type Point = [number, number];
  export type Mirror = { x?: boolean };                         // 좌우 대칭: x' = w - 1 - x
  export const linePoints = (from: Point, to: Point) => Point[]; // Bresenham, both ends
  export const pixelPerfect = (points: Point[]) => Point[];      // front to back: drop a point when the last kept point and the next one are one diagonal step apart (the corner of an L)
  export const stamp = (px: Pixels, points: Point[], color: number, mirror?: Mirror) => Pixels; // outside points skipped
  export const fill = (px: Pixels, at: Point, color: number, mode: 'area' | 'all', mirror?: Mirror) => Pixels; // 'area' = 4-connected same colour
  export const rect = (px: Pixels, a: Point, b: Point, color: number, filled: boolean, mirror?: Mirror) => Pixels;
  export const pick = (px: Pixels, at: Point) => number;
  ```
- 도구와 키: 연필 P, 지우개 E, 채우기 B, 스포이트 O, 직선 L, 사각형 S, 터치 영역 H(Task 10). Shift+연필 = 직선, Alt+클릭 = 어느 도구에서든 스포이트, X = 두 색 바꾸기. 왼쪽 클릭은 주 색, 오른쪽 클릭은 보조 색. 옵션: 픽셀 퍼펙트(연필·지우개, 기본 켬), 좌우 대칭, 채우기 방식, 사각형 테두리/채움.
- 연필의 한 번 끌기: 지나간 점을 모아 `pixelPerfect`(켰을 때) → 끌기 시작 때의 그림에 `stamp`로 다시 그린다(되돌아간 L 모서리가 남지 않게).
- `draft.svelte.ts`: `paintFrame(name: ClipName, i: number, pixels: Pixels, strokeId: string)` — 같은 `strokeId`는 `record`의 `merge`로 한 단계.
- "팔레트 밖 색 막기"가 켜져 있을 때 스포이트가 팔레트 밖 색을 집으면 "팔레트에 더할까요?"를 묻는다(대화 상자가 아니라 팔레트 위 한 줄 안내 + 더하기 버튼).
- 재생 중에는 그리지 않는다. 그려도 그 프레임의 터치 상자는 바뀌지 않는다.

- [ ] **Step 1: 실패하는 테스트**
  - `linePoints [0,0]→[3,1]`: 4점, 끝점 포함.
  - `pixelPerfect`: `[[0,0],[1,0],[1,1],[2,1]]` → L 모서리 `[1,0]`이 빠진 `[[0,0],[1,1],[2,1]]`. 곧은 선 `[[0,0],[1,0],[2,0]]`은 그대로.
  - `stamp` 대칭: 8폭, `[1,2]` → `(1,2)`와 `(6,2)` 둘 다.
  - `fill 'area'`: 테두리로 막힌 안쪽만; `'all'`: 떨어진 같은 색까지.
  - `rect` 테두리 3×3이면 8픽셀, 채움이면 9픽셀.
  - 입력 그림이 바뀌지 않는다.
- [ ] **Step 2:** FAIL → 구현 → `npx vitest run src/domain/character` PASS.
- [ ] **Step 3: 에디터 검사**: 동작 탭에서 연필로 (10,10)→(14,10) 끌기 → 5픽셀이 주 색; 실행 취소 한 번에 모두 사라짐; 오른쪽 끌기는 지움; B로 닫힌 칸 채우기; 대칭 켜고 한 점 → 반대쪽도; Alt+클릭으로 집은 색이 주 색.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run check:editor`, `npm start`(임시 `PETNUDGE_PROFILE`)로 확인.
- [ ] **Step 5:** `git commit -m "feat(editor): pixel tools to touch up frames"`

---

## 남는 일 (이 계획 밖)

- 저장과 펫 적용은 #59 F의 일이다. F가 들어오면 `editor-check`에 "시트 → 저장 → 적용 → 펫에서 프레임별 터치" 구간을 더한다. 그 전까지는 미리보기(앱과 같은 렌더러)로 확인한다.
- 붓 크기·무늬 채우기·명암·디더링·곡선·원 도구, 부위 키프레임(#73), 동작 블록(#74).
