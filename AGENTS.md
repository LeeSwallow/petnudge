# AGENTS.md

What a coding agent needs before changing this repository. People: the
same is in [CONTRIBUTING.md](CONTRIBUTING.md), at more length.

## What this is

petnudge is an Electron app in TypeScript: a pixel pet in a transparent,
always-on-top window, with todos, pomodoro, notes and an MCP server. The
principles are in [VISION.md](VISION.md); the layout in
[docs/architecture.md](docs/architecture.md).

## Before you finish

```sh
npm run typecheck && npm test
```

Both must pass. The tests are the specification: change a test only when
the behaviour is meant to change, and say so. For a visible change, also run
`npm start` and look at the pet. For a UI change, also run
`npm run check:ui -- --changed` (the scenarios covering what changed).

## Rules

- **Layers.** Dependencies point down: `ui`/`infra` → `app` → `core` →
  `domain`. `domain` uses no packages; `effect` is for `core` and `app`;
  Electron and `node:` modules only in `infra`. `src/architecture.test.ts`
  fails otherwise. `src/main`, `src/renderer`, `src/preload` and `src/shared`
  are older code being moved into these layers; new code goes in the layers.
- **New state changes go through the engine** (`src/core`): an action changes
  the database inside a transaction, events go out after commit, and handlers
  never wait on anything outside the process. The older code in `src/main`
  still calls the repository directly and the renderer still runs the timer;
  move a feature onto the engine before adding to it.
- **Characters and mods are data.** Edit the source art (`.aseprite`/`.pxo`)
  and the pack JSON, then export with `npm run build:character`; never edit
  `character.json` or `sheet.png` by hand.
- **User data.** Never run against the real profile for experiments or
  screenshots; set `PETNUDGE_PROFILE` to a temporary folder.
- **Dependencies** need a reason and a license compatible with MIT
  distribution; add it to THIRD_PARTY_NOTICES.md.
- **Commits** are Conventional Commits, one change each. Do not add
  `Co-Authored-By` or "Generated with" lines naming an AI tool.
- **Ask first** before pushing, merging into `main`, tagging, deleting
  branches, or anything that leaves this machine.

<!-- stickypane:start -->
## stickypane notes

The user keeps a board open in a terminal pane next to you. It shows the
files in `.sticky/`: one file is one note. Put there what the user should
keep in view (a plan, progress, a decision to make) instead of the chat.

Put something on it with one command. Each prints where the note stands
(`plan.md: 2/5`); report that line, do not read the file back. A missing
note is made, and so is a missing board in a git repository.

    stickypane show README.md                    # a note, or any file or folder of the project
    stickypane todo plan add "write tests"       # also: check, uncheck <item>
    stickypane card work move "login" --to Done  # also: add "text" --to Doing
    stickypane chart tokens add input 1200       # also: set input 5000
    stickypane log worklog --time "tests passed"
    stickypane say chat "41/41 pass" --as claude # the user answers with n
    stickypane set plan open=true size=half      # page, half or card; hide <name> folds it
    stickypane mv plan deploy/                   # also: rm, restore, link <path>

An item or a card is named by its text, a part of it, or its position (`#2`).
For a bigger job, `stickypane guide` names the skill to follow: tracking
progress, asking the user, talking in a chat, connecting notes.

For anything else, write a file into `.sticky/`; front matter gives it a
`title` and a shape. `stickypane kinds <shape>` prints a full example.

- A plain note: any Markdown; a ```mermaid block is drawn as a diagram.
- `type: board`, a kanban: each `## Heading` a column, each `- item` a card,
  indented lines its details. End a card you take with `@<your branch>`.
- `type: checklist`: `- [ ]` and `- [x]` lines, with a progress bar.
- `type: log`: one line per entry; the view follows the end.
- `type: chart`: `label: number` lines as bars. `view: spark` draws a trend,
  `view: heat` a calendar when the labels are dates (`2026-10-01: 4`).
- `type: form`, to ask the user: `- ( ) option` (choose one), `- [ ] option`
  (choose any), a `> ` line (text to fill in), a line of buttons such as
  `[ Deploy ] [ Cancel ]`. `stickypane wait <name> --timeout 10m` blocks
  until a button is pressed and prints the answers. To ask again, leave the
  `submitted` keys out.
- `name.log`: a log, followed live. `name.sh`: a script the user runs after
  a yes. `name.http` (exp): HTTP requests. `type: chat`: a conversation.
- A folder: a tab, a screen of its own. A folder in a tab: a book, one note
  with a page per file.

Rules:

- Show what the user should read now (`stickypane show`, or `open: true` in
  a new note's front matter). The rest stays folded.
- One note per thing the user follows. Update it; do not add a second.
- The user edits notes from the board. Use the commands for small changes,
  and `stickypane cat <name>` before you rewrite a note.
- Never edit `sticky.json`: it is how the user arranged the screen.
- Do not write times: the board does. Write in the user's language: short
  titles, one action per item, one event per log line.
<!-- stickypane:end -->
