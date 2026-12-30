import { readFile } from 'node:fs/promises'
import { afterAll, expect, test } from 'vitest'
import { crew, said } from './crew.ts'
import { createWhiteboard } from './index.ts'

const origin = 'http://localhost:3000',
  { people, share, join } = crew(origin),
  { app, close } = createWhiteboard({ database: ':memory:', origin, people })
afterAll(close)

test('an owner sees with whom a board is shared, and no longer whoever was taken off it', async () => {
  const [ann, bob] = [join('Ann'), join('Bob')],
    headers = { Cookie: ann.cookie, Origin: origin, 'Content-Type': 'application/json' }
  const { id } = await said(await app.request('/api/boards', { method: 'POST', headers, body: '{"title":"Plan"}' }))
  const shown = async () => JSON.stringify(await said(await app.request(`/api/boards/${id}/sharing`, { headers })))
  expect(await shown()).not.toContain(bob.id)
  expect(await share(app, ann.cookie, id, bob, 'editor')).toBe(200)
  expect(await shown()).toMatch(new RegExp(`${bob.id}.*editor|editor.*${bob.id}`))
  expect(await share(app, ann.cookie, id, bob, null)).toBe(200)
  expect(await shown()).not.toContain(bob.id)
})
test('a page gets the fonts that lines are measured with, and no other file', async () => {
  const font = 'LiberationSans-Regular.ttf',
    reply = await app.request(`/fonts/${font}`)
  expect(reply.headers.get('Content-Type')).toBe('font/ttf')
  const kept = await readFile(new URL(`../../engine/fonts/${font}`, import.meta.url))
  expect(Buffer.from(await reply.arrayBuffer()).equals(kept)).toBe(true)
  for (const other of ['nothing.ttf', '..%2Fpackage.json'])
    expect((await app.request(`/fonts/${other}`)).status).toBe(404)
})
