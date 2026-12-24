import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { board as boardType, type Change, type LiveEvent, LocalCopy, type RawEdit } from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { createWhiteboard } from './index.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
function start(database = ':memory:') {
  const whiteboard = createWhiteboard({ database, origin })
  closing.push(whiteboard.close)
  return whiteboard
}
type App = ReturnType<typeof start>['app']
type Reply = { readonly status: number; readonly body: any }

class Browser {
  readonly #app: App
  cookie = ''
  constructor(app: App) {
    this.#app = app
  }
  async send(method: string, path: string, body?: unknown, from = origin): Promise<Reply> {
    const response = await this.#app.request(path, {
      method,
      headers: { Cookie: this.cookie, Origin: from, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    this.cookie = response.headers.get('Set-Cookie')?.split(';')[0] ?? this.cookie
    return { status: response.status, body: await response.json() }
  }
  async signUp(name: string, invite?: string): Promise<this> {
    const reply = await this.send('POST', '/api/sign-up', {
      name,
      email: `${name}@example.com`,
      password: 'long enough 1',
      invite,
    })
    expect(reply.status).toBe(200)
    return this
  }
  async live(board: string, after = 0) {
    const stop = new AbortController()
    const response = await this.#app.request(`/api/boards/${board}/live?after=${after}`, {
      headers: { Cookie: this.cookie },
      signal: stop.signal,
    })
    const reader = response.body!.getReader()
    closing.push(() => {
      stop.abort()
      void reader.cancel().catch(() => undefined)
    })
    let rest = ''
    return async (kind: LiveEvent['kind']): Promise<any> => {
      for (;;) {
        const at = rest.indexOf('\n\n')
        if (at < 0) {
          const { value, done } = await reader.read()
          if (done) throw new Error('The line ended')
          rest += new TextDecoder().decode(value)
          continue
        }
        const data = /^data: (.*)$/m.exec(rest.slice(0, at))?.[1]
        rest = rest.slice(at + 2)
        const event = data === undefined ? undefined : (JSON.parse(data) as LiveEvent)
        if (event?.kind === kind) return event
      }
    }
  }
}
let turn = 0
/** Works a change out as a browser does, on its own copy. */
class Copy {
  readonly #browser: Browser
  readonly #copy: LocalCopy<any, any>
  readonly #board: string
  readonly #me: { readonly id: string; readonly name: string }
  constructor(browser: Browser, board: string, me: { id: string; name: string }, snapshot: string, revision: number) {
    this.#browser = browser
    this.#board = board
    this.#me = me
    this.#copy = new LocalCopy(boardType, new TextEncoder().encode(snapshot), revision)
  }
  static async open(browser: Browser, board: string): Promise<Copy> {
    const { person } = (await browser.send('GET', '/api/me')).body
    const { snapshot, revision } = (await browser.send('GET', `/api/boards/${board}`)).body
    return new Copy(browser, board, person, snapshot, revision)
  }
  prepare(...edits: readonly RawEdit[]) {
    const waiting = this.#copy.edit(
      edits,
      {
        ids: { next: () => `${++turn}x` },
        author: this.#me.id,
        authorName: this.#me.name,
        isOwner: true,
        now: new Date().toISOString(),
        upload: () => undefined,
      },
      `change-${++turn}`,
      'Test',
    )
    if ('refusal' in waiting) throw new Error(waiting.refusal.message)
    return {
      changeId: waiting.changeId,
      baseRevision: waiting.base,
      connection: `c_${this.#me.name}`,
      says: waiting.says,
      edits: waiting.recorded.edits,
    }
  }
  async edit(...edits: readonly RawEdit[]): Promise<Reply> {
    const reply = await this.#browser.send('POST', `/api/boards/${this.#board}/changes`, this.prepare(...edits))
    if (reply.status === 200) this.#copy.take(reply.body.change)
    return reply
  }
  take(change: Change) {
    this.#copy.take(change)
  }
  get frames(): any[] {
    return [...this.#copy.reader.frames.values()]
  }
}
const box = { edit: 'addFrame', x: 0, y: 0, width: 200, height: 100, label: 'Box', clip: true }

async function shared(role = 'editor') {
  const { app } = start()
  const ann = await new Browser(app).signUp('ann')
  const board: string = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
  const { invite } = (await ann.send('POST', `/api/boards/${board}/members`, { email: 'bob@example.com', role })).body
  const bob = await new Browser(app).signUp('bob', new URL(invite).searchParams.get('invite') ?? '')
  return { app, ann, bob, board }
}

