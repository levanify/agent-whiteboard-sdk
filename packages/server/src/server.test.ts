import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { board as boardType, type Change, type LiveEvent, LocalCopy, type RawEdit } from '@agent-whiteboard/engine'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, expect, test } from 'vitest'
import { crew } from './crew.ts'
import { createWhiteboard } from './index.ts'
import { Looks } from './looks.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
const staff = crew(origin)
function start(database = ':memory:') {
  const whiteboard = createWhiteboard({ database, origin, people: staff.people })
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
  /** Who sits at it. A new browser belongs to nobody. */
  who: ReturnType<typeof staff.join> | undefined
  signIn(name: string): this {
    this.who = staff.join(name)
    this.cookie = this.who.cookie
    return this
  }
  /** Shares a board of this person, or takes it away. */
  async share(board: string, { who }: Browser, role: string | null): Promise<number> {
    return who === undefined ? 401 : staff.share(this.#app, this.cookie, board, who, role)
  }
  allow(name: string, edits = true): string {
    return staff.people.allow(this.who?.id ?? '', { name, scopes: edits ? ['read', 'write'] : ['read'] })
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
  const ann = new Browser(app).signIn('ann')
  const board: string = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
  const bob = new Browser(app).signIn('bob')
  expect(await ann.share(board, bob, role)).toBe(200)
  return { app, ann, bob, board }
}

test('somebody outside gets a board by their address, sees only that one, and loses it again', async () => {
  const { app, ann, bob, board } = await shared()
  await ann.send('POST', '/api/boards', { title: 'Secret' })
  const path = `/api/boards/${board}/sharing`,
    asked = { email: 'Cy@example.com', role: 'viewer' }
  // Whoever is no owner lets nobody in.
  expect((await bob.send('POST', path, asked)).status).toBe(403)
  const { share, url } = (await ann.send('POST', path, asked)).body
  expect(url).toContain(share.principal.replace('invite:', ''))
  expect(share).toMatchObject({ waiting: true, role: 'viewer' })

  const cy = new Browser(app).signIn('cy')
  staff.people.leave(cy.who?.id ?? '', staff.home)
  expect((await cy.send('GET', '/api/boards')).body.boards).toEqual([])
  staff.people.accept(share.principal, cy.who?.id ?? '')
  expect((await cy.send('GET', '/api/boards')).body.boards).toMatchObject([{ id: board, role: 'viewer' }])
  await ann.send('DELETE', path, { principal: share.principal })
  expect((await cy.send('GET', `/api/boards/${board}`)).status).toBe(404)
})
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

test('taking back a reply leaves the discussion as the other one left it, closed and with their words', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const { change } = (await mine.edit({ edit: 'addComment', at: mine.frames[0].id, text: 'Is this right?' })).body
  const comment = change.recorded.edits[0].recorded.id
  const reply = await mine.edit({ edit: 'replyToComment', comment, text: 'From Ann' })
  const theirs = await Copy.open(bob, board)
  await theirs.edit({ edit: 'replyToComment', comment, text: 'From Bob' }, { edit: 'resolveComment', comment })
  const undone = await ann.send('POST', `/api/boards/${board}/undo`, {
    changeId: `undo-${++turn}xx`,
    connection: 'c',
    undoes: reply.body.change.id,
  })
  expect(undone.status).toBe(200)
  const { snapshot } = (await ann.send('GET', `/api/boards/${board}`)).body
  const [left] = JSON.parse(snapshot).comments
  expect(left).toMatchObject({ open: false, replies: [{ text: 'From Bob' }] })
  expect(left.replies).toHaveLength(1)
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
  await ann.share(board, bob, 'commenter')
  expect((await asBob(comment)).status).toBe(200)
  expect((await asBob(box)).status).toBe(403)
  expect((await bob.send('DELETE', `/api/boards/${board}`)).status).toBe(403)
  expect(await bob.share(board, new Browser(app).signIn('eve'), 'owner')).toBe(403)

  const other = (await bob.send('POST', '/api/boards', { title: 'Mine' })).body.id
  expect(await ann.send('GET', `/api/boards/${other}`)).toEqual(await ann.send('GET', '/api/boards/a_none'))
  expect((await new Browser(app).send('GET', '/api/boards')).status).toBe(401)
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
  const text = JSON.stringify(claim).replaceAll(/usr_[0-9]{4}/g, words.by)
  expect((await bob.send('POST', `/api/boards/${board}/changes`, JSON.parse(text))).status).toBe(403)
  expect((await (await Copy.open(bob, board)).edit(note)).status).toBe(200)
  // The same claim, hidden in a list of new frames.
  const item = { id: 'b_new', parent: null, x: 0, y: 900, width: 90, height: 90, label: '', clip: true, locked: false }
  const group = (await Copy.open(bob, board)).prepare({
    edit: 'insertFrames',
    frames: [item],
    connectors: [],
    x: 0,
    y: 900,
  })
  const [insert] = group.edits
  const signed = { insert: true, frames: [{ ...item, noteOwner: words.by }], edges: [] }
  const crafted = { ...group, edits: [{ ...insert, recorded: signed }] }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, crafted)).status).toBe(403)
  expect((await bob.send('POST', `/api/boards/${board}/changes`, group)).status).toBe(200)
})

