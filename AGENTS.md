# Working on Agent Whiteboard

A board that people and agents change at the same time. The same edits run in the page and on the server. Nobody reads
every change here, so what no check covers has to be right by itself.

```sh
npm install --global pnpm@10.11.1   # with the Node version in .node-version
pnpm install
pnpm dev         # http://localhost:4400
pnpm check       # the standard, lint, types, texts and tests: run this before you finish. CI runs the same
pnpm test:page   # builds the page and uses it in a real browser. CI runs it too
pnpm format      # fixes what it can
pnpm texts       # which words a language still needs
```

The tests of the server run on Postgres in memory. `TEST_DATABASE_URL=postgres://… pnpm test packages/server app` runs
them on a server, as CI does too.

One file: `pnpm vitest run packages/engine/src/edits/frames/group-frame.test.ts`. The browser tests use Chrome, or the
browser that `CHROMIUM` names. `PAIRS=all pnpm vitest run packages/engine/src/pairs` tries every edit after every other
one, as CI does each night.

## Where things go

| To add | Start in |
| --- | --- |
| An edit | `packages/engine/src/edits`, one file each, listed in `packages/engine/src/board.ts` |
| What an edit does, for its snapshot | `packages/engine/src/edits/every-effect.test.ts` |
| Something an agent or a program can do | the file in `packages/server/src/actions` that it belongs to. MCP, HTTP and OpenAPI come from it |
| An example of it, which is run over MCP and HTTP | `packages/server/src/examples.testing.ts` |
| What Agent Kit reads about a tool | `kit` in its action, and `packages/server/src/edge/programs.ts` |
| The panel in a chat | `packages/server/src/panel.js` |
| Something only a person can do in the browser | `packages/server/src/actions/page`, with its address in `packages/server/src/edge/page-routes.ts` |
| What several of them need, with the database or in memory | a service in `packages/server/src/services` |
| A column or a table | a new step at the end of `packages/server/src/store.ts` |
| A tool or panel in the editor | `packages/react/src/editor` |
| A page | `app/src/page` |
| Anything others can use | `catalogue.json`, with the test that fails when it breaks |

## Rules

| Rule | Enforced by |
| --- | --- |
| The same edit gives the same board everywhere, also after another one, and undo brings all of it back | `packages/engine/src/pairs` |
| What every edit and action takes, refuses and saves stays as it is, and so do the words | `packages/server/src/schemas.test.ts` |
| Every tool, address and answer to a wrong request stays as it is | `packages/server/src/surface.test.ts` |
| What an edit does stays as it is | the snapshot of `every-effect.test.ts` |
| The engine knows no page and no server, and the editor no server | `noRestrictedImports` and `noNodejsModules` in `biome.json` |
| Everything on offer is in `catalogue.json` | `app/src/catalogue.test.ts` |
| Every action works over MCP and HTTP, and a request that is sent again happens once | `packages/server/src/actions.test.ts` |
| Every route, action and edit has a rule about who may use it | `packages/server/src/access.test.ts` |
| Agent Access hears once of each action, and nothing that somebody wrote | `packages/server/src/actions.test.ts` |
| Agent Access does not hear of reads that only a panel can make | `packages/server/src/only-panel.test.ts` |
| A released tool keeps its name and its input | `packages/server/src/kit.test.ts`, with `kit-contract.json` |
| A step of the database that was released never changes, and one file writes each table | `packages/server/src/architecture.test.ts` |
| Boards and databases of earlier versions open, and their changes go forward and back | `packages/engine/src/pairs/earlier-saves.test.ts`, `packages/server/src/earlier-rows.test.ts` and `architecture.test.ts` |
| All data goes through `@agent-kit/database`. SQLite is only read, to take over the file of an earlier version | `noRestrictedImports` |
| Changes at the same moment are saved in order, and memory never says what the database does not | `packages/server/src/saving.test.ts` |
| An organization cannot see or change anything of another | `packages/server/src/access.test.ts` |
| No `useEffect`. Load data through `app/src/page/resource.ts` | `noRestrictedImports` |
| The React compiler takes every component | `app/src/page/compiled.test.ts` |
| Every text of the interface goes through `phrase` and is there in every language | `pnpm texts --check` |

These need judgment:

- The server decides who may do what, in `services/boards.ts`. Who people are comes from `@agent-access/client`, never from here.
  Hiding a button is not a check.
- An agent acts as its person, never with more rights, and its changes carry its name.
- What is written because of what was read is in one transaction with a lock: `boards.alone` or `boards.open` for a
  board, and `db.transaction(…, { lock })` for what belongs to a person. In it, wait for nothing but the database.
- In a transaction, a refusal takes back all that was written in it. Refuse before writing, or mean it.
- Tell nobody of a change before it is saved. `after` in a turn is for that.
- A refusal has a reason that a person can act on. In the engine it is a value (`Refusal`), and in a service a failure of
  the effect (`data/refusals.ts`). Exceptions and defects are for bugs.
- In components, read the board inside `useRead(host, view => ...)`. `view.reader` is one object that changes in place,
  so the React compiler would keep old values of anything read outside it.
- Update a snapshot only when the behaviour is meant to change, and say so in the changelog.
- Tests hand most requests over without a network. What depends on the real server, such as how a request arrives,
  belongs in `app/src/start.test.ts`.
- Tests check what a user or an agent can see.
- A bug fix starts with a test that fails without it. Commits read `type(scope): subject`. Releases are plain numbers.
- When a test or a rule looks wrong, or after three tries that failed, stop and say so in the pull request. Do not change the check.
