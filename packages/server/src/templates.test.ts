import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test } from 'vitest'
import { createWhiteboard } from './index.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
function start(database = ':memory:') {
  const { app, close } = createWhiteboard({ database, origin })
  closing.push(close)
  return app
}
/** Somebody in a browser, and the agent that works for them. */
async function person(app: ReturnType<typeof start>, name: string, invite?: string) {
  let cookie = ''
  const send = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const response = await app.request(path, {
      method,
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    cookie = response.headers.get('Set-Cookie')?.split(';')[0] ?? cookie
    return { status: response.status, body: await response.json() }
  }
  const account = { name, email: `${name}@example.com`, password: 'long enough 1', invite }
  expect((await send('POST', '/api/sign-up', account)).status).toBe(200)
  const agent = async (edits = true) => {
    const { key } = (await send('POST', '/api/keys', { name: 'Agent', edits })).body
    return async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
      const response = await app.request(`/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { status: response.status, body: await response.json() }
    }
  }
  return { send, agent }
}

test('an agent puts a template on a board beside what is there, and one undo takes it away', async () => {
  const ann = await person(start(), 'ann'),
    agent = await ann.agent()
  const { board } = (await agent('POST', '/boards', { title: 'Plan' })).body
  const { ready, kept } = (await agent('GET', '/templates')).body
  expect(ready.length).toBeGreaterThan(10)
  expect(kept).toEqual([])
  const first = await agent('POST', `/boards/${board}/templates`, { revision: 0, template: 'kanban' })
  expect(first.body).toMatchObject({ revision: 1 })
  const dues = (await agent('GET', `/boards/${board}`)).body.frames.flatMap((one: any) => one.card?.due ?? [])
  // The dates in the examples are of this week, not of the day the template was written.
  for (const due of dues) expect(Math.abs(Date.parse(due) - Date.now())).toBeLessThan(15 * 86_400_000)
  expect(dues.length).toBeGreaterThan(0)
  await agent('POST', `/boards/${board}/templates`, { revision: 1, template: 'mind-map' })
  const { frames } = (await agent('GET', `/boards/${board}`)).body
  const [kanban, map] = frames.filter((one: any) => one.parent === null)
  expect(kanban.id).toBe(first.body.made[0])
  expect(map.x).toBeGreaterThanOrEqual(kanban.x + kanban.width + 80)
  await agent('POST', `/boards/${board}/undo`, { change: first.body.change })
  expect((await agent('GET', `/boards/${board}`)).body.frames.map((one: any) => one.id)).toEqual([map.id])
  const missing = await agent('POST', `/boards/${board}/templates`, { revision: 3, template: 'nothing' })
  expect(missing.status).toBe(404)
})

test('people keep frames to use again, on any of their boards, and nobody else sees them', async () => {
  const app = start(),
    ann = await person(app, 'ann'),
    agent = await ann.agent(),
    reader = await ann.agent(false)
  const [from, to] = [
    (await ann.send('POST', '/api/boards', { title: 'From' })).body.id,
    (await ann.send('POST', '/api/boards', { title: 'To' })).body.id,
  ]
  const { made } = (await agent('POST', `/boards/${from}/templates`, { revision: 0, template: 'swimlane' })).body
  const kept = await ann.send('POST', '/api/templates', { board: from, frames: [made[0]], title: 'Our process' })
  expect(kept.status).toBe(200)
  await ann.send('DELETE', `/api/boards/${from}`)
  expect((await agent('GET', '/templates')).body.kept).toMatchObject([{ template: kept.body.id, title: 'Our process' }])
  await agent('POST', `/boards/${to}/templates`, { revision: 0, template: kept.body.id, at: { x: 50, y: 60 } })
  const copy = (await agent('GET', `/boards/${to}`)).body
  expect(copy.connectors).toHaveLength(6)
  expect(copy.frames.length + copy.connectors.length).toBe(made.length)
  expect(copy.frames[0]).toMatchObject({ x: 50, y: 60 })
  expect(made).not.toContain(copy.frames[0].id)

  const { invite } = (await ann.send('POST', `/api/boards/${to}/members`, { email: 'bob@example.com', role: 'viewer' }))
    .body
  const bob = await person(app, 'bob', new URL(invite).searchParams.get('invite') ?? '')
  expect((await bob.send('GET', '/api/templates')).body.templates).toEqual([])
  expect((await bob.send('GET', `/api/templates/${kept.body.id}`)).status).toBe(404)
  expect((await bob.send('DELETE', `/api/templates/${kept.body.id}`)).status).toBe(404)
  // Whoever can see a board can keep a copy of it, but not of a board they cannot open.
  const frames = [copy.frames[0].id]
  expect((await bob.send('POST', '/api/templates', { board: to, frames, title: 'Mine' })).status).toBe(200)
  expect((await bob.send('POST', '/api/templates', { board: from, frames, title: 'Mine' })).status).toBe(404)
  const bobs = await bob.agent()
  const refused = await bobs('POST', `/boards/${to}/templates`, { revision: 1, template: 'swot' })
  expect(refused.status).toBe(403)

  expect((await reader('POST', '/templates', { board: to, frames, title: 'No' })).status).toBe(403)
  expect((await reader('POST', `/templates/${kept.body.id}/delete`, {})).status).toBe(403)
  expect((await agent('POST', `/templates/${kept.body.id}/delete`, {})).status).toBe(200)
  expect((await ann.send('GET', '/api/templates')).body.templates).toEqual([])
})

test('lines that are on no frame can be kept too, and a line between frames only with them', async () => {
  const agent = await (await person(start(), 'ann')).agent()
  const { board } = (await agent('POST', '/boards', { title: 'Plan' })).body
  const edits = [
    { edit: 'connectFrames', id: 'e_free', from: { x: 40, y: 60 }, to: { x: 300, y: 90 }, label: 'free' },
    { edit: 'addFrame', id: 'b_a', x: 0, y: 200, width: 100, height: 60, label: 'A', clip: false },
    { edit: 'connectFrames', id: 'e_half', from: { id: 'b_a' }, to: { x: 500, y: 230 }, label: 'half' },
    { edit: 'addFrame', id: 'b_c', x: 0, y: 400, width: 100, height: 60, label: 'C', clip: false },
    { edit: 'connectFrames', id: 'e_between', from: { id: 'b_a' }, to: { id: 'b_c' }, label: 'between' },
  ]
  expect((await agent('POST', `/boards/${board}/edits`, { revision: 0, says: 'Draw', edits })).status).toBe(200)
  const keep = (frames: string[]) => agent('POST', '/templates', { board, frames, title: 'Kept' })
  const refused = await keep(['e_between'])
  expect(refused.status).toBe(400)
  expect(JSON.stringify(refused.body)).toContain('Choose the frame that the line is attached to as well')

  expect((await keep(['e_half'])).status).toBe(200)

  const { template } = (await keep(['e_free'])).body
  const put = await agent('POST', `/boards/${board}/templates`, { revision: 1, template })
  expect(put.body.made).toHaveLength(1)
  const { connectors } = (await agent('GET', `/boards/${board}`)).body,
    copy = connectors.find((one: any) => one.id === put.body.made[0])
  expect(copy).toMatchObject({ label: 'free' })
  // Beside the loose end at 500, and not only beside the frame.
  expect(copy.from.x).toBeGreaterThan(560)

  const both = (await keep(['b_a'])).body.template
  const second = await agent('POST', `/boards/${board}/templates`, { revision: 2, template: both })
  expect(second.body.made).toHaveLength(2)
})

test('a database from before there were templates opens and can keep them', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-templates-')),
    file = join(folder, 'old.db')
  start(file)
  closing.pop()?.()
  const old = new DatabaseSync(file)
  old.exec('DROP TABLE seen_comments; DROP TABLE previews; DROP TABLE versions; DROP TABLE filed; DROP TABLE folders;')
  old.exec('DROP TABLE drafts; DROP TABLE rounds; DROP TABLE templates; PRAGMA user_version = 2')
  old.close()
  const ann = await person(start(file), 'ann')
  expect((await ann.send('GET', '/api/templates')).body).toEqual({ templates: [] })
  closing.push(() => rmSync(folder, { recursive: true }))
})
