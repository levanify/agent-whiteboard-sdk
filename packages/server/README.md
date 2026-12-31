# @agent-whiteboard/server

Sharing, live changes, history, MCP and HTTP, in Postgres: on a server, or built in.

```ts
import { readPeople } from '@agent-access/client'
import { createWhiteboard, peopleOf } from '@agent-whiteboard/server'

const origin = 'http://localhost:4400'
const people = readPeople(process.env, peopleOf(origin))
const { app, close } = await createWhiteboard({ database: process.env.DATABASE_URL ?? 'whiteboard', origin, people })
```

`people` says who comes in and what they belong to: Agent Access, your own app, or just you. The
server decides what they may do with a board.

`app` is a Hono app. MCP tools, HTTP routes and the OpenAPI description are all made from one list,
`src/actions.ts`.

[For agents and programs](../../docs/agents.md) · [Running a server](../../docs/running-a-server.md)
· [In your own server](../../docs/developers.md#your-own-server)