test('a reaction is signed by the server, and undo and delete leave the ones of others alone', async () => {
  const { ann, bob, board } = await shared('commenter')
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames,
    path = `/api/boards/${board}/changes`
  const theirs = await Copy.open(bob, board)
  const thumb = { edit: 'reactToFrame', id: frame.id, emoji: '👍', on: true }
  const asAnn = JSON.stringify(theirs.prepare(thumb))
    .replaceAll(/usr_[0-9]{4}/g, (await ann.send('GET', '/api/me')).body.person.id)
    .replaceAll('"byName":"bob"', '"byName":"ann"')
  expect((await bob.send('POST', path, JSON.parse(asAnn))).status).toBe(403)
  const onlyName = JSON.stringify((await Copy.open(bob, board)).prepare(thumb)).replaceAll('"bob"', '"ann"')
  expect((await bob.send('POST', path, JSON.parse(onlyName))).status).toBe(403)

  // Both react to the same version of the board, and neither is refused.
  const ours = (await Copy.open(ann, board)).prepare(thumb),
    his = (await Copy.open(bob, board)).prepare(thumb)
  const reacted = await ann.send('POST', path, ours)
  expect(reacted.status).toBe(200)
  expect((await bob.send('POST', path, his)).status).toBe(200)
  const seen = async () => (await Copy.open(ann, board)).frames[0].reactions?.map((one: any) => one.byName).sort()
  expect(await seen()).toEqual(['ann', 'bob'])
  const undo = (who: Browser) =>
    who.send('POST', `/api/boards/${board}/undo`, {
      changeId: `undo-${++turn}xx`,
      connection: 'c',
      undoes: reacted.body.change.id,
    })
  expect((await undo(bob)).status).toBe(403)
  expect((await undo(ann)).status).toBe(200)
  expect(await seen()).toEqual(['bob'])

  // A browser cannot bring reactions of others in with a new frame, and a frame with some can be deleted.
  const forged = JSON.stringify((await Copy.open(ann, board)).prepare({ ...box, x: 900 })).replace(
    '"clip":true',
    '"clip":true,"reactions":[{"emoji":"👍","by":"u_1","byName":"bob"}]',
  )
  expect((await ann.send('POST', path, JSON.parse(forged))).status).toBeGreaterThanOrEqual(400)
  expect((await (await Copy.open(ann, board)).edit({ edit: 'deleteFrame', id: frame.id })).status).toBe(200)
})

test('a board can be open to a team or to the whole organization, and the best way in counts', async () => {
  const { app, ann, bob, board } = await shared('viewer'),
    path = `/api/boards/${board}/sharing`,
    cat = new Browser(app).signIn('cat'),
    design = staff.people.group('Design', staff.home, bob.who?.id ?? '')
  const roles = async () =>
    Promise.all([bob, cat].map(async (one) => (await one.send('GET', `/api/boards/${board}`)).body.role))
  expect(await roles()).toEqual(['viewer', undefined])
  await ann.send('POST', path, { principal: design, role: 'editor' })
  await ann.send('POST', path, { principal: `organization:${staff.home}`, role: 'commenter' })
  expect(await roles()).toEqual(['editor', 'commenter'])
  expect((await bob.send('GET', '/api/boards')).body.boards).toMatchObject([{ id: board, role: 'editor' }])
  // Nobody has to be named to be mentioned.
  const line = await ann.live(board)
  const { members } = await line('members')
  expect(members.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(['ann', 'bob', 'cat']))
  // It is never open to the internet.
  expect((await ann.send('POST', path, { principal: 'everyone', role: 'viewer' })).status).toBe(403)

  staff.people.leave(cat.who?.id ?? '', staff.home)
  expect(await roles()).toEqual(['editor', undefined])
})

test('access that is taken away ends at once, and a board keeps an owner', async () => {
  const { ann, bob, board } = await shared()
  const hears = await bob.live(board)
  expect(await ann.share(board, ann, null)).toBe(409)
  expect(await ann.share(board, bob, null)).toBe(200)
  expect(await hears('closed')).toMatchObject({ why: 'no_access' })
  expect((await bob.send('GET', `/api/boards/${board}`)).status).toBe(404)
})

test('a page at another address cannot act with the cookie', async () => {
  const { ann } = await shared()
  expect((await ann.send('POST', '/api/boards', { title: 'Evil' }, 'https://evil.example')).status).toBe(403)
})

