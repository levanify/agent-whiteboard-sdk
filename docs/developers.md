# For developers

The packages are not on npm yet. Use them from a checkout of this repository. They are TypeScript
files that Node 26 runs as they are.

| | |
| --- | --- |
| [`@agent-whiteboard/engine`](../packages/engine) | What a board is, and every edit. No page and no server needed |
| [`@agent-whiteboard/react`](../packages/react) | The editor |
| [`@agent-whiteboard/server`](../packages/server) | Sharing, live changes, MCP and HTTP |

[AGENTS.md](../AGENTS.md) has the rules of the code.

## The editor

```tsx
import { BoardEditor, loadBoardFonts, MemoryBoard } from '@agent-whiteboard/react'
import '@agent-whiteboard/react/editor.css'

const fonts = await loadBoardFonts() // served at /fonts, from packages/engine/fonts
const board = new MemoryBoard()

export const Whiteboard = () => <BoardEditor host={board} fonts={fonts} />
```

| Prop | |
| --- | --- |
| `host` | The board. Required |
| `fonts` | From `loadBoardFonts(folder)`. Required |
| `together` | The other people: `board.together` of a `LiveBoard`. Without it the board is for one person |
| `linkTo` | `(id) => string`. The address that opens the board at one frame or line. Without it nobody can copy a link to one |
| `language` | `'en'`, `'de'`, `'fr'`, `'es'`, `'ja'` or `'zh-Hans'`. Its words are loaded when it is first used. Without it the editor speaks what the page chose with `speak(language)`, and English otherwise |
| `templates` | Where a person keeps their own templates: `list`, `content`, `save` and `remove`. Without it there are only the built-in ones |
| `marks` | What to point out, from `differences(before, after)` of the engine |
| `onChosen` | `(ids) => void`. Called each time a person chooses something else |
| `onChange` | `({ revision, added, changed, deleted }) => void`. Called after each change to frames and lines, whoever made it, with their IDs. Comments and the theme are not in it |
| `isReadOnly` | Lets this person only look, whatever their role is. The page itself can still change the board through the host |
| `colours` | `'light'` or `'dark'`. Without it the editor is as the page around it, from its `color-scheme` |
| `without` | Actions to leave out, such as `['draw', 'erase', 'present', 'panel']`: no button among the tools, no key and no menu line. The panel keeps its own controls. The type `ActionId` has all names |
| `buttons` | Buttons of your own among the tools: `{ id, says, icon?, on?, off?, run }` |
| `handle` | A ref to a `BoardHandle`, see below |
| `onFiles` | `(files, { x, y }) => void`. Gets files that are dropped or pasted and are not pictures. Without it the editor tries every file as a picture |

With a handle your page moves the editor:

```tsx
const board = useRef<BoardHandle>(null)
// <BoardEditor host={host} fonts={fonts} handle={board} />
board.current?.goTo('b_plan') // chooses a frame or line and shows it. False if it is not there
board.current?.choose(['b_plan', 'b_ship'])
board.current?.zoom('all') // or 'chosen', or 1 for 100%
board.current?.pick('note') // a tool
const svg = await board.current?.picture() // a Blob, of all or of some frames by ID
```

The picture is an SVG that names its fonts and does not bring them along. `without` and `isReadOnly`
are for the page. What a person may do to a board is decided by the server or the host.

There are three hosts, and you can write your own (`FileHost`). One with `seen` in its view and
`markSeen` keeps which comments a person has seen, and the panel then shows what is new:

- **`MemoryBoard(saved?)`** needs no server. `subscribe` tells you of changes and `save()` gives the
  bytes to store.
- **`LiveBoard.open(id, server?)`** connects to a server. It sends changes, gets those of others,
  and keeps what is not saved in the browser. Call `close()` when you are done. `waitingChanges` and
  `sendLateChanges` are for changes that a closed page left behind.
- **`StillBoard(id, title, revision, saved)`** shows a board as it was. Nobody can change it.

The server refuses changes from pages at another address than its own, so `LiveBoard` works on a
page that comes from the same origin as the server.

