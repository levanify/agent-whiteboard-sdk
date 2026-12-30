import { once } from 'node:events'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { expect, onTestFinished, test } from 'vitest'
import { folder, start } from './start.testing.ts'

const agent = (key: string) => (origin: string, path: string, body?: object) =>
  fetch(`${origin}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
/** Agent Access, as far as a server asks it: who an agent is. It keeps what it hears about them. */
async function agentAccess() {
  const heard: unknown[] = [],
    everybody = { principals: ['person:usr_1', 'member:org_1:usr_1'], signedOutAt: null }
  const who = {
    ...everybody,
    person: { id: 'usr_1', name: 'Ann', email: 'ann@example.com', image: null },
    organizations: [{ id: 'org_1', name: 'Studio', role: 'admin', groups: [] }],
    ...{ agent: { id: 'con_1', name: 'Claude' }, organization: 'org_1', scopes: ['read', 'write'] },
  }
  const server = serve({
    ...{ hostname: '127.0.0.1', port: 0 },
    async fetch(request: Request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/v1/agent') return Response.json(who)
      if (pathname !== '/v1/record') return new Response(null, { status: 404 })
      // Slower than the server is to close, which shows that it waits.
      await new Promise((resolve) => setTimeout(resolve, 300))
      heard.push(...((await request.json()) as { actions: unknown[] }).actions)
      return Response.json({})
    },
  })
  await once(server, 'listening')
  onTestFinished(() => void server.close())
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('No port')
  return { heard, url: `http://127.0.0.1:${address.port}` }
}

test('a server without settings makes a key that only its owner can read, lets them in and keeps their boards', {
  timeout: 60_000,
}, async () => {
  const at = folder(),
    settings = { DATABASE: join(at, 'boards.db') }
  const first = await start(settings)
  expect((await fetch(`${first.origin}/healthz`)).status).toBe(200)
  const key = /Sign in with this key: (\S+)/.exec(first.said())?.[1] ?? ''
  expect(statSync(join(at, 'owner-key')).mode & 0o777).toBe(0o600)
  const signIn = (origin: string, given: string) =>
    fetch(`${origin}/access/signin`, {
      ...{ method: 'POST', redirect: 'manual', headers: { Origin: origin } },
      body: new URLSearchParams({ key: given, return: '/' }),
    })
  expect((await signIn(first.origin, 'wrong')).status).toBe(403)
  const cookieOf = async (origin: string) => {
    const reply = await signIn(origin, key)
    expect(reply.status).toBe(303)
    return reply.headers.get('Set-Cookie')?.split(';')[0] ?? ''
  }
  const headers = { Cookie: await cookieOf(first.origin), Origin: first.origin, 'Content-Type': 'application/json' }
  const made = await fetch(`${first.origin}/api/boards`, { method: 'POST', headers, body: '{"title":"Kept"}' })
  expect(made.status).toBe(200)
  expect(await first.stop()).toBe(0)

  const again = await start(settings)
  const { boards } = (await (
    await fetch(`${again.origin}/api/boards`, { headers: { Cookie: await cookieOf(again.origin) } })
  ).json()) as { boards: unknown[] }
  expect(boards).toMatchObject([{ title: 'Kept', role: 'owner' }])
  expect(await again.stop()).toBe(0)
})

test('a server that is stopped tells Agent Access first what agents did', async () => {
  const { heard, url } = await agentAccess()
  const { origin, stop } = await start({
    ...{ DATABASE: join(folder(), 'boards.db'), AGENT_ACCESS_URL: url },
    ...{ AGENT_ACCESS_ID: 'whiteboard', AGENT_ACCESS_SECRET: 'secret' },
  })
  const reply = await agent('key')(origin, '/boards', { title: 'New' })
  expect(reply.status, await reply.clone().text()).toBe(200)
  const { board } = (await reply.json()) as { board: string }
  expect(await stop()).toBe(0)
  expect(heard).toMatchObject([{ action: 'create_board', outcome: 'ok', item: board, connection: 'con_1' }])
})
