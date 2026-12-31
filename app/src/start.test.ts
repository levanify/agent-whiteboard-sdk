import { once } from 'node:events'
import { copyFileSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { testDatabase } from '@agent-kit/database/testing'
import { serve } from '@hono/node-server'
import { expect, onTestFinished, test } from 'vitest'
import { folder, start } from './start.testing.ts'

const agent = (key: string) => (origin: string, path: string, body?: object) =>
  fetch(`${origin}/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const signIn = (origin: string, key: string) =>
  fetch(`${origin}/access/signin`, {
    ...{ method: 'POST', redirect: 'manual', headers: { Origin: origin } },
    body: new URLSearchParams({ key, return: '/' }),
  })
async function cookieOf(origin: string, key: string): Promise<string> {
  const reply = await signIn(origin, key)
  expect(reply.status).toBe(303)
  return reply.headers.get('Set-Cookie')?.split(';')[0] ?? ''
}
/** Agent Access, as far as a server asks it: who an agent is. It keeps what it hears about them. */
async function agentAccess(principals = ['person:usr_1', 'member:org_1:usr_1']) {
  const heard: unknown[] = [],
    everybody = { principals, signedOutAt: null }
  const who = {
    ...everybody,
    person: { id: 'usr_1', name: 'Ann', email: 'ann@example.com', confirmed: true },
    organizations: [
      { id: 'org_1', name: 'Studio', role: 'admin', rules: { shareOutside: true, sharePublicly: false } },
    ],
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
  const key = await first.madeKey()
  expect(statSync(join(at, 'owner-key')).mode & 0o777).toBe(0o600)
  expect((await signIn(first.origin, 'wrong')).status).toBe(403)
  const headers = {
    Cookie: await cookieOf(first.origin, key),
    Origin: first.origin,
    'Content-Type': 'application/json',
  }
  const made = await fetch(`${first.origin}/api/boards`, { method: 'POST', headers, body: '{"title":"Kept"}' })
  expect(made.status).toBe(200)
  expect(await first.stop()).toBe(0)

  const again = await start(settings)
  const { boards } = (await (
    await fetch(`${again.origin}/api/boards`, { headers: { Cookie: await cookieOf(again.origin, key) } })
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

const onServer = process.env['TEST_DATABASE_URL'] !== undefined
test(`the file of an earlier version moves by itself at the first start, ${onServer ? 'to a server' : 'beside it'}`, {
  timeout: 60_000,
}, async () => {
  const at = folder(),
    file = join(at, 'boards.db'),
    { url: server, remove } = await testDatabase(),
    { url } = await agentAccess(['member:org_0001:usr_0002', 'member:org_1:usr_1'])
  onTestFinished(remove)
  copyFileSync(new URL('../../packages/server/fixtures/boards-0.6.0.db', import.meta.url), file)
  const before = readFileSync(file),
    settings = {
      ...(onServer ? { DATABASE_URL: server, DATABASE_POOL: '3', SQLITE_FILE: file } : { DATABASE: file }),
      ...{ AGENT_ACCESS_URL: url, AGENT_ACCESS_ID: 'whiteboard', AGENT_ACCESS_SECRET: 'secret' },
    }
  const titles = async (origin: string) => {
    const { boards } = (await (await agent('key')(origin, '/boards')).json()) as { boards: { title: string }[] }
    return boards.map(({ title }) => title)
  }
  const first = await start(settings)
  expect(await titles(first.origin)).toEqual(['From 0.6'])
  expect((await agent('key')(first.origin, '/boards', { title: 'After' })).status).toBe(200)
  expect(await first.stop()).toBe(0)
  expect(first.said()).toMatch(/Moved \d+ rows/)
  expect(readFileSync(file).equals(before)).toBe(true)

  const again = await start(settings)
  expect((await titles(again.origin)).toSorted()).toEqual(['After', 'From 0.6'])
  expect(await again.stop()).toBe(0)
  expect(again.said()).not.toContain('Moved')
})

test('a page can throw a board away and bring it back, which it asks for without a body', {
  timeout: 60_000,
}, async () => {
  const { origin, madeKey } = await start({ DATABASE: join(folder(), 'boards.db') }),
    key = await madeKey(),
    headers = { Cookie: await cookieOf(origin, key), Origin: origin, 'Content-Type': 'application/json' }
  const ask = async (method: string, path: string, body?: string) => {
    const reply = await fetch(`${origin}/api${path}`, { method, headers, ...(body === undefined ? {} : { body }) })
    return { status: reply.status, given: (await reply.json()) as Record<string, unknown> }
  }
  const made = await ask('POST', '/boards', '{"title":"Plan"}'),
    board = `/boards/${String(made.given['id'])}`
  expect(await ask('DELETE', board)).toMatchObject({ status: 200 })
  expect((await ask('GET', '/boards')).given).toMatchObject({ boards: [], deleted: [{ title: 'Plan' }] })
  expect(await ask('POST', `${board}/bring-back`)).toMatchObject({ status: 200 })
  expect((await ask('GET', '/boards')).given).toMatchObject({ boards: [{ title: 'Plan' }], deleted: [] })
  // What needs a body and has none is wrong input, and not a fault of the server.
  expect(await ask('POST', '/boards')).toMatchObject({ status: 400 })
})