test('boards survive a restart, and an earlier version can be brought back and undone', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-')),
    file = join(folder, 'boards.db')
  try {
    const before = createWhiteboard({ database: file, origin, people: staff.people })
    const ann = new Browser(before.app).signIn('ann')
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
  const key = bob.allow('Claude')
  const reading = bob.allow('Reader', false)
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
  const { revision, mayEdit } = JSON.parse((await call('read_board', { board })).text)
  expect(mayEdit).toBe(true)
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
  expect((await call('export_file', { board, format: 'svg' })).text).toContain('By Ann')
  const formula = { edit: 'addFormula', source: '\\sqrt{x}', x: 0, y: 300 }
  const dressed = [{ edit: 'setTheme', theme: 'forest' }, formula, { edit: 'flipFrames', ids: [made[0]], axis: 'x' }]
  const same = await call('edit_board', { board, revision: 2, says: 'Look', edits: dressed })
  expect(same.text).toContain('looks the same when it is flipped')
  const look = await call('edit_board', { board, revision: 2, says: 'Look', edits: dressed.slice(0, 2) })
  expect(look.failed).toBe(false)
  expect(JSON.parse((await call('read_board', { board })).text)).toMatchObject({
    theme: { name: 'Forest' },
    frames: [{ label: 'By Ann' }, { formula: '\\sqrt{x}' }],
  })
  expect(JSON.parse((await call('list_edits', { names: ['addFrame'] })).text).edits[0].input.properties).toHaveProperty(
    'width',
  )
  const some = JSON.parse((await call('list_edits', { names: ['addSection', 'addFrame'] })).text)
  expect(some).toMatchObject({ edits: [{ edit: 'addFrame' }], unknown: ['addSection'] })
  expect((await call('list_edits', { names: ['addSection'] })).text).toContain('There is no edit addSection')
  const direct = await app.request('/api/boards', { headers: { Authorization: `Bearer ${key}` } })
  expect(direct.status).toBe(401)
})

