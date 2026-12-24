# @agent-whiteboard/server

Accounts, sharing, live changes, history, MCP and HTTP, in one SQLite file.

```ts
import { createWhiteboard } from '@agent-whiteboard/server'

const { app, close } = createWhiteboard({ database: 'whiteboard.db', origin: 'http://localhost:4400' })
```

`app` is a Hono app. MCP tools, HTTP routes and the OpenAPI description are all made from one list,
`src/actions.ts`.

[For agents and programs](../../docs/agents.md) · [Running a server](../../docs/running-a-server.md)
· [In your own server](../../docs/developers.md#your-own-server)
