# @agent-whiteboard/server

Sharing, live changes, history, MCP and HTTP, in one SQLite file.

```ts
import { readPeople } from '@agent-access/client'
import { createWhiteboard, peopleOf } from '@agent-whiteboard/server'

const origin = 'http://localhost:4400'
const people = readPeople(process.env, peopleOf(origin))
const { app, close } = createWhiteboard({ database: 'whiteboard.db', origin, people })
```

`people` says who comes in and what they belong to: Agent Access, your own app, or just you. The
server decides what they may do with a board.

`app` is a Hono app. MCP tools, HTTP routes and the OpenAPI description are all made from one list,
`src/actions.ts`.

[For agents and programs](../../docs/agents.md) · [Running a server](../../docs/running-a-server.md)
· [In your own server](../../docs/developers.md#your-own-server)