test('an agent writes a formula, reads what it gives and takes the table as a CSV file', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(`/v1/boards/${board}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json() }
  }
  const columns = ['City', 'Orders'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 90 })),
    rows = [
      { id: 'r_1', height: 24, cells: ['East', 12] },
      { id: 'r_2', height: 24, cells: ['West', 30] },
      { id: 'r_3', height: 24, cells: ['Total', '=SUM(B1:B2)'] },
      { id: 'r_4', height: 24, cells: ['Share', '=B1/B9'] },
    ]
  const edits = [
    { ...box, id: 'b_t', label: 'Orders' },
    { edit: 'setBoardTable', id: 'b_t', columns, rows },
  ]
  expect((await send('POST', '/edits', { revision: 0, says: 'Add orders', edits })).status).toBe(200)
  const { frames } = (await send('GET', '')).body
  expect(frames[0].table.rows.map(({ cells }: { cells: unknown[] }) => cells[1])).toEqual([
    12,
    30,
    { formula: '=SUM(B1:B2)', value: 42 },
    { formula: '=B1/B9', fault: 'No cell B9' },
  ])
  const file = (await send('POST', '/file', { format: 'csv' })).body
  expect(file).toMatchObject({
    text: 'City,Orders\r\nEast,12\r\nWest,30\r\nTotal,42\r\nShare,No cell B9\r\n',
    leftOut: ['Formulas. The file has their results'],
  })
  const second = { ...box, id: 'b_u', x: 900 }
  await send('POST', '/edits', { revision: 1, says: 'One more', edits: [second, { ...edits[1], id: 'b_u' }] })
  expect((await send('POST', '/file', { format: 'csv' })).body.message).toContain('Choose one table')
  expect((await send('POST', '/file', { format: 'csv', ids: ['b_u'] })).status).toBe(200)
  const section = [
    { ...box, id: 'b_s', x: 880, y: -40, width: 400, height: 400, label: 'Numbers' },
    { edit: 'reparentFrame', id: 'b_u', parent: 'b_s' },
  ]
  expect((await send('POST', '/edits', { revision: 2, says: 'Put it in a section', edits: section })).status).toBe(200)
  expect((await send('POST', '/file', { format: 'csv', ids: ['b_s'] })).body.text).toContain('East,12')
})

test('a refused agent hears what to do next, and a reply that got lost can be asked for again', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    path = `/boards/${board}`
  const post = async (body: object) =>
    (await (await send(key, 'POST', `${path}/edits`, { says: 'Try', ...body })).json()) as Record<string, unknown>
  const first = { revision: 0, changeId: 'first-change', says: 'Draw', edits: [{ ...box, id: 'b_1' }] }
  const done = await post(first)
  expect(done).toMatchObject({ revision: 1, made: ['b_1'] })
  expect(await post(first)).toEqual(done)
  const said = async (body: object) => String((await post(body))['message'])
  expect(await said({ ...first, says: 'Something else' })).toContain('Give each change an ID of its own')
  expect(await said({ revision: 7, edits: [box] })).toContain('is at revision 1')

  const at1 = (edit: object) => said({ revision: 1, edits: [edit] })
  expect(await at1({ ...box, text: 'Plan' })).toBe(
    '"text" is not known. It takes id, x, y, width, height, label, clip, preset, parent',
  )
  expect(await at1({ edit: 'restyleFrames', ids: ['b_1'], set: { fill: 'red' } })).toMatch(/^fill .*#ffdd66/)
  expect(await post({ revision: 1, edits: [{ edit: 'moveFrame', id: 'b_1', x: 9, y: 9 }] })).toHaveProperty(
    'revision',
    2,
  )
  expect(await at1({ edit: 'moveFrame', id: 'b_1', x: 0, y: 0 })).toMatch(/changed this in the meantime.*read_board/)
  const undone = await send(key, 'POST', `${path}/undo`, { change: 'h_nothing' })
  expect(((await undone.json()) as { message: string }).message).toContain('board_history')
})

test('a template or an import that is sent again tells what is on the board, and another one is refused', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const post = async (path: string, body: object) =>
    (await (await send(key, 'POST', `/boards/${board}/${path}`, body)).json()) as { made: string[]; message?: string }
  const frames = async () =>
    ((await (await send(key, 'GET', `/boards/${board}`)).json()) as { frames: { id: string }[] }).frames.map(
      ({ id }) => id,
    )
  const template = { revision: 0, template: 'org-chart', changeId: 'my-template' },
    table = { kind: 'table', source: 'City,Trips\nRome,3', changeId: 'my-table' }
  const first = await post('templates', template)
  expect(await post('templates', template)).toEqual(first)
  expect(first.made).toEqual(expect.arrayContaining(await frames()))
  const second = await post('imports', table)
  expect(await post('imports', table)).toEqual(second)
  expect(await frames()).toEqual(expect.arrayContaining(second.made))
  const other = 'Give each change an ID of its own'
  expect((await post('templates', { ...template, template: 'swot' })).message).toContain(other)
  expect((await post('imports', { ...table, source: 'City,Trips\nOslo,4' })).message).toContain(other)
})

test('an agent hears what of a Mermaid text is not drawn, and deletes a lane with all that is in it', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const edit = async (revision: number, ...edits: object[]) => {
    const reply = await send(key, 'POST', `/boards/${board}/edits`, { revision, says: 'Try', edits })
    return (await reply.json()) as { revision?: number; message?: string; leftOut?: string[] }
  }
  const draw = (source: string) => ({ edit: 'importDiagram', x: 0, y: 0, source })
  const first = await edit(0, draw('flowchart TD; A --> B; A --> A'))
  expect(first.leftOut).toEqual([expect.stringContaining('The arrow from “A” to itself')])
  expect(await edit(1, draw('flowchart TD; C --> D'))).not.toHaveProperty('leftOut')
  const lanes = [
    { id: 'b_l1', title: 'Shop' },
    { id: 'b_l2', title: 'Bank' },
  ]
  const made = await edit(
    2,
    { edit: 'addSwimlanes', id: 'b_flow', x: 2000, y: 0, title: 'Returns', lanes },
    { ...box, id: 'b_step', x: 2200, y: 40, parent: 'b_l1' },
  )
  expect(made.message).toBeUndefined()
  expect((await edit(3, { edit: 'deleteFrame', id: 'b_l1' })).message).toContain('deleteFrames')
  expect((await edit(3, { edit: 'deleteFrames', ids: ['b_l1'] })).revision).toBe(4)
})

test('an agent hears at once that a formula has no result, and how cells and columns are named', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  let revision = 0
  const edit = async (...edits: object[]) => {
    const reply = await send(key, 'POST', `/boards/${board}/edits`, { revision, says: 'Try', edits })
    const said = (await reply.json()) as { revision?: number; message?: string; noResult?: string[]; hint?: string }
    revision = said.revision ?? revision
    return said
  }
  const cell = (value: string) => ({ edit: 'setBoardCell', id: 'b_t', row: 'r_2', column: 'c_n', value })
  const table = {
    ...{ edit: 'setBoardTable', id: 'b_t' },
    columns: [
      { id: 'c_city', label: 'City', width: 90 },
      { id: 'c_n', label: 'Trips', width: 90 },
    ],
    rows: [
      { id: 'r_1', height: 24, cells: ['Rome', 3] },
      { id: 'r_2', height: 24, cells: ['All', '=SUM(B1:B1)'] },
    ],
  }
  expect(await edit({ ...box, id: 'b_t' }, table)).not.toHaveProperty('noResult')
  const wrong = await edit(cell('=SUM(c_n)'))
  expect(wrong.noResult).toEqual(['r_2/c_n in b_t: What is C_N?'])
  expect(wrong.hint).toMatch(/B1:B3.*SUM, AVERAGE.*CONCAT/)
  expect((await edit(cell('=MEDIAN(B1:B1)'))).noResult).toEqual(['r_2/c_n in b_t: No function MEDIAN'])
  // Only what an edit was about is worth telling again.
  expect(await edit({ ...box, x: 900 })).not.toHaveProperty('noResult')
  expect((await edit({ edit: 'sortBoardRows', id: 'b_t', column: 'Trips' })).message).toBe(
    'This table has no such row or column. Read it again for the IDs. The columns of b_t are c_city (City), c_n (Trips) and its rows r_1, r_2',
  )
  expect((await edit({ edit: 'mergeBoardCells', id: 'b_t', from: 'A1', to: 'B1' })).message).toContain(
    'For example {"edit":"mergeBoardCells","id":"b_1","from":{"row":"r_1","column":"c_1"}',
  )
})

test('arrows that lie on each other are found, also when only their frames or that part of the board is asked about', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    ends = (from: string, to: string, sides: string[]) => ({
      ...{ edit: 'connectFrames', from: { id: from, side: sides[0] }, to: { id: to, side: sides[1] } },
    })
  const edits = [
    { ...box, id: 'b_1' },
    { ...box, id: 'b_2', x: 600 },
    { ...box, id: 'b_3', x: 1_200 },
    ends('b_1', 'b_2', ['right', 'left']),
    ends('b_2', 'b_1', ['left', 'right']),
  ]
  await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Draw', edits })
  const count = async (query: string) =>
    ((await (await send(key, 'GET', `/boards/${board}/check${query}`)).json()) as { count: number }).count
  const about = (value: unknown) => encodeURIComponent(JSON.stringify(value))
  expect(await count('')).toBe(1)
  expect(await count(`?ids=${about(['b_1'])}`)).toBe(1)
  expect(await count(`?region=${about({ x: 550, y: 0, width: 200, height: 100 })}`)).toBe(1)
  expect(await count(`?ids=${about(['b_3'])}`)).toBe(0)
})

test('a tag that is a number is still a tag over plain HTTP', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    tag = { edit: 'tagFrames', ids: ['b_1'], add: [{ name: '2026' }] }
  await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Tag', edits: [{ ...box, id: 'b_1' }, tag] })
  expect(await (await send(key, 'GET', `/boards/${board}?tag=2026`)).json()).toMatchObject({ frames: [{ id: 'b_1' }] })
})

test('a program does the same over plain HTTP', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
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
  // An action without fields needs no body.
  expect((await send('POST', `/boards/${board}/private-notes`)).status).toBe(200)
  expect((await send('POST', `/boards/${board}/title`)).body.message).toContain('title')
  // The cookie of a browser is not enough, so a page elsewhere cannot use it.
  expect((await ann.send('GET', '/v1/boards')).status).toBe(401)
  const described = (await send('GET', '/openapi.json')).body
  expect(Object.keys(described.paths)).toContain('/boards/{board}/edits')
})

test('a program draws a line that is not on any frame, reads it and sees it in the picture', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown) =>
    (
      await app.request(`/v1/boards/${board}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).json()
  const line = { id: 'e_loose', from: { x: 0, y: 0 }, to: { x: 500, y: 0 }, bends: [{ x: 250, y: 120 }] }
  await send('POST', '/edits', { revision: 0, says: 'Draw', edits: [{ edit: 'connectFrames', ...line, width: 4 }] })
  expect((await send('GET', '')).connectors).toMatchObject([{ ...line, width: 4 }])
  const [, width, height] = /viewBox="0 0 (\S+) (\S+)"/.exec((await send('GET', '/svg')).svg) ?? []
  expect(Number(width)).toBeGreaterThan(500)
  expect(Number(height)).toBeGreaterThan(120)
})