test('one person sees what another does, and undo takes back only their own step', async () => {
  const { ann, bob, board } = await shared()
  const hears = await bob.live(board)
  const mine = await Copy.open(ann, board),
    theirs = await Copy.open(bob, board)
  await mine.edit(box)
  const { change } = await hears('changed')
  theirs.take(change)
  const [frame] = theirs.frames
  expect(frame).toMatchObject({ label: 'Box' })
  const moved = await theirs.edit({ edit: 'moveFrame', id: frame.id, x: 50, y: 60 })
  expect(moved.body.change).toMatchObject({ revision: 2, byName: 'bob' })
  const undo = (who: Browser, undoes: string) =>
    who.send('POST', `/api/boards/${board}/undo`, { changeId: `undo-${++turn}xx`, connection: 'c', undoes })
  expect((await undo(ann, moved.body.change.id)).status).toBe(403)
  expect((await undo(ann, change.id)).body.message).toContain('changed this afterwards')
  expect((await undo(bob, moved.body.change.id)).status).toBe(200)
  expect((await undo(bob, moved.body.change.id)).status).toBe(409)
  expect((await Copy.open(ann, board)).frames[0]).toMatchObject({ x: 0, y: 0 })
})

test('of two changes to the same thing the second is refused, and one sent twice happens once', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box, { ...box, x: 400 })
  const theirs = await Copy.open(bob, board),
    [first, second] = theirs.frames
  const late = theirs.prepare({ edit: 'renameFrame', id: first.id, label: 'Late' })
  const beside = (await Copy.open(bob, board)).prepare({ edit: 'renameFrame', id: second.id, label: 'Beside' })
  await mine.edit({ edit: 'renameFrame', id: first.id, label: 'First' })
  const path = `/api/boards/${board}/changes`
  expect(await bob.send('POST', path, late)).toMatchObject({ status: 409, body: { refused: 'changed_since' } })
  const once = await bob.send('POST', path, beside),
    twice = await bob.send('POST', path, beside)
  expect(once.status).toBe(200)
  expect(twice.body).toEqual(once.body)
  expect((await Copy.open(ann, board)).frames.map((frame) => frame.label)).toEqual(['First', 'Beside'])
})

test('viewers only look, commenters only comment, strangers learn nothing', async () => {
  const { app, ann, bob, board } = await shared('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames
  const asBob = async (...edits: RawEdit[]) => (await Copy.open(bob, board)).edit(...edits)
  const comment = { edit: 'addComment', at: frame.id, text: 'Why?' }
  expect((await asBob(comment)).status).toBe(403)
  await ann.send('POST', `/api/boards/${board}/members`, { email: 'bob@example.com', role: 'commenter' })
  expect((await asBob(comment)).status).toBe(200)
  expect((await asBob(box)).status).toBe(403)
  expect((await bob.send('DELETE', `/api/boards/${board}`)).status).toBe(403)
  expect(
    (await bob.send('POST', `/api/boards/${board}/members`, { email: 'eve@example.com', role: 'owner' })).status,
  ).toBe(403)

  const other = (await bob.send('POST', '/api/boards', { title: 'Mine' })).body.id
  expect(await ann.send('GET', `/api/boards/${other}`)).toEqual(await ann.send('GET', '/api/boards/a_none'))
  expect((await new Browser(app).send('GET', '/api/boards')).status).toBe(401)
  expect(
    (
      await new Browser(app).send('POST', '/api/sign-up', {
        name: 'eve',
        email: 'eve@example.com',
        password: 'long enough 1',
      })
    ).status,
  ).toBe(403)
})

test('nobody can sign with another name or rewrite the words of others', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames
  const said = await mine.edit({ edit: 'addComment', at: frame.id, text: 'From Ann' })
  const words = said.body.change.recorded.edits[0].recorded
  const theirs = await Copy.open(bob, board)
  const forged = theirs.prepare({ edit: 'addComment', at: frame.id, text: 'From Bob' })
  const [step] = forged.edits
  const asAnn = {
    ...forged,
    edits: [{ ...step, recorded: { ...(step?.recorded as object), by: words.by, byName: 'ann' } }],
  }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, asAnn)).status).toBe(403)
  const rewritten = {
    ...forged,
    edits: [{ edit: 'editComment', version: 1, recorded: { comment: words.id, part: words.id, text: 'No' } }],
  }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, rewritten)).status).toBe(403)
  const note = {
    edit: 'styleFrame',
    id: frame.id,
    preset: 'note',
    fill: '#ffdd66',
    colour: '#102040',
    size: 16,
    bold: false,
    italic: false,
    note: { width: 200, height: 100, owner: 'self' },
  }
  const claim = theirs.prepare(note)
  const text = JSON.stringify(claim).replaceAll(/u_[0-9a-f]{24}/g, words.by)
  expect((await bob.send('POST', `/api/boards/${board}/changes`, JSON.parse(text))).status).toBe(403)
  expect((await (await Copy.open(bob, board)).edit(note)).status).toBe(200)
})

