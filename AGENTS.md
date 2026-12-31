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

<!-- map: made from standard.json by `node scripts/standard.mjs --write` -->

| Path | Kind | Holds |
| --- | --- | --- |
| `packages/engine/src/kernel/define/must-be.ts` | rules | what stops everything if it does not fit |
| `packages/engine/src/kernel/define/edit.ts` | rules | how an edit is written |
| `packages/engine/src/kernel/define/place.ts` | rules | where something goes, and when two edits clash |
| `packages/engine/src/kernel/define/type.ts` | rules | how a kind of thing on a board is made |
| `packages/engine/src/kernel/define/` | data | how schemas are made and read, who may do what, and why something was not done |
| `packages/engine/src/index.ts` | index | what others use of the engine |
| `packages/engine/src/pairs/` | tests | what the tests share |
| `packages/engine/src/published.ts` | runtime | the published functions that read the clock |
| `packages/engine/src/` | rules | what a board is, and all that is worked out from one: edits, undo, layout, drawing, imports, exports |
| `packages/server/src/data/` | data | why something is refused |
| `packages/server/src/edge/` | edge | HTTP, MCP and the live connection |
| `packages/server/src/actions/` | actions | what people and agents can do |
| `packages/server/src/rules/people.ts` | data | who asks, and in which organization |
| `packages/server/src/rules/` | rules | who asks, what a change does, what is counted |
| `packages/server/src/services/` | services | boards with their changes, meetings, and the work that goes on beside them |
| `packages/server/src/process/main.ts` | start | the second process itself |
| `packages/server/src/process/` | services | the second process, which draws pictures and files and reads Office files |
| `packages/server/src/effect.ts` | start | the server as services, and in which order they end |
| `packages/server/src/panel.js` | client | the board beside a chat |
| `packages/server/src/sqlite-steps.ts` | start | takes over the file of an earlier version |
| `packages/server/src/index.ts` | runtime | the published server with promises |
| `packages/server/src/logs.ts` | start | where errors are written |
| `packages/server/src/store.ts` | start | opens the database |
| `packages/server/src/crew.ts` | tests | what the tests share |
| `packages/react/src/index.ts` | index | what others use of the editor |
| `packages/react/src/` | pages | the editor of a board, and its live connection |
| `app/src/settings.ts` | settings | what the server is told when it starts |
| `app/src/page-files.ts` | start | the built page as addresses |
| `app/src/main.ts` | start | the server of its own |
| `app/src/page/` | pages | the page of the app |
| `app/src/worker/` | pages | the page without a connection |
| `app/src/texts/` | script | words in other languages |
| `app/` | script | how the page is built |
| `evals/` | script | how long typical jobs take |
| `experiments/` | script | comparisons that were made once |
| `scripts/` | script | checks and the release |

| Stays without Effect | Why |
| --- | --- |
| `packages/engine/src/` | its published functions give promises, and it runs in browsers and in a second process |
| `packages/server/src/panel.js` | it runs on a page that has no Effect |
| `packages/engine/src/kernel/define/must-be.ts` | it is the published function that throws, as every caller expects |

| Kind | What it is | May import |
| --- | --- | --- |
| rules | product logic and calculations, as plain functions | rules, data |
| data | schemas, IDs and errors | data |
| index | what a package shows to others: only export lines | what it shows |
| tests | tests, and what only they use | everything |
| runtime | the one bridge between promises and Effect, and the public functions with promises | everything |
| edge | MCP, HTTP and commands: takes a call and gives it to an action | edge, actions, data, settings, views, client |
| actions | one definition for each thing that an agent or a program can do | actions, services, rules, data |
| services | rights, transactions, jobs and calls to other systems | services, rules, data, settings |
| start | starts the program and puts all services together | everything |
| client | what other programs import to call the product | client, rules, data |
| pages | what runs in a browser | pages, client, rules, data |
| settings | what the program is told from outside, read once with Config | settings, data |
| script | tools for the people and agents who work here | everything |

<!-- /map -->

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
