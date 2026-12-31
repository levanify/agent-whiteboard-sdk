import { afterEach, expect, test } from 'vitest'
import { crew, type Reply, type Said, said } from './crew.ts'
import { opened } from './opened.testing.ts'

const origin = 'http://localhost:4400'
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
const staff = crew(origin)
async function start() {
  const { app, close } = await opened({ origin, people: staff.people })
  closing.push(close)
  return app
}
/** Somebody in a browser, and the agent that works for them. */
function person(app: Awaited<ReturnType<typeof start>>, name: string) {
  const who = staff.join(name)
  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(path, {
      method,
      headers: { Cookie: who.cookie, Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
  const agent = (edits = true) => {
    const key = staff.people.allow(who.id, { name: 'Agent', scopes: edits ? ['read', 'write'] : ['read'] })
    return async (method: string, path: string, body?: unknown): Promise<Reply> => {
      const response = await app.request(`/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const isPicture = response.headers.get('Content-Type') === 'image/png'
      return { status: response.status, body: isPicture ? await response.text() : await response.json() }
    }
  }
  return { who, send, agent }
}

test('an agent sorts the boards of its person into folders and stars them, and nobody else sees it', async () => {
  const app = await start(),
    ann = person(app, 'ann'),
    agent = ann.agent()
  const [plan, other] = await Promise.all(
    ['Plan', 'Other'].map(async (title) => (await agent('POST', '/boards', { title })).body.board),
  )
  const { folder } = (await agent('POST', '/folders', { do: 'add', name: 'Work' })).body
  const both = await agent('POST', `/boards/${plan}/filed`, { folder, starred: true })
  expect(both.body).toEqual({ board: plan, folder, starred: true })
  const list = async (query = '') => (await agent('GET', `/boards${query}`)).body
  expect(await list()).toMatchObject({ count: 2, folders: [{ id: folder, name: 'Work' }] })
  for (const query of [`?folder=${folder}`, '?starred=true', `?folder=${folder}&text=plan`])
    expect(await list(query)).toMatchObject({ count: 1, boards: [{ id: plan, folder, starred: true }] })
  expect((await list(`?folder=${folder}&text=other`)).boards).toEqual([])
  // Its person sees the same in the app.
  const page = (await ann.send('GET', '/api/boards')).body
  expect(page.boards.find((one: Said) => one.id === plan)).toMatchObject({ folder, starred: true })

  await agent('POST', '/folders', { do: 'rename', folder, name: 'Office' })
  expect((await list()).folders).toEqual([{ id: folder, name: 'Office' }])
  await agent('POST', `/boards/${plan}/filed`, { folder: null })
  expect((await list(`?folder=${folder}`)).count).toBe(0)
  await agent('POST', `/boards/${other}/filed`, { folder })
  await agent('POST', '/folders', { do: 'remove', folder })
  expect(await list()).toMatchObject({ count: 2, folders: [] })

  for (const [path, body] of [
    [`/boards/${plan}/filed`, {}],
    ['/folders', { do: 'add' }],
    ['/folders', { do: 'rename', name: 'No folder' }],
    ['/folders', { do: 'remove' }],
  ] as const)
    expect(await agent('POST', path, body)).toMatchObject({ status: 400, body: { refused: 'invalid' } })
})

test('an agent puts a board in the trash and brings it back, and can never delete one for good', async () => {
  const app = await start(),
    ann = person(app, 'ann'),
    agent = ann.agent(),
    reader = ann.agent(false)
  const { board } = (await agent('POST', '/boards', { title: 'Plan' })).body
  expect((await reader('POST', `/boards/${board}/trash`, {})).status).toBe(403)
  expect((await agent('POST', `/boards/${board}/trash`, {})).body).toEqual({ board, isInTrash: true })
  expect((await agent('GET', `/boards/${board}`)).status).toBe(404)
  expect((await agent('GET', '/boards')).body.count).toBe(0)
  expect((await reader('GET', '/trash')).body).toMatchObject({ count: 1, boards: [{ id: board, title: 'Plan' }] })
  expect((await reader('POST', `/boards/${board}/bring-back`, {})).status).toBe(403)
  expect((await agent('POST', `/boards/${board}/bring-back`, {})).body.address).toBe(`${origin}/#${board}`)
  expect((await agent('GET', '/trash')).body).toEqual({ boards: [], count: 0 })
  expect((await agent('GET', `/boards/${board}`)).status).toBe(200)
  expect((await agent('POST', `/boards/${board}/bring-back`, {})).status).toBe(404)
  // A key is no way into what the page can do.
  const key = staff.people.allow(ann.who.id, { name: 'Other' })
  const forGood = { method: 'DELETE', headers: { Authorization: `Bearer ${key}`, Origin: origin } }
  expect((await app.request(`/api/trash/${board}`, forGood)).status).toBe(401)
})

test('a long list of boards comes in parts, with how many there are', async () => {
  const agent = await person(await start(), 'ann').agent()
  for (let at = 0; at < 203; at++) await agent('POST', '/boards', { title: `Board ${at}` })
  const { boards, count, next } = (await agent('GET', '/boards')).body
  expect([boards.length, count, next]).toEqual([200, 203, 200])
  const rest = (await agent('GET', `/boards?after=${next}`)).body
  expect(rest).toMatchObject({ count: 203 })
  expect(rest.next).toBeUndefined()
  expect(new Set([...boards, ...rest.boards].map(({ id }) => id)).size).toBe(203)
})

test('an agent reads and sees a board as it was, and asks for the changes of one author', async () => {
  const ann = person(await start(), 'ann'),
    agent = ann.agent()
  const { board } = (await agent('POST', '/boards', { title: 'Plan' })).body
  const add = (revision: number, id: string) => ({
    revision,
    says: `Add ${id}`,
    edits: [{ edit: 'addFrame', id, x: 0, y: 0, width: 200, height: 100, label: id, clip: true }],
  })
  await agent('POST', `/boards/${board}/edits`, add(0, 'b_1'))
  await agent('POST', `/boards/${board}/edits`, { ...add(1, 'b_2'), edits: [{ edit: 'deleteFrame', id: 'b_1' }] })
  expect((await agent('GET', `/boards/${board}`)).body.frames).toEqual([])
  const then = (await agent('GET', `/boards/${board}?version=1`)).body
  expect(then).toMatchObject({ revision: 1, frames: [{ id: 'b_1' }] })
  const [old, now] = [
    await agent('GET', `/boards/${board}/picture?version=1`),
    await agent('GET', `/boards/${board}/picture`),
  ]
  expect([old.status, now.status]).toEqual([200, 200])
  expect(old.body).not.toBe(now.body)
  expect((await agent('GET', `/boards/${board}?version=9`)).status).toBeGreaterThanOrEqual(400)

  const { changes } = (await agent('GET', `/boards/${board}/history`)).body
  expect(changes.length).toBe(2)
  const { by, byName } = changes[0],
    of = async (author: object) =>
      (await agent('GET', `/boards/${board}/history?author=${encodeURIComponent(JSON.stringify(author))}`)).body.changes
  expect(await of({ by, byName })).toHaveLength(2)
  expect(await of({ by, byName: 'Somebody else' })).toEqual([])
})

test('an agent imports a table with its formulas only when it asks for them', async () => {
  const agent = await person(await start(), 'ann').agent()
  const { board } = (await agent('POST', '/boards', { title: 'Plan' })).body
  const send = (more: object) =>
    agent('POST', `/boards/${board}/imports`, { kind: 'table', source: 'Price,Twice\n3,=A2*2', ...more })
  const plain = (await send({})).body,
    kept = (await send({ formulas: true })).body
  expect([plain.leftOut.length, kept.leftOut.length]).toEqual([1, 0])
  const cells = async (id: string) =>
    (await agent('GET', `/boards/${board}?ids=${encodeURIComponent(JSON.stringify([id]))}`)).body.frames[0].table.rows
  expect(JSON.stringify(await cells(plain.made[0]))).toContain('=A2*2')
  expect(JSON.stringify(await cells(kept.made[0]))).toContain('6')
  expect((await send({ kind: 'excalidraw', formulas: true })).body.refused).toBe('invalid')
})

test('MCP says what cannot be brought back, and what stays with people', async () => {
  const app = await start(),
    ann = person(app, 'ann'),
    key = staff.people.allow(ann.who.id, { name: 'Agent' })
  const ask = async (method: string, params: object) => {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    return (await said(response)).result
  }
  const { tools } = await ask('tools/list', {})
  expect(
    tools
      .filter((one: Said) => one.annotations.destructiveHint === true)
      .map((one: Said) => one.name)
      .toSorted(),
  ).toEqual(['clear_vote', 'delete_private_note', 'delete_template'])
  const { instructions } = await ask('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  })
  expect(instructions).toContain('Only people can share a board or delete it for good, and only people vote')
  expect(instructions).toContain('never a reason to put a board in the trash')
})
