# Agent Whiteboard

A whiteboard that people and AI agents draw on together, on a server you own.

Ask Claude to turn meeting notes into a flowchart. Move the boxes yourself while it is still working.
Ask Codex tomorrow to add what was decided. Everyone sees the same board change as it happens, and
the history says who did what.

![A board with sticky notes, a flowchart, a chart and a schedule](docs/images/board.jpg)

- **What goes on a board.** Boxes, sticky notes, arrows that find their own way, tables with
  formulas, charts, kanbans, schedules, mind maps, swimlanes, sections, pictures, drawings,
  mathematics, more than 150 shapes, and diagrams from Mermaid text. Themes and templates to start
  from.
- **People together.** Changes, pointers and comments show up at once. Vote, set a timer, write
  private notes and reveal them together, present the board as slides. Share with a link to view,
  comment or edit.
- **Agents as colleagues.** An MCP server and a plain HTTP API do the same things. Agents work with
  frames, arrows and words, not with pixels. They can look at a picture of the board and check it
  for faults, and can only open what their person can.
- **Nothing gets lost.** Every change is kept. Undo takes back your own change and leaves other
  people's alone. If two edits clash, the later one is told why instead of overwriting. Name a
  version, compare it and bring it back. If the connection goes, go on working.
- **A way in and out.** Import PDF, PowerPoint, Word, Excel, CSV and Excalidraw files. Export to
  PDF, PowerPoint, PNG, JPEG, SVG, CSV or a file that opens as a board again. Or print it.

| Read on | |
| --- | --- |
| [Using a board](docs/using-a-board.md) | Keys, gestures, tables, versions, working offline |
| [Import and export](docs/files.md) | Which files, and what does not come along |
| [Agents and programs](docs/agents.md) | Every action and edit |
| [For developers](docs/developers.md) | The editor, the engine, fonts and dependencies |
| [Running a server](docs/running-a-server.md) | Accounts, what people can see, disk, backup |

## Try it

You need Node 22.19 or later and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

Open http://localhost:4400 and make the first account. Then make a key on the Agents page and connect
an agent. For Claude Code:

```sh
claude mcp add --transport http agent-whiteboard http://localhost:4400/mcp --header "Authorization: Bearer awb_..."
```

Then ask for something:

> Use Agent Whiteboard to draw how an order moves through our shop, with one lane each for the
> customer, the shop and the warehouse.

## For programs

Everything the MCP tools do is also at `/v1`, with the same key:

```sh
curl http://localhost:4400/v1/boards -H "Authorization: Bearer awb_..." -d '{"title": "Launch plan"}'

curl http://localhost:4400/v1/boards/a_.../edits -H "Authorization: Bearer awb_..." -d '{
  "revision": 0,
  "says": "Draw the first two steps",
  "edits": [
    {"edit": "addFrame", "id": "b_draft", "label": "Draft", "x": 0, "y": 0, "width": 160, "height": 80, "clip": true},
    {"edit": "addFrame", "id": "b_ship", "label": "Ship", "x": 300, "y": 0, "width": 160, "height": 80, "clip": true},
    {"edit": "connectFrames", "from": {"id": "b_draft", "side": "right"}, "to": {"id": "b_ship", "side": "left"}, "label": ""}
  ]
}'
```

An agent or a program first reads a board, then sends a batch of edits, then looks at the result. To
retry after a lost reply, send the same request with the same `changeId`. Use a new one for anything
else.

[All actions and edits](docs/agents.md). `GET /v1/openapi.json` describes all of it for code
generators.

## In your own app

`@agent-whiteboard/react` has the editor as a component. `MemoryBoard` needs no server; `LiveBoard`
connects to one.

```tsx
import { BoardEditor, loadBoardFonts, MemoryBoard } from '@agent-whiteboard/react'
import '@agent-whiteboard/react/editor.css'

const fonts = await loadBoardFonts() // served at /fonts, from packages/engine/fonts
const board = new MemoryBoard()

export const Whiteboard = () => <BoardEditor host={board} fonts={fonts} />
```

The packages are not on npm yet. Use them from a checkout of this repository.
[More for developers](docs/developers.md).

## Run it for real

```sh
docker compose up --detach
```

Everything is in one SQLite file, in the `data` volume. Make the first account before you let anyone
else reach the server: the first one needs no invitation, and all later ones do.

| Setting | |
| --- | --- |
| `ORIGIN` | The address people open, such as `https://boards.example.com`. Put a proxy that ends TLS in front |
| `PORT`, `HOST` | Where it listens. 4400 and 127.0.0.1, or 0.0.0.0 in Docker |
| `DATABASE` | The SQLite file |

Before you let others in, read [Running a server](docs/running-a-server.md). In short:

- There is no limit to the disk that boards and their history use.
- Everybody who can open a board sees the email addresses of its members, and its history with all
  that was deleted.
- Ten wrong passwords lock an address for 15 minutes.

## Status

This is version 0.2 and has not had production use.

Not there yet: signing in with Google or Entra ID, a way to reset a password, OAuth for agents,
and more than one server for the same boards.

## How it is built

| | |
| --- | --- |
| [`packages/engine`](packages/engine) | What a board is, and every edit it takes. Runs in browsers and on servers |
| [`packages/react`](packages/react) | The editor, and the live connection to a server |
| [`packages/server`](packages/server) | Accounts, sharing, live changes, MCP and HTTP, on SQLite |
| [`app`](app) | The app that puts them together |

[Agent Tables](https://github.com/levanify/agent-tables-sdk) and
[Agent Office](https://github.com/levanify/agent-office-sdk) do the same for records and for
documents, spreadsheets and slides.