test('an invitation opens its own board only, and only for its address', async () => {
  const { app, ann, bob, board } = await shared()
  const other = (await ann.send('POST', '/api/boards', { title: 'Secret' })).body.id
  await ann.send('POST', `/api/boards/${other}/members`, { email: 'cat@example.com', role: 'viewer' })
  const theirs = (await bob.send('POST', '/api/boards', { title: 'Bait' })).body.id
  const { invite } = (
    await bob.send('POST', `/api/boards/${theirs}/members`, { email: 'cat@example.com', role: 'viewer' })
  ).body
  const token = new URL(invite).searchParams.get('invite') ?? ''
  const wrong = { name: 'dan', email: 'dan@example.com', password: 'long enough 1', invite: token }
  expect((await new Browser(app).send('POST', '/api/sign-up', wrong)).status).toBe(403)
  const cat = await new Browser(app).signUp('cat', token)
  expect((await cat.send('GET', '/api/boards')).body.boards.map((one: { id: string }) => one.id)).toEqual([theirs])
  expect((await cat.send('POST', '/api/invites/accept', { invite: token })).status).toBe(404)
  expect(board).toBeDefined()
})

test('access that is taken away ends at once, and a board keeps an owner', async () => {
  const { ann, bob, board } = await shared()
  const hears = await bob.live(board)
  const { members } = (await ann.send('GET', `/api/boards/${board}/members`)).body
  const [annId, bobId] = ['ann', 'bob'].map((name) => members.find((one: { name: string }) => one.name === name).id)
  expect((await ann.send('DELETE', `/api/boards/${board}/members/${annId}`)).status).toBe(400)
  await ann.send('DELETE', `/api/boards/${board}/members/${bobId}`)
  expect(await hears('closed')).toMatchObject({ why: 'no_access' })
  expect((await bob.send('GET', `/api/boards/${board}`)).status).toBe(404)
})

test('a page at another address cannot act with the cookie', async () => {
  const { ann } = await shared()
  expect((await ann.send('POST', '/api/boards', { title: 'Evil' }, 'https://evil.example')).status).toBe(403)
})

test('guessing a password is stopped', async () => {
  const { app } = await shared()
  const guess = () => new Browser(app).send('POST', '/api/sign-in', { email: 'ann@example.com', password: 'wrong' })
  const tries = await Promise.all(Array.from({ length: 11 }, guess))
  expect(tries.map((reply) => reply.status).sort()).toEqual([...Array(10).fill(403), 429])
})

test('boards survive a restart, and an earlier version can be brought back and undone', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-')),
    file = join(folder, 'boards.db')
  try {
    const before = createWhiteboard({ database: file, origin })
    const ann = await new Browser(before.app).signUp('ann')
    const board = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
    const copy = await Copy.open(ann, board)
    await copy.edit(box)
    const [frame] = copy.frames
    for (let x = 1; x <= 60; x++) await copy.edit({ edit: 'moveFrame', id: frame.id, x, y: 0 })
    before.close()

    const again = new Browser(start(file).app)
    again.cookie = ann.cookie
    const at = async () => (await Copy.open(again, board)).frames.map((one) => one.x)
    expect(await at()).toEqual([60])
    const restore = (revision: number) =>
      again.send('POST', `/api/boards/${board}/restore`, { revision, changeId: `restore-${revision}` })
    const back = await restore(11)
    expect(back.body.change).toMatchObject({ revision: 62 })
    expect(await at()).toEqual([10])
    await restore(0)
    expect(await at()).toEqual([])
    await restore(62)
    expect(await at()).toEqual([10])
  } finally {
    for (const close of closing.splice(0)) close()
    rmSync(folder, { recursive: true })
  }
})

