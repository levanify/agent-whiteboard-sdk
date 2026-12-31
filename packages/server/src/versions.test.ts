import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test } from 'vitest'
import { crew, type Reply, type Said, said } from './crew.ts'
import { opened } from './opened.testing.ts'

const origin = 'http://localhost:4400'
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
type App = Awaited<ReturnType<typeof opened>>['app']
const staff = crew(origin)
async function start(database?: string): Promise<App> {
  const whiteboard = await opened({ database, origin, people: staff.people })
  closing.push(whiteboard.close)
  return whiteboard.app
}
type Send = (method: string, path: string, body?: unknown) => Promise<Reply>
function caller(app: App, headers: Record<string, string>): Send {
  return async (method, path, body) => {
    const response = await app.request(path, {
      method,
      headers: { ...headers, Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
}
type Someone = Send & { readonly who: ReturnType<typeof staff.join> }
function person(app: App, name: string): Someone {
  const who = staff.join(name)
  return Object.assign(caller(app, { Cookie: who.cookie }), { who })
}
function agentOf(app: App, { who }: Someone, name = 'Claude', edits = true): Send {
  const key = staff.people.allow(who.id, { name, scopes: edits ? ['read', 'write'] : ['read'] })
  return caller(app, { Authorization: `Bearer ${key}` })
}
const box = (id: string, label: string, x = 0) => ({
  edit: 'addFrame',
  id: `b_${id}`,
  x,
  y: 0,
  width: 200,
  height: 100,
  label,
  clip: true,
})
/** Ann's board. Her agent has made two changes to it. */
async function drawn(app: App) {
  const ann = person(app, 'ann'),
    agent = agentOf(app, ann)
  const board: string = (await ann('POST', '/api/boards', { title: 'Plan' })).body.id
  const edit = async (revision: number, says: string, ...edits: unknown[]) => {
    const reply = await agent('POST', `/v1/boards/${board}/edits`, { revision, says, edits })
    expect(reply.body).toMatchObject({ revision: revision + 1 })
    return reply.body.change as string
  }
  await edit(0, 'Draw the basket', box('1', 'Basket'))
  await edit(1, 'Add payment', box('2', 'Payment gateway', 300), { edit: 'renameFrame', id: 'b_1', label: 'Cart' })
  const labels = async (send = ann, at?: number) => {
    const path = at === undefined ? `/api/boards/${board}` : `/api/boards/${board}/versions/${at}`
    return JSON.parse((await send('GET', path)).body.snapshot).frames.map((frame: Said) => frame.label)
  }
  const share = async (name: string, role: string, to = board) => {
    const other = person(app, name)
    expect(await staff.share(app, ann.who.cookie, to, other.who, role)).toBe(200)
    return other
  }
  /** Somebody who was never given this board. */
  const stranger = () => person(app, 'eve')
  return { ann, agent, board, edit, labels, share, stranger }
}

test('an old version can be seen, named and compared, and restoring it can be undone', async () => {
  const app = await start(),
    { ann, board, labels } = await drawn(app)
  const path = `/api/boards/${board}`
  expect(await labels(ann, 1)).toEqual(['Basket'])
  expect((await ann('PUT', `${path}/versions/1`, { name: 'First draft' })).status).toBe(200)
  const restored = await ann('POST', `${path}/restore`, { revision: 1, changeId: 'restore-1' })
  expect(restored.status).toBe(200)
  expect(await labels()).toEqual(['Basket'])

  const { changes } = (await ann('GET', `${path}/history`)).body
  expect(changes.map((change: Said) => [change.revision, change.byName])).toEqual([
    [3, 'ann'],
    [2, 'Claude for ann'],
    [1, 'Claude for ann'],
  ])
  expect((await ann('GET', `${path}/versions`)).body.versions).toMatchObject([{ revision: 1, name: 'First draft' }])

  const undone = { undoes: restored.body.change.id, connection: 'c_1', changeId: 'undo-restore' }
  expect((await ann('POST', `${path}/undo`, undone)).status).toBe(200)
  expect(await labels()).toEqual(['Cart', 'Payment gateway'])
})

test('a viewer looks at versions and copies them, but neither names nor restores one', async () => {
  const app = await start(),
    { board, labels, share } = await drawn(app)
  const vic = await share('vic', 'viewer'),
    path = `/api/boards/${board}`
  expect(await labels(vic, 1)).toEqual(['Basket'])
  expect((await vic('GET', `${path}/versions`)).status).toBe(200)
  expect((await vic('PUT', `${path}/versions/1`, { name: 'Mine' })).status).toBe(403)
  expect((await vic('POST', `${path}/restore`, { revision: 1, changeId: 'restore-1' })).status).toBe(403)
  expect((await vic('PATCH', path, { title: 'Mine' })).status).toBe(403)
  expect((await vic('POST', `${path}/duplicate`, { title: 'My copy', revision: 1 })).status).toBe(200)
  expect(await labels()).toEqual(['Cart', 'Payment gateway'])
})

test('asking twice for the same restore changes the board once', async () => {
  const app = await start(),
    { ann, board } = await drawn(app)
  const asked = { revision: 1, changeId: 'restore-1' }
  const first = await ann('POST', `/api/boards/${board}/restore`, asked),
    second = await ann('POST', `/api/boards/${board}/restore`, asked)
  expect(second.body).toEqual(first.body)
})

test('history can be read for one agent', async () => {
  const app = await start(),
    { ann, board } = await drawn(app)
  await ann('POST', `/api/boards/${board}/restore`, { revision: 1, changeId: 'restore-1' })
  const { authors } = (await ann('GET', `/api/boards/${board}/versions`)).body
  expect(authors).toMatchObject([
    { byName: 'Claude for ann', isAgent: true, changes: 2 },
    { byName: 'ann', isAgent: false, changes: 1 },
  ])
  const asked = new URLSearchParams({ by: authors[0].by, byName: authors[0].byName })
  const { changes } = (await ann('GET', `/api/boards/${board}/history?${asked}`)).body
  expect(changes.map((change: Said) => change.says)).toEqual(['Add payment', 'Draw the basket'])
})

test('an agent restores only what it has seen, and a read-only one not at all', async () => {
  const app = await start(),
    { ann, agent, board, edit, labels } = await drawn(app)
  const path = `/v1/boards/${board}`
  const reader = agentOf(app, ann, 'Reader', false)
  expect((await reader('GET', `${path}/differences?from=1&to=2`)).body.changes.map((one: Said) => one.says)).toEqual([
    'Changed the text “Basket” to “Cart”',
    'Added “Payment gateway”',
  ])
  expect((await reader('POST', `${path}/restore`, { version: 1, revision: 2 })).status).toBe(403)
  expect((await reader('POST', `${path}/versions`, { name: 'Mine' })).status).toBe(403)

  await edit(2, 'Meanwhile', box('3', 'New', 600))
  expect((await agent('POST', `${path}/restore`, { version: 1, revision: 2 })).status).toBe(409)
  expect((await agent('POST', `${path}/versions`, { name: 'Before the cleanup' })).body.version).toBe(3)
  expect((await agent('POST', `${path}/restore`, { version: 1, revision: 3 })).body.revision).toBe(4)
  expect(await labels()).toEqual(['Basket'])
  expect((await agent('GET', `${path}/versions`)).body).toMatchObject({
    revision: 4,
    versions: [{ revision: 3, name: 'Before the cleanup', byName: 'Claude for ann' }],
  })
})

test('a new board can start from an old version', async () => {
  const app = await start(),
    { ann, agent, board } = await drawn(app)
  const { id } = (await ann('POST', `/api/boards/${board}/duplicate`, { title: 'Again', revision: 1 })).body
  expect(JSON.parse((await ann('GET', `/api/boards/${id}`)).body.snapshot).frames).toMatchObject([{ label: 'Basket' }])
  const copy = await agent('POST', `/v1/boards/${board}/duplicate`, { title: 'Now' })
  expect(copy.body.revision).toBe(0)
  const all = (await ann('GET', '/api/boards')).body.boards
  expect(all.map((one: Said) => [one.title, one.role]).toSorted()).toEqual([
    ['Again', 'owner'],
    ['Now', 'owner'],
    ['Plan', 'owner'],
  ])
})

test('search finds what is written on the boards a person can open, and nothing of others', async () => {
  const app = await start(),
    { ann, agent, board, edit, stranger } = await drawn(app)
  const eve = stranger()
  expect((await ann('GET', '/api/search?text=GATEWAY')).body.found).toEqual([{ id: board, found: 'Payment gateway' }])
  expect((await ann('GET', '/api/search?text=plan%20gateway')).body.found).toHaveLength(1)
  expect((await eve('GET', '/api/search?text=gateway')).body.found).toEqual([])
  expect((await eve('GET', `/api/boards/${board}/preview.svg`)).status).toBe(404)
  await edit(2, 'Rename', { edit: 'renameFrame', id: 'b_2', label: 'Card' })
  expect((await agent('GET', '/v1/boards?text=gateway')).body.boards).toEqual([])
  expect((await agent('GET', '/v1/boards?text=card')).body.boards).toMatchObject([{ id: board, found: 'Card' }])
})

test('stars and folders belong to one person and open nothing', async () => {
  const app = await start(),
    { ann, board, stranger } = await drawn(app)
  const eve = stranger()
  const { id } = (await ann('POST', '/api/folders', { name: 'Work' })).body
  await ann('PUT', `/api/boards/${board}/filed`, { folder: id })
  await ann('PUT', `/api/boards/${board}/filed`, { starred: true })
  expect((await ann('GET', '/api/boards')).body.boards).toMatchObject([{ starred: true, folder: id }])

  expect((await eve('PUT', `/api/boards/${board}/filed`, { starred: true })).status).toBe(404)
  expect((await eve('PATCH', `/api/folders/${id}`, { name: 'Mine' })).status).toBe(404)
  const own = (await eve('POST', '/api/boards', { title: 'Hers' })).body.id
  expect((await eve('PUT', `/api/boards/${own}/filed`, { folder: id })).status).toBe(404)
  expect((await eve('GET', '/api/boards')).body).toMatchObject({ boards: [{ starred: false }], folders: [] })

  await ann('DELETE', `/api/folders/${id}`)
  expect((await ann('GET', '/api/boards')).body.boards).toMatchObject([{ starred: true, folder: null }])
})

test('only a board in the trash can be deleted forever, by its owner and never by an agent', async () => {
  const app = await start(),
    { ann, agent, board, stranger } = await drawn(app)
  const eve = stranger()
  await ann('PUT', `/api/boards/${board}/versions/1`, { name: 'First' })
  expect((await ann('DELETE', `/api/trash/${board}`)).status).toBe(404)
  await ann('DELETE', `/api/boards/${board}`)
  expect((await eve('DELETE', `/api/trash/${board}`)).status).toBe(404)
  expect((await agent('DELETE', `/api/trash/${board}`)).status).toBe(401)
  expect((await ann('GET', '/api/boards')).body.deleted).toMatchObject([{ id: board }])

  expect((await ann('DELETE', `/api/trash/${board}`)).status).toBe(200)
  expect((await ann('GET', '/api/boards')).body).toMatchObject({ boards: [], deleted: [] })
  expect((await ann('POST', `/api/boards/${board}/bring-back`)).status).toBe(404)
})

test('a database from before Agent Access is refused, and stays as it is', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'whiteboard-'))
  closing.push(() => rmSync(directory, { recursive: true }))
  const file = join(directory, 'old.db'),
    old = new DatabaseSync(file)
  old.exec('CREATE TABLE people (id TEXT PRIMARY KEY) STRICT; PRAGMA user_version = 6')
  old.close()
  await expect(start(file)).rejects.toThrow('from before version 0.3')
  const same = new DatabaseSync(file)
  expect(same.prepare('SELECT name FROM sqlite_schema WHERE type = ?').all('table')).toMatchObject([{ name: 'people' }])
  same.close()
})