/** The size that a PNG says it has. */
function pngSize(bytes: Uint8Array) {
  const file = Buffer.from(bytes)
  expect(file.subarray(1, 4).toString()).toBe('PNG')
  return [file.readUInt32BE(16), file.readUInt32BE(20)]
}
async function withKeys(role: string) {
  const all = await shared(role)
  const keyOf = async (who: Browser, edits: boolean): Promise<string> => who.allow('Claude', edits)
  const send = async (key: string, method: string, path: string, body?: unknown) =>
    all.app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  return { ...all, keyOf, send }
}

test('an agent draws a process, looks at it, checks it and puts right what is wrong', { timeout: 60_000 }, async () => {
  const { app, bob, board, keyOf } = await withKeys('editor')
  const key = await keyOf(bob, true)
  const client = new Client({ name: 'test-agent', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      fetch: async (url, init) => app.request(url.toString(), init),
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  )
  closing.push(() => void client.close())
  const call = async (name: string, input: Record<string, unknown>): Promise<any> => {
    const { content, isError } = (await client.callTool({ name, arguments: input })) as any
    if (isError) throw new Error(content[0].text)
    const text = content.find((one: any) => one.type === 'text').text
    return { ...JSON.parse(text), picture: content.find((one: any) => one.type === 'image') }
  }
  const lane = (id: string, y: number) => ({ ...box, id, y, width: 1_200, height: 160, label: '' })
  const step = (id: string, label: string, x: number, y: number, parent: string) => [
    { ...box, id, label, x, y, width: 150, height: 60 },
    { edit: 'reparentFrame', id, parent },
  ]
  const arrow = (from: string, to: string) => ({
    edit: 'connectFrames',
    from: { id: from, side: 'right' },
    to: { id: to, side: 'left' },
    label: '',
  })
  // What Agent Kit goes by: docs/product-contract.md there.
  const forKit = async (name: string, input: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: input }))._meta?.['kit']
  const { tools } = await client.listTools()
  expect(tools.find(({ name }) => name === 'list_boards')?._meta?.['kit']).toEqual({
    v: 1,
    actionVersion: 1,
    retry: 'read',
    home: { search: 'text' },
  })
  expect(tools.find(({ name }) => name === 'edit_board')?._meta?.['kit']).toEqual({
    v: 1,
    actionVersion: 1,
    retry: 'key',
  })
  expect(tools.find(({ name }) => name === 'trash_board')?._meta).toBeUndefined()
  expect(await forKit('list_boards', {})).toMatchObject({
    items: [{ id: board, type: 'board', at: expect.any(String), open: { tool: 'read_board', arguments: { board } } }],
  })
  expect(await forKit('edit_board', { board, revision: 0, says: 'x', edits: [{ edit: 'noSuchEdit' }] })).toEqual({
    refused: 'request',
  })
  expect(await forKit('read_board', { board: 'a_notmine' })).toBeUndefined()
  const hidden = await client.callTool({ name: 'read_object', arguments: { board, object: 'missing' } })
  expect(hidden.isError).toBe(true)
  expect(hidden.structuredContent).toMatchObject({ refused: 'not_there' })
  const { made } = await call('edit_board', {
    board,
    revision: 0,
    says: 'Draw the order process',
    edits: [
      lane('b_sales', 0),
      lane('b_store', 160),
      ...step('b_order', 'Take the order', 40, 50, 'b_sales'),
      ...step('b_credit', 'Check the credit', 100, 60, 'b_sales'),
      ...step('b_pick', 'Pick the goods', 500, 210, 'b_store'),
      arrow('b_order', 'b_credit'),
      arrow('b_credit', 'b_pick'),
    ],
  })
  expect(made).toHaveLength(7)
  const { picture, ...about } = await call('look_at_board', { board, size: 600 })
  expect(picture.mimeType).toBe('image/png')
  expect(pngSize(Buffer.from(picture.data, 'base64'))).toEqual([600, about.height])
  expect(about).toMatchObject({ region: { x: -24, y: -24, width: 1_248, height: 368 }, revision: 1 })

  const { findings, revision } = await call('check_board', { board })
  expect(findings).toMatchObject([{ fault: 'overlap', ids: ['b_credit', 'b_order'] }])
  await call('edit_board', { board, revision, says: 'Fix it', edits: findings.flatMap((one: any) => one.fix) })
  expect((await call('check_board', { board })).findings.filter((one: any) => one.fault === 'overlap')).toEqual([])
  const steps = { edit: 'layoutFrames', ids: ['b_order', 'b_credit', 'b_pick'], layout: 'flow' }
  const { change } = await call('edit_board', { board, revision: 2, says: 'Lay it out', edits: [steps] })
  expect(await call('check_board', { board })).toMatchObject({ findings: [], count: 0, revision: 3 })
  const seen = async () => (await call('read_board', { board, ids: ['b_order', 'b_credit', 'b_pick'] })).frames
  const after = await seen()
  expect(await call('undo_change', { board, change, changeId: 'S4undo' })).toMatchObject({ change: expect.any(String) })
  expect(await seen()).not.toEqual(after)
})

