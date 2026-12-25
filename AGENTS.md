# Working on Agent Whiteboard

```sh
pnpm install
pnpm dev      # http://localhost:4400
pnpm check    # lint, types and tests: run this before you finish
```

## Where things go

| To add | Start in |
| --- | --- |
| An edit | `packages/engine/src/edits`, one file each, listed in `packages/engine/src/index.ts` |
| Something an agent or a program can do | `packages/server/src/actions.ts`. MCP, HTTP and OpenAPI are made from that list |
| Something only a person can do in the browser | `packages/server/src/http.ts` |
| A tool or panel in the editor | `packages/react/src/editor` |
| A page | `app/src/page` |

## Rules

- A board changes only through edits. Edits are pure: the same edit on the same board gives the same
  board everywhere, so the page can show a change before the server has it.
- Every edit can be undone. Its test shows the board before and after the undo.
- A refusal is a value (`Refusal`) with a reason a person can act on. Exceptions are for bugs.
- The server decides who may do what, in `boards.ts`, with the `shares` of a board. Who people are
  and what they belong to comes from `@agent-access/client`, never from here. Hiding a button is not
  a check.
- An agent acts as its person, never with more rights, and its changes carry its name.
- In components, read the board inside `useRead(host, view => ...)`. `view.reader` is one object that
  changes in place, so the React compiler would keep old values of anything read outside it.
- No `useEffect`. Load data through `app/src/page/resource.ts`.
- Stored data outlives the code. Add a step to `store.ts` for a new column; never edit an old step.
- Tests check what a user or an agent can see.
