import { once } from 'node:events'
import { readPeople } from '@agent-access/client'
import { testDatabase } from '@agent-kit/database/testing'
import { createWhiteboard, peopleOf } from '@agent-whiteboard/server'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { expect, onTestFinished, test } from 'vitest'

/** The program of docs/developers.md, and the way that the changelog gives to add pages of one's own. */
test('a server of somebody else has its own pages, and gives the rest to the whiteboard', async () => {
  const { url, remove } = await testDatabase()
  onTestFinished(remove)
  const yours = new Hono()
  yours.get('/mine', (c) => c.text('Mine'))
  const server = serve({ fetch: yours.fetch, port: 0, hostname: '127.0.0.1' })
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('No port')
  const origin = `http://127.0.0.1:${address.port}`,
    people = readPeople({ OWNER_KEY: 'a key that only a test has' }, peopleOf(origin)),
    { app, close } = await createWhiteboard({ database: url, origin, people })
  yours.all('*', (c) => app.fetch(c.req.raw))

  expect(await (await fetch(`${origin}/mine`)).text()).toBe('Mine')
  expect(await (await fetch(`${origin}/healthz`)).text()).toBe('ok')
  expect((await fetch(`${origin}/api/boards`)).status).toBe(401)
  const signedIn = await fetch(`${origin}/access/signin`, {
    ...{ method: 'POST', redirect: 'manual', headers: { Origin: origin } },
    body: new URLSearchParams({ key: 'a key that only a test has', return: '/' }),
  })
  expect(signedIn.status).toBe(303)
  const headers = {
    Cookie: signedIn.headers.get('Set-Cookie')?.split(';')[0] ?? '',
    Origin: origin,
    'Content-Type': 'application/json',
  }
  const made = (await (
      await fetch(`${origin}/api/boards`, { method: 'POST', headers, body: '{"title":"Plan"}' })
    ).json()) as { id: string },
    line = (await fetch(`${origin}/api/boards/${made.id}/live`, { headers })).body?.getReader(),
    text = new TextDecoder()
  let heard = ''
  const until = async (words: string) => {
    while (!heard.includes(words)) {
      const { value, done } = (await line?.read()) ?? { value: undefined, done: true }
      if (done) throw new Error(`It ended: ${heard}`)
      heard += text.decode(value, { stream: true })
    }
  }
  await until('"title":"Plan"')
  const renamed = await fetch(`${origin}/api/boards/${made.id}`, { method: 'PATCH', headers, body: '{"title":"New"}' })
  expect(renamed.status).toBe(200)
  await until('"title":"New"')

  // The line ends with the whiteboard, and the server of somebody else goes on.
  await close()
  while (!(await line?.read())?.done) heard += '.'
  expect(await (await fetch(`${origin}/mine`)).text()).toBe('Mine')
  server.close()
})