test('a picture over HTTP shows the region or the frames asked for, and is never larger than allowed', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  await (await Copy.open(ann, board)).edit({ ...box, id: 'b_left' }, { ...box, id: 'b_far', x: 3_000 })
  const look = (query: string) => send(key, 'GET', `/boards/${board}/picture${query}`)
  const whole = await look('')
  expect(whole.headers.get('Content-Type')).toBe('image/png')
  expect(pngSize(new Uint8Array(await whole.arrayBuffer()))[0]).toBe(1_400)
  const some = await look(`?ids=${encodeURIComponent('["b_far"]')}&size=300`)
  const { region, width } = JSON.parse(some.headers.get('Board-Picture') ?? '')
  expect({ region, width }).toEqual({ region: { x: 2_976, y: -24, width: 248, height: 148 }, width: 300 })
  const part = await look(`?region=${encodeURIComponent('{"x":0,"y":0,"width":100,"height":50}')}&size=2400`)
  // Never more than twice its own size.
  expect(pngSize(new Uint8Array(await part.arrayBuffer()))).toEqual([200, 100])
  expect((await look('?size=9000')).status).toBe(400)
  expect((await look(`?ids=${encodeURIComponent('["b_none"]')}`)).status).toBe(404)
  const both = `?ids=${encodeURIComponent('["b_far"]')}&region=${encodeURIComponent('{"x":0,"y":0,"width":9,"height":9}')}`
  expect((await look(both)).status).toBe(400)
  const described = (await (await send(key, 'GET', '/openapi.json')).json()) as any
  expect(Object.keys(described.paths['/boards/{board}/picture'].get.responses[200].content)).toEqual(['image/png'])
})