If your page has a Content-Security-Policy, it needs `'wasm-unsafe-eval'` for scripts, `data:` for
pictures, `'unsafe-inline'` for styles, and the addresses in `embedOrigins` for frames, if links may
show live. `app/src/page-files.ts` has the whole policy.

## The engine

This makes a board, draws a flowchart and saves it as a PDF, without a server:

```ts
import { readFile, writeFile } from 'node:fs/promises'
import { boards, isRefusal, loadFonts, pdf, sheetsOf } from '@agent-whiteboard/engine'

const board = boards.create('Launch plan', {
  context: () => ({
    ids: { next: () => crypto.randomUUID().replaceAll('-', '') },
    author: 'u_me',
    now: new Date().toISOString(),
    upload: () => undefined,
  }),
})
const done = board.edit([
  { edit: 'importFlow', source: 'flowchart LR; A[Draft] --> B{Good?}; B -->|yes| C[Ship]; B -->|no| A', x: 0, y: 0 },
])
if (isRefusal(done)) throw new Error(done.message)

const folder = new URL(import.meta.resolve('@agent-whiteboard/engine/fonts/LiberationSans-Regular.ttf'))
const fonts = await loadFonts((file) => readFile(new URL(file, folder)))
const drawn = await sheetsOf(board.reader!, {}, 'one')
if (isRefusal(drawn)) throw new Error(drawn.message)
const file = await pdf(drawn.sheets, 'Launch plan', fonts)
if (isRefusal(file)) throw new Error(file.message)
await writeFile('plan.pdf', file.bytes)
```

Functions do not throw when a board or a file is the problem. They give a `Refusal` with a message
for a person. Ask `isRefusal`.

| To | Use |
| --- | --- |
| Make, open and copy a board | `boards.create`, `boards.open`, `boards.duplicate`. The session has `edit`, `undo`, `redo`, `save`, `onChange` and `reader` |
| Keep a copy in step with a server | `LocalCopy`, `OpenArtifact`, and the messages `Change`, `SentChange`, `LiveEvent` |
| Read a board | `describeBoard`, `find`, `wordsOn`, `tagsOf`, `differences`, `scene`, `altOf` |
| Lay out | The edit `layoutFrames`, and `planLayout` to know the places first |
| Check a board | `checkBoard`, `withoutResult` |
| Export | `sheetsOf` and then `vector` (SVG), `pdf` or `pptx`. `tableCsv` for a table, `textsCsv` for all texts, `saveBoardFile` for a board file, `preview` for a small SVG without fonts |
| Export a part | `onlyFrames`, `topFrames` |
| Import | `readOffice` (`officeContents` tells what is in the file), `readExcalidraw`, `readTable`, `pagesOf` for pages that you drew, `readBoardFile`. `inserting` turns the result into edits, `besideAll` finds a free place |
| Templates | `templates`, `groupOf`, `freshIds`, and the edit `insertFrames` |
| Formulas in tables | `shownTable`, `triedFormula`, `functionNames`, `shiftCells` |
| Formulas in LaTeX | `loadFormulas` first, then `formulaProblem` and `formulaSize`. An edit that writes one is checked only when they are loaded |
| Lines, shapes and pens | `Router`, `routes`, `shapeIn`, `shapeKinds`, `recognise`, `eraser` |
| Themes | `themes`, `themeNames` |
| Fonts | `loadFonts` for all at once, `fontsAsNeeded` for a page, `fontFiles`, `rareFontFiles` |

## Your own server

```ts
import { serve } from '@hono/node-server'
import { readPeople } from '@agent-access/client'
import { createWhiteboard, peopleOf } from '@agent-whiteboard/server'

const origin = 'http://localhost:4400'
const people = readPeople(process.env, peopleOf(origin))
const { app, close } = await createWhiteboard({ database: 'whiteboard', origin, people })
serve({ fetch: app.fetch, port: 4400 })
```

