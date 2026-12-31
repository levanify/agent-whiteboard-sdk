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
| [Running a server](docs/running-a-server.md) | Who your people are, what they can see, disk, backup |

## Try it

You need Node 26 and pnpm: `npm install --global pnpm@10.11.1`.

```sh
pnpm install
pnpm dev
```

Open http://localhost:4400 and sign in with the key that the server prints. The Agents page has the
command that connects an agent. For Claude Code:

```sh
claude mcp add --transport http agent-whiteboard http://localhost:4400/mcp --header "Authorization: Bearer me_..."
```

Then ask for something:

> Use Agent Whiteboard to draw how an order moves through our shop, with one lane each for the
> customer, the shop and the warehouse.

## Set up Agent Access

[Agent Access](https://github.com/levanify/agent-access-sdk) is a small server of its own. It keeps the accounts, groups and
invitations for every Agent Kit product, so people sign in once for all of them. You need it to share boards with other people. Alone, an owner key is enough.

**1. Start Agent Access**

```sh
git clone https://github.com/levanify/agent-access-sdk.git
cd agent-access-sdk
pnpm install
pnpm dev
```

It prints its address, http://localhost:8788, and an owner key. Sign in with the key, and give your name and
email address. You now run this server.

**2. Connect Agent Whiteboard**

In Agent Access open **Projects**, and fill in **Connect a project**:

| Field | On your own computer | On a server |
| --- | --- | --- |
| Name | Agent Whiteboard | Agent Whiteboard |
| Address | `http://localhost:4400` | `https://boards.example.com` |
| Sign-in address | `http://localhost:4400/access/callback` | `https://boards.example.com/access/callback` |
| MCP address | `http://localhost:4400/mcp` | `https://boards.example.com/mcp` |
| Agents may be allowed to | `read`, `write` | the same |

Press **Connect**. It shows three settings, and the secret only this once.

**3. Give Agent Whiteboard the three settings**

In the folder of Agent Whiteboard, with the values you got:

```sh
export AGENT_ACCESS_URL=http://localhost:8788
export AGENT_ACCESS_ID=project_…
export AGENT_ACCESS_SECRET=secret_…
pnpm dev
```

Open http://localhost:4400 and sign in. You go to Agent Access, and come back signed in.

**4. Bring people in**

In Agent Access, make an organization and invite people to it by email address. Then open a board here, press **Share**, and choose a person, a group or everybody in the organization.

**5. Connect an agent**

Agents sign in by themselves. For Claude Code:

```sh
claude mcp add --transport http agent-whiteboard http://localhost:4400/mcp
```

Start Claude Code, type `/mcp`, choose agent-whiteboard and sign in. A page of Agent Access asks what the agent may do. Under
**Your agents** there, you can take that back, or make a key for a script that cannot open a browser.

**Good to know**

- Set only one of `AGENT_ACCESS_…`, `HOST_APP_…` and `OWNER_KEY`. With two of them the server does not start.
- Decide before you begin to work. With another one of the three, people get other IDs, and cannot open what they
  made before.
- Outside your own computer both servers need an `https://` address. Set `ORIGIN` to the one of the whiteboard.
  [Run Agent Access](https://github.com/levanify/agent-access-sdk/blob/main/docs/self-hosting.md) has its settings, with sign-in by Google or a company account.
- With `docker compose`, put the three settings in `.env`. In Docker, `localhost` is the container itself, so give
  Agent Access an address that the container can reach too.
- Whoever is removed in Agent Access loses access here within about a minute.

## For programs

Everything the MCP tools do is also at `/v1`, with the same key:

```sh
curl http://localhost:4400/v1/boards -H "Authorization: Bearer me_..." -d '{"title": "Launch plan"}'

curl http://localhost:4400/v1/boards/a_.../edits -H "Authorization: Bearer me_..." -d '{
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
echo "OWNER_KEY=$(openssl rand -base64 18)" >> .env
docker compose up --detach
```

Everything is in a Postgres database that is built in, in the `data` volume. To use a Postgres server, set
`DATABASE_URL`. Set `OWNER_KEY` to use it alone, or connect [Agent Access](#set-up-agent-access) to use it with others.

| Setting | |
| --- | --- |
| `ORIGIN` | The address people open, such as `https://boards.example.com`. Put a proxy that ends TLS in front |
| `PORT`, `HOST` | Where it listens. 4400 and 127.0.0.1, or 0.0.0.0 in Docker |
| `DATABASE_URL` | A Postgres server, such as `postgres://user:password@host/whiteboard`. Without it, the database is built in |
| `DATABASE` | The folder of the database that is built in |
| `OWNER_KEY`, `AGENT_ACCESS_…` or `HOST_APP_…` | [Who your people are](docs/running-a-server.md#who-your-people-are). Exactly one of them |

Before you let others in, read [Running a server](docs/running-a-server.md). In short:

- There is no limit to the disk that boards and their history use.
- Everybody who can open a board sees with whom it is shared, and its history with all
  that was deleted.

## Status

This is version 0.8 and has not had production use.

Not there yet: more than one process for the same boards. Open boards are held in the memory of one.

## How it is built

| | |
| --- | --- |
| [`packages/engine`](packages/engine) | What a board is, and every edit it takes. Runs in browsers and on servers |
| [`packages/react`](packages/react) | The editor, and the live connection to a server |
| [`packages/server`](packages/server) | Sharing, live changes, MCP and HTTP, on Postgres |
| [`app`](app) | The app that puts them together |

[Agent Tables](https://github.com/levanify/agent-tables-sdk) and
[Agent Office](https://github.com/levanify/agent-office-sdk) do the same for records and for
documents, spreadsheets and slides.