test('an agent sees, checks and lays out only what its person may', async () => {
  const { app, ann, bob, board, keyOf, send } = await withKeys('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit({ ...box, id: 'b_one' }, { ...box, id: 'b_two', x: 50 })
  const viewer = await keyOf(bob, true),
    reader = await keyOf(ann, false),
    path = `/boards/${board}`
  const lay = (key: string) =>
    send(key, 'POST', `${path}/edits`, {
      revision: 1,
      says: 'Tidy up',
      edits: [{ edit: 'layoutFrames', ids: ['b_one', 'b_two'], layout: 'grid' }],
    })
  for (const key of [viewer, reader]) {
    expect((await send(key, 'GET', `${path}/picture`)).status).toBe(200)
    expect(((await (await send(key, 'GET', `${path}/check`)).json()) as any).count).toBe(1)
    expect((await lay(key)).status).toBe(403)
  }
  const secret = (await ann.send('POST', '/api/boards', { title: 'Secret' })).body.id
  const answers = async (key: string, id: string) =>
    Promise.all(
      ['picture', 'check'].map(async (what) => {
        const reply = await send(key, 'GET', `/boards/${id}/${what}`)
        return [reply.status, await reply.text()]
      }),
    )
  // A board of others looks the same as one that does not exist.
  expect(await answers(viewer, secret)).toEqual(await answers(viewer, 'a_none'))
  expect((await answers(viewer, secret)).map(([status]) => status)).toEqual([404, 404])
  await ann.share(board, bob, null)
  expect((await answers(viewer, board)).map(([status]) => status)).toEqual([404, 404])
  expect((await app.request(`/v1${path}/picture`, { headers: { Cookie: ann.cookie } })).status).toBe(401)
  expect((await mine.edit({ edit: 'moveFrame', id: 'b_two', x: 300, y: 0 })).status).toBe(200)
})

test('a picture that takes too long is given up, and the next one is made', async () => {
  const looks = new Looks(1)
  const empty = boardType.empty('Plan')
  try {
    expect(await looks.picture('u_1', { board: () => empty, size: 200 })).toMatchObject({ refused: 'too_large' })
  } finally {
    looks.close()
  }
  const patient = new Looks()
  try {
    const all = await Promise.all(
      Array.from({ length: 5 }, () => patient.picture('u_1', { board: () => empty, size: 200 })),
    )
    expect(all.map((one) => ('png' in one ? 'png' : one.refused)).sort()).toEqual([
      'png',
      'png',
      'png',
      'too_many',
      'too_many',
    ])
    expect(await patient.picture('u_1', { board: () => new Uint8Array([1, 2]), size: 200 })).toMatchObject({
      refused: 'unsupported',
    })
    expect(await patient.picture('u_1', { board: () => empty, size: 200 })).toHaveProperty('png')
  } finally {
    patient.close()
  }
})

test('people take turns, however many pictures one of them asks for', async () => {
  const looks = new Looks(),
    done: string[] = []
  const ask = async (person: string, name: string) => {
    const found = await looks.check(person, { board: () => boardType.empty('Plan') })
    done.push('refused' in found ? `${name} ${found.refused}` : name)
  }
  try {
    await Promise.all([
      ...['a1', 'a2', 'a3', 'a4'].map((name) => ask('u_a', name)),
      ...['b1', 'b2'].map((name) => ask('u_b', name)),
      ask('u_c', 'c1'),
    ])
    expect(done).toEqual(['a4 too_many', 'a1', 'b1', 'c1', 'a2', 'b2', 'a3'])
  } finally {
    looks.close()
  }
})

test('changes of others do not wait for the picture of a large board', { timeout: 60_000 }, async () => {
  const { ann, bob, board, keyOf, send } = await withKeys('editor')
  const mine = await Copy.open(ann, board)
  for (let part = 0; part < 4; part++)
    await mine.edit(
      ...Array.from({ length: 1_000 }, (_, i) => ({
        ...box,
        id: `b_f${part}x${i}`,
        x: (i % 50) * 240,
        y: (part * 20 + Math.floor(i / 50)) * 160,
      })),
    )
  const other = (await bob.send('POST', '/api/boards', { title: 'Mine' })).body.id,
    copy = await Copy.open(bob, other),
    key = await keyOf(ann, false)
  let isBusy = true
  const pictures = Promise.all(
    ['picture', 'svg', 'check'].map(async (what) => (await send(key, 'GET', `/boards/${board}/${what}`)).status),
  ).finally(() => {
    isBusy = false
  })
  let count = 0
  while (isBusy) {
    expect((await copy.edit({ ...box, id: `b_n${count}` })).status).toBe(200)
    count++
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  expect(await pictures).toEqual([200, 200, 200])
  // If the server drew them itself, one change at most would come between two of them.
  expect(count).toBeGreaterThan(10)
})

test('a picture shows other scripts and emoji, and says for which letters it has boxes', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, false),
    mine = await Copy.open(ann, board)
  const about = async () =>
    JSON.parse((await send(key, 'GET', `/boards/${board}/picture`)).headers.get('Board-Picture') ?? '')
  await mine.edit({ ...box, id: 'b_plain', label: 'Caf\u00e9 \u20ac5 \u2713' })
  expect(await about()).not.toHaveProperty('warning')
  await mine.edit({ ...box, id: 'b_tea', x: 300, label: 'Tea \u8336 \u{1f680}' })
  expect(await about()).not.toHaveProperty('warning')
  await mine.edit({ ...box, id: 'b_rare', x: 600, label: '\u8336 \u{20bb7}' })
  expect((await about()).warning).toMatch(/lack \u{20bb7}, so they show as empty boxes/u)
})

test('an agent hears which edit of a batch was refused, and what it named that is not there', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const batch = async (...edits: object[]) =>
    (await (await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Try', edits })).json()) as {
      message: string
    }
  const kanban = {
      edit: 'addKanban',
      x: 0,
      y: 0,
      title: 'Launch',
      columns: ['To do', { id: 'b_done', title: 'Done' }],
    },
    card = { edit: 'addCard', id: 'b_card', title: 'Test it' }
  expect(
    (await batch(kanban, { ...card, column: 'b_done' }, { ...card, id: 'b_two', column: 'b_doing' })).message,
  ).toBe('Edit 3 of 3, addCard: Choose an existing frame. This board has no b_doing')
  expect((await batch({ edit: 'moveFrames', ids: ['b_1'] })).message).toBe(
    'There is no edit moveFrames. Did you mean moveFrame? list_edits shows them all',
  )
  expect((await batch({ edit: 'addNotes', texts: ['One'] })).message).toContain('Did you mean insertNotes?')
  const table = {
    edit: 'setBoardTable',
    id: 'b_t',
    columns: [{ id: 'c_1', label: 'City', width: 90 }],
    rows: [{ id: 'r_1', height: 24, cells: ['Rome'] }],
  }
  const chart = { edit: 'addChart', table: 'b_t', kind: 'line', labels: 'City', values: ['Sales'] }
  const { message } = await batch({ ...box, id: 'b_t' }, table, chart)
  expect(message).toContain('Edit 3 of 3, addChart: ')
  // Nothing of a refused batch stays.
  expect(((await (await send(key, 'GET', `/boards/${board}`)).json()) as { frames: unknown[] }).frames).toEqual([])
})