`app.fetch` takes a `Request` and gives a `Response`, so any server can stand in front of it. It answers `/api`, `/v1`,
`/mcp`, `/access`, `/fonts` and `/healthz`, and has no pages: [`app`](../app) adds them. For pages of your own, let your
server answer first and give it the rest, with [Hono](https://hono.dev) for example:

```ts
yours.get('/mine', (c) => c.text('Mine'))
yours.all('*', (c) => app.fetch(c.req.raw))
```

Wait for `close()` before the process ends: it saves what is still on its way.

A program on [Effect](https://effect.website) takes `whiteboardLayer(settings)` and `whiteboardApp(origin, pages)` from
`@agent-whiteboard/server/effect` instead. `app/src/main.ts` is one.

`database` is a Postgres server (`postgres://…`), a folder for the database that is built in, or `memory:`. The SQLite
file of version 0.7 or earlier works too, and moves by itself. Other settings:

| | |
| --- | --- |
| `pool` | The most connections to the server at once. 5 if not set |
| `sqliteFile` | The SQLite file of version 0.7 or earlier, to fill a new database on a server from |
| `bucket` | Where the contents of boards are kept: `bucketFrom(process.env)` of `@agent-kit/database`. Without one, in the database |

One process at a time does all the work on a database.

## Other languages

The interface speaks English, German, French, Spanish, Japanese and Simplified Chinese. A machine
translated them from English, and no native speaker has read them yet. Corrections are welcome.
What agents read stays in English, and so does a refusal whose kind does not say enough by itself.

`speak('de')` turns the whole page to a language. `languageOf(navigator.languages)` finds the one
that a browser asks for. A page has one language at a time, and it is on you to set `lang` on the
page.

In this repository, write a text in English where it is shown, as a whole sentence with its values:
`phrase('{count} frame|{count} frames', { count })`. The words of the other languages are in
`packages/react/src/language/` and `app/src/page/language/`.

- `pnpm texts` moves texts over that are not in `phrase` yet, and takes out words that nothing says
  any more. It can run as often as you like
- `pnpm texts --check` is part of `pnpm check`. It fails for a text that is not in `phrase` and for
  one that a language has no words for. Until it has some, people see the English
- `pnpm texts --missing > list.txt` lists what has no words, a line each. Fill in the list, and
  `pnpm texts --fill list.txt` puts it in

## Fonts

They are in `packages/engine/fonts`, and `LICENCES.txt` there has the full texts.

| Font | Stands in for | Licence |
| --- | --- | --- |
| Liberation Sans, Serif, Mono 2.1.5 | Arial, Times New Roman, Courier New | SIL Open Font License 1.1 |
| Carlito 1.103 | Calibri | SIL Open Font License 1.1 |
| Caladea 1.002 | Cambria | Apache License 2.0 |
| DejaVu Sans 2.37 | Signs that the others lack | Bitstream Vera and Arev licences |
| Noto Sans SC 2.004 | Chinese and Japanese | SIL Open Font License 1.1 |
| Noto Sans KR 2.004 | Korean | SIL Open Font License 1.1 |
| Noto Sans Tamil 2.004 | Tamil | SIL Open Font License 1.1 |
| Noto Emoji 2.001 | Emoji, in one colour | SIL Open Font License 1.1 |

The first four measure every line, so lines break at the same place on each screen and in each file.
The Noto fonts are only for pictures and PDF files that a server draws. A page does not load them:
the browser shows such letters with a font of the computer. Three of the Noto fonts were made
smaller, and `LICENCES.txt` says how.

## What it is built on

| Package | Why | Licence |
| --- | --- | --- |
| `harfbuzzjs` | Measures and draws letters the same everywhere | MIT |
| `linebreak` | Where a line may break | MIT |
| `mathjax-full` | Draws LaTeX formulas. New since 0.1.1 | Apache-2.0 |
| `@napi-rs/canvas` | PNG pictures on the server, for agents. New since 0.1.1 | MIT |
| `pdfjs-dist` | Draws the pages of a PDF in the browser. The page loads it when somebody chooses a PDF. New since 0.1.1 | Apache-2.0 |
| `effect`, `@effect/platform-node`, `@effect/atom-react` | Checks what comes in, and runs the server and what the editor keeps | MIT |
| `react` | The editor | MIT |
| `@agent-kit/product` | HTTP, MCP, and how the server starts and stops | Apache-2.0 |

`@babel/core` is new for building the page: the React compiler runs in it.