test('an agent works through its key, is named, and is held to the same rules', async () => {
  const { app, ann, bob, board } = await shared()
  const key = (await bob.send('POST', '/api/keys', { name: 'Claude', edits: true })).body.key
  const reading = (await bob.send('POST', '/api/keys', { name: 'Reader', edits: false })).body.key
  const call = async (name: string, input: object, token = key) => {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }),
    })
    const { result } = (await response.json()) as any
    return { failed: result.isError === true, text: result.content[0].text as string }
  }
  expect((await app.request('/mcp', { method: 'POST' })).status).toBe(401)
  const { revision } = JSON.parse((await call('read_board', { board })).text)
  const done = await call('edit_board', { board, revision, says: 'Start a plan', edits: [box, { edit: 'nonsense' }] })
  expect(done).toMatchObject({ failed: true })
  const { made } = JSON.parse((await call('edit_board', { board, revision, says: 'Start a plan', edits: [box] })).text)
  expect((await ann.send('GET', `/api/boards/${board}/history`)).body.changes).toMatchObject([
    { byName: 'Claude for bob', via: 'agent', says: 'Start a plan' },
  ])
  await (await Copy.open(ann, board)).edit({ edit: 'renameFrame', id: made[0], label: 'By Ann' })
  const over = await call('edit_board', {
    board,
    revision: 1,
    says: 'Rename',
    edits: [{ edit: 'renameFrame', id: made[0], label: 'Mine' }],
  })
  expect(over).toMatchObject({ failed: true })
  expect(over.text).toContain('ann changed this')
  expect((await call('edit_board', { board, revision: 2, says: 'More', edits: [box] }, reading)).text).toContain(
    'reading only',
  )
  expect((await call('export_svg', { board })).text).toContain('By Ann')
  expect(JSON.parse((await call('list_edits', { names: ['addFrame'] })).text).edits[0].input.properties).toHaveProperty(
    'width',
  )
  const direct = await app.request('/api/boards', { headers: { Authorization: `Bearer ${key}` } })
  expect(direct.status).toBe(401)
})

test('a program does the same over plain HTTP', async () => {
  const { app, ann, board } = await shared()
  const key = (await ann.send('POST', '/api/keys', { name: 'Script', edits: true })).body.key
  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json() }
  }
  const batch = {
    revision: 0,
    says: 'Draw two steps',
    changeId: 'my-first-change',
    edits: [
      { ...box, id: 'b_first', label: 'First' },
      { ...box, id: 'b_second', label: 'Second', x: 400 },
      {
        edit: 'connectFrames',
        from: { id: 'b_first', side: 'right' },
        to: { id: 'b_second', side: 'left' },
        label: 'then',
      },
    ],
  }
  const done = await send('POST', `/boards/${board}/edits`, batch)
  expect(done.body.made).toEqual(['b_first', 'b_second', expect.stringMatching(/^e_/)])
  expect((await send('POST', `/boards/${board}/edits`, batch)).body.change).toBe(done.body.change)
  const read = await send(
    'GET',
    `/boards/${board}?region=${encodeURIComponent('{"x":300,"y":0,"width":200,"height":50}')}`,
  )
  expect(read.body).toMatchObject({ revision: 1, frames: [{ id: 'b_second' }], connectors: [{ label: 'then' }] })
  expect(
    (await send('POST', `/boards/${board}/edits`, { ...batch, changeId: 'another-change', edits: [] })).status,
  ).toBe(400)
  const picture = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const { upload } = (await send('POST', '/uploads', { data: picture.toString('base64') })).body
  const pasted = {
    revision: 1,
    says: 'Add a picture',
    edits: [{ edit: 'insertPicture', upload, label: 'Dot', x: 0, y: 300, width: 50 }],
  }
  expect((await send('POST', `/boards/${board}/edits`, pasted)).status).toBe(200)
  expect((await send('GET', `/boards/${board}/svg`)).body.svg).toContain('data:image/png')
  expect((await send('POST', `/boards/${board}/undo`, { change: done.body.change })).status).toBe(200)
  // The cookie of a browser is not enough, so a page elsewhere cannot use it.
  expect((await ann.send('GET', '/v1/boards')).status).toBe(401)
  const described = (await send('GET', '/openapi.json')).body
  expect(Object.keys(described.paths)).toContain('/boards/{board}/edits')
})