test('what each person has seen of the comments is kept for them alone', async () => {
  const { ann, bob, board } = await shared('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit(box, { edit: 'addComment', at: 'board/5/5', text: 'First' })
  await mine.edit({ edit: 'addComment', at: 'board/9/9', text: 'Second' })
  const { comments } = JSON.parse((await ann.send('GET', `/api/boards/${board}`)).body.snapshot),
    [first, second] = comments.map(({ id }: { id: string }) => id),
    path = `/api/boards/${board}/seen-comments`
  expect((await bob.send('GET', path)).body).toEqual({ ids: [] })
  // One that never was on the board is not kept.
  expect((await bob.send('PUT', path, { ids: [first, 'm_nowhere'] })).body).toEqual({ ids: [first] })
  expect((await bob.send('PUT', path, { ids: [second] })).body.ids.toSorted()).toEqual([first, second].toSorted())
  expect((await bob.send('GET', path)).body.ids).toHaveLength(2)
  expect((await ann.send('GET', path)).body).toEqual({ ids: [] })
  await mine.edit({ edit: 'deleteComment', comment: first })
  expect((await bob.send('GET', path)).body).toEqual({ ids: [second] })
})

test('reactions to a comment are signed by whoever gives them', async () => {
  const { ann, bob, board } = await shared('commenter')
  const mine = await Copy.open(ann, board)
  await mine.edit({ edit: 'addComment', at: 'board/5/5', text: 'Ship it?' })
  const theirs = await Copy.open(bob, board),
    comment = JSON.parse((await bob.send('GET', `/api/boards/${board}`)).body.snapshot).comments[0].id
  const sent = theirs.prepare({ edit: 'reactToComment', comment, emoji: '👍', on: true }),
    path = `/api/boards/${board}/changes`
  const forged = JSON.parse(JSON.stringify(sent).replaceAll('"byName":"bob"', '"byName":"ann"'))
  expect(await bob.send('POST', path, { ...forged, changeId: 'forged-1' })).toMatchObject({
    status: 403,
    body: { refused: 'not_allowed' },
  })
  expect((await bob.send('POST', path, sent)).status).toBe(200)
  const [now] = JSON.parse((await ann.send('GET', `/api/boards/${board}`)).body.snapshot).comments
  expect(now.reactions).toMatchObject([{ emoji: '👍', byName: 'bob' }])
})

test('an agent lists the open comments with where they are, and answers them', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/v1/boards/${board}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return (await response.json()) as any
  }
  const at = (id: string, x: number) => ({ ...box, id, x, y: 0, width: 100, height: 60, label: id.slice(2) })
  const edits = [
    ...[at('b_one', 0), at('b_two', 300)],
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_one' }, to: { id: 'b_two' }, line: 'straight' },
    { edit: 'addComment', at: 'e_1/0.25', text: 'Why this way?' },
    { edit: 'addComment', at: 'board/500/400', text: 'More here' },
    { edit: 'addComment', at: 'b_one', text: 'Fine' },
  ]
  const { made } = await send('POST', '/edits', { revision: 0, says: 'Plan', edits })
  const all = (await send('GET', '/comments')).comments
  expect(all).toHaveLength(3)
  expect(made.filter((id: string) => id.startsWith('m_')).toSorted()).toEqual(all.map((one: any) => one.id).toSorted())
  const [why, more, fine] = ['Why this way?', 'More here', 'Fine'].map((text) =>
    all.find((one: any) => one.text === text),
  )
  expect(why).toMatchObject({ at: 'e_1/0.25', on: 'the connector from “one” to “two”', x: 150, y: 30 })
  expect(more).toMatchObject({ at: 'board/500/400', on: 'the board', x: 500, y: 400 })
  expect(fine).toMatchObject({ on: '“one”', x: 50, y: 30 })
  const answer = [
    { edit: 'reactToComment', comment: why.id, emoji: '👍', on: true },
    { edit: 'replyToComment', comment: more.id, text: 'Here it is' },
    { edit: 'resolveComment', comment: fine.id },
  ]
  const { made: replies } = await send('POST', '/edits', { revision: 1, says: 'Answer', edits: answer })
  const answered = (await send('GET', '/comments')).comments.find((one: any) => one.id === more.id)
  expect(replies).toEqual([answered.replies[0].id])
  expect((await send('GET', '/comments')).comments).toHaveLength(2)
  expect((await send('GET', '/comments?which=resolved')).comments).toMatchObject([{ text: 'Fine', open: false }])
  expect((await send('GET', '/comments?which=all')).comments).toHaveLength(3)
  expect((await send('GET', '')).comments).toHaveLength(3)
})
