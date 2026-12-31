import type { Database } from '@agent-kit/database'
import { atLeast, board as boardType, type Role, roles } from '@agent-whiteboard/engine'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { type ActionName, actions } from './actions/index.ts'
import { crew, said } from './crew.ts'
import { refusals } from './data/refusals.ts'
import { addressesOf } from './edge/addresses.testing.ts'
import { opened } from './opened.testing.ts'
import type { Place } from './store.ts'

/** The database behind the server, to look at all that is in it. */
const behind = vi.hoisted((): { db?: Database } => ({}))
vi.mock('./store.ts', async (original) => {
  const store = await original<typeof import('./store.ts')>()
  const openStore = async (place: Place) => {
    behind.db = await store.openStore(place)
    return behind.db
  }
  return { ...store, openStore }
})

const origin = 'http://localhost:4400',
  staff = crew(origin),
  { app, close } = await opened({ origin, people: staff.people })
afterAll(close)

/** MCP says a refusal in words. This is the status that the HTTP API has for it. */
const statuses: ReadonlyMap<string, number> = new Map(
  refusals.map((One) => new One({ message: '' })).map(({ code, status }) => [code, status]),
)

type Needs = 'nobody' | 'person' | 'keeper' | Role
interface Where {
  readonly board: string
  /** A change of the owner. */
  readonly change: string
  readonly template: string
  readonly folder: string
  readonly connection: string
}
type Rule = readonly [needs: Needs, body?: (where: Where) => object]
const frame = { id: 'b_1', parent: null, x: 0, y: 0, width: 200, height: 100, label: 'Plan', clip: true, locked: false }
const file = { format: 'agent-whiteboard', version: 1, board: { version: 1, title: 'Plan', frames: [frame] } }

/** Who may ask what. A new route without a line here fails the first test. */
const routes: Readonly<Record<string, Rule>> = {
  'GET /healthz': ['nobody'],
  'GET /v1/openapi.json': ['nobody'],
  'GET /fonts/:file': ['nobody'],
  'GET /api/me': ['nobody'],
  'GET /api/connecting': ['person'],
  'GET /api/templates': ['person'],
  'GET /api/templates/:id': ['keeper'],
  'POST /api/templates': ['viewer', ({ board }) => ({ board, frames: ['b_1'], title: 'Mine' })],
  'DELETE /api/templates/:id': ['keeper'],
  'GET /api/boards': ['person'],
  'POST /api/boards': ['person', () => ({ title: 'New' })],
  'POST /api/board-files': ['person', () => file],
  'GET /api/boards/:id': ['viewer'],
  'PATCH /api/boards/:id': ['editor', () => ({ title: 'Other' })],
  'DELETE /api/boards/:id': ['owner'],
  'POST /api/boards/:id/bring-back': ['owner'],
  'POST /api/boards/:id/duplicate': ['viewer', () => ({ title: 'Copy' })],
  'DELETE /api/trash/:id': ['owner'],
  'GET /api/boards/:id/preview.svg': ['viewer'],
  'GET /api/search': ['person'],
  // Stars and folders are the person's own.
  'PUT /api/boards/:id/filed': ['viewer', () => ({ starred: true })],
  'GET /api/boards/:id/seen-comments': ['viewer'],
  'PUT /api/boards/:id/seen-comments': ['viewer', () => ({ ids: [] })],
  'POST /api/folders': ['person', () => ({ name: 'Mine' })],
  'PATCH /api/folders/:id': ['keeper', () => ({ name: 'Other' })],
  'DELETE /api/folders/:id': ['keeper'],
  'GET /api/boards/:id/sharing': ['viewer'],
  'POST /api/boards/:id/sharing': ['owner', () => ({ principal: principalOf('viewer'), role: 'viewer' })],
  'DELETE /api/boards/:id/sharing': ['owner', () => ({ principal: principalOf('viewer') })],
  // What each edit needs is below.
  'POST /api/boards/:id/changes': ['commenter', () => changed('resolveComment')],
  'POST /api/boards/:id/undo': ['commenter', () => ({ changeId: 'undo-change', connection: 'c', undoes: 'h_none' })],
  'GET /api/boards/:id/history': ['viewer'],
  'GET /api/boards/:id/versions': ['viewer'],
  'GET /api/boards/:id/versions/:revision': ['viewer'],
  'PUT /api/boards/:id/versions/:revision': ['editor', () => ({ name: 'First' })],
  'POST /api/boards/:id/restore': ['editor', () => ({ revision: 0, changeId: 'restore-1' })],
  'POST /api/boards/:id/file': ['viewer', () => ({ format: 'board' })],
  'GET /api/boards/:id/live': ['viewer'],
  'POST /api/boards/:id/here': ['viewer', ({ connection }) => ({ connection, here: { chosen: [] } })],
  'POST /api/boards/:id/react': ['viewer', ({ connection }) => ({ connection, emoji: '👍', at: { x: 0, y: 0 } })],
  'POST /api/boards/:id/gather': ['editor', ({ connection }) => ({ connection })],
  'POST /api/boards/:id/timer': ['editor', () => ({ do: 'start', seconds: 60 })],
  'POST /api/boards/:id/vote': ['editor', () => ({ frames: ['b_1'], each: 1 })],
  'POST /api/boards/:id/ballot': ['commenter', () => ({ vote: 'v_none', votes: [] })],
  'POST /api/boards/:id/vote/:vote/close': ['editor'],
  'DELETE /api/boards/:id/vote/:vote': ['editor'],
  'POST /api/boards/:id/round': ['editor'],
  'POST /api/boards/:id/round/:round/reveal': ['editor'],
  'POST /api/boards/:id/private-note': ['editor', () => ({ round: 'r_none', id: 'b_9', x: 0, y: 0, words: 'Mine' })],
  'DELETE /api/boards/:id/private-note/:note': ['editor'],
}
/** The same for agents, who act for a person with one of these roles. */
const tools: Readonly<Record<ActionName, Rule>> = {
  list_boards: ['person'],
  create_board: ['person', () => ({ title: 'New' })],
  read_board: ['viewer'],
  read_object: ['viewer'],
  list_comments: ['viewer'],
  list_edits: ['person'],
  edit_board: ['editor', () => ({ revision: 1, says: 'Move', edits: [{ edit: 'moveFrame', id: 'b_1', x: 9, y: 9 }] })],
  undo_change: ['commenter', () => ({ change: 'h_none' })],
  board_history: ['viewer'],
  rename_board: ['editor', () => ({ title: 'Other' })],
  duplicate_board: ['viewer', () => ({ title: 'Copy' })],
  list_versions: ['viewer'],
  name_version: ['editor', () => ({ name: 'First' })],
  compare_versions: ['viewer', () => ({ from: 0 })],
  restore_version: ['editor', () => ({ version: 0, revision: 1 })],
  read_meeting: ['viewer'],
  set_timer: ['editor', () => ({ do: 'start', seconds: 60 })],
  start_vote: ['editor', () => ({ frames: ['b_1'] })],
  close_vote: ['editor'],
  start_private_notes: ['editor'],
  write_private_note: ['editor', () => ({ x: 0, y: 0, words: 'Mine' })],
  delete_private_note: ['editor'],
  reveal_private_notes: ['editor'],
  export_svg: ['viewer'],
  look_at_board: ['viewer'],
  check_board: ['viewer'],
  plan_layout: ['viewer', () => ({ ids: ['b_1'], layout: 'grid' })],
  export_file: ['viewer', () => ({ format: 'board' })],
  read_picture: ['viewer', () => ({ frame: 'b_1' })],
  open_board_file: ['person', () => ({ file: JSON.stringify(file) })],
  import_file: ['editor', () => ({ kind: 'table', source: 'a,b' })],
  upload_picture: ['person', () => ({ data: 'bm8=' })],
  remove_hidden_part: ['editor', () => ({ revision: 1, frame: 'b_1' })],
  list_templates: ['person'],
  insert_template: ['editor', () => ({ revision: 1, template: 'none' })],
  save_template: ['viewer', ({ board }) => ({ board, frames: ['b_1'], title: 'Mine' })],
  delete_template: ['keeper', () => ({})],
  list_people: ['viewer'],
  show_reaction: ['viewer', () => ({ emoji: '👍', at: { x: 0, y: 0 } })],
  show_place: ['editor', () => ({ ids: ['b_1'] })],
  clear_vote: ['editor'],
  file_board: ['viewer', () => ({ starred: true })],
  // The folder is one of the owner, and to others it does not exist.
  change_folder: ['keeper', ({ folder }) => ({ do: 'rename', folder, name: 'Other' })],
  trash_board: ['owner'],
  list_trash: ['person'],
  bring_back_board: ['owner'],
}
/** All other edits need an editor. */
const forCommenters = [
  'addComment',
  'replyToComment',
  'editComment',
  'resolveComment',
  'deleteComment',
  'reactToFrame',
  'reactToComment',
]

let turn = 0
const changed = (edit: string) => ({
  changeId: `change-${++turn}`,
  baseRevision: 1,
  connection: 'c',
  says: 'Try',
  edits: [{ edit, version: 1, recorded: {} }],
})
interface Person {
  readonly id: string
  readonly cookie: string
  readonly key: string
  readonly readKey: string
}
const people = new Map<Role | 'stranger' | 'nobody', Person>()
const ask = (path: string, method: string, who: Person | undefined, body?: object) =>
  app.request(path, {
    method,
    headers: { Origin: origin, Cookie: who?.cookie ?? '', 'Content-Type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
  })
const askWithKey = (path: string, method: string, key: string, body?: object) => {
  const query = new URLSearchParams(Object.entries(body ?? {}).map(([name, value]) => [name, String(value)]))
  return app.request(`/v1${path}${method === 'GET' ? `?${query}` : ''}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
  })
}
/** The same through MCP, answered as HTTP would answer it. */
async function askThroughMcp(name: string, key: string, given: object): Promise<Response> {
  const reply = await app.request('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: given } }),
  })
  if (reply.status !== 200) return reply
  const { result } = await said(reply),
    [, refused, message] = /^Refused \((\w+)\): (.*)$/s.exec(result.content.at(-1).text) ?? []
  return refused === undefined
    ? Response.json(result, { status: result.isError === true ? 400 : 200 })
    : Response.json({ refused, message }, { status: statuses.get(refused) ?? 400 })
}
const owner = (): Person => {
  const person = people.get('owner')
  if (person === undefined) throw new Error('Nobody has signed up')
  return person
}
beforeAll(() => {
  for (const name of ['owner', 'editor', 'commenter', 'viewer', 'stranger'] as const) {
    const { id, cookie } = staff.join(name)
    const keyFor = (scopes: ('read' | 'write')[]) => staff.people.allow(id, { scopes })
    people.set(name, { cookie, id, key: keyFor(['read', 'write']), readKey: keyFor(['read']) })
  }
})
const principalOf = (name: Role) => `member:${staff.home}:${people.get(name)?.id}`
/** A new board with one frame and everybody but the stranger on it. */
async function place(): Promise<Where> {
  const { id: board } = await said(await ask('/api/boards', 'POST', owner(), { title: 'Plan' }))
  for (const role of ['editor', 'commenter', 'viewer'] as const)
    await ask(`/api/boards/${board}/sharing`, 'POST', owner(), { principal: principalOf(role), role })
  const { parent: _none, locked: _free, ...box } = frame,
    asked = { revision: 0, says: 'Add', edits: [{ edit: 'addFrame', ...box }] },
    { change } = await said(await askWithKey(`/boards/${board}/edits`, 'POST', owner().key, asked)),
    kept = { board, frames: ['b_1'], title: 'Kept' },
    { id: template } = await said(await ask('/api/templates', 'POST', owner(), kept)),
    { id: folder } = await said(await ask('/api/folders', 'POST', owner(), { name: 'Work' }))
  return { board, change, template, folder, connection: '' }
}
const filled = (path: string, { board, template, folder }: Where) =>
  path
    .replace('/templates/:id', `/templates/${template}`)
    .replace(':template', template)
    .replace('/folders/:id', `/folders/${folder}`)
    .replace(':revision', '0')
    .replace(/:(?:board|id)\b/, board)
    .replace(':vote', 'v_none')
    .replace(':note', 'b_none')
    .replace(':object', 'b_1')
/** Whether an answer is about rights, and not about what was asked. */
async function isRefused(reply: Response): Promise<boolean> {
  if (![401, 403, 404].includes(reply.status)) return false
  const { error, refused = error.code, message = error.message } = await said(reply)
  return (
    ['forbidden', 'signed_out', 'not_allowed', 'not_there'].includes(refused) &&
    !message.startsWith('There is no such change')
  )
}
const may = (role: Role | 'stranger', needs: Needs): boolean =>
  needs === 'nobody' ||
  needs === 'person' ||
  (needs === 'keeper' ? role === 'owner' : role !== 'stranger' && atLeast(role, needs))
const everybody = ['stranger', ...roles] as const

/** Opens the board and gives the name of this window. */
async function windowOf(who: Person | undefined, board: string) {
  const stop = new AbortController(),
    reply = await app.request(`/api/boards/${board}/live?after=0`, {
      headers: { Cookie: who?.cookie ?? '' },
      signal: stop.signal,
    })
  const reader = reply.body?.getReader(),
    { value } = (await reader?.read()) ?? {},
    connection = /"connection":"([^"]+)"/.exec(new TextDecoder().decode(value))?.[1]
  const leave = async () => {
    stop.abort()
    await reader?.cancel().catch(() => undefined)
  }
  return { connection, leave }
}

const served = addressesOf(origin).filter((route) => !route.startsWith('ALL '))
test('every route, every action and every edit has a rule about who may use it', () => {
  const agents = actions.map(({ method, path }) => `${method} /v1${path}`)
  expect(served.filter((route) => !agents.includes(route)).toSorted()).toEqual(Object.keys(routes).toSorted())
  const open = boardType.edits.flatMap(({ name }) => (boardType.listed(name)?.role === 'editor' ? [] : [name]))
  expect(open.toSorted()).toEqual(forCommenters.toSorted())
})

/** Every row of every table, as text. */
async function everyRow(): Promise<readonly string[]> {
  const { db } = behind
  if (db === undefined) throw new Error('No database')
  const tables = await db.all<{ name: string }>(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1',
  )
  const rows: string[] = []
  for (const { name } of tables)
    for (const { row } of await db.all<{ row: string }>(`SELECT to_jsonb(t)::text AS row FROM ${name} t`))
      rows.push(`${name} ${row}`)
  return rows
}
// Before the long tests: one that runs out of time goes on writing, and that would look like a leak here.
test('an organization cannot see or change anything of another, whatever it asks for', {
  timeout: 60_000,
}, async () => {
  const { people: everybodyKnown, home } = staff,
    rival = everybodyKnown.organization('Rival'),
    { id, cookie } = everybodyKnown.person('Zoe', rival),
    keyFor = (scopes: ('read' | 'write')[]) => everybodyKnown.allow(id, { scopes }),
    zoe: Person = { id, cookie, key: keyFor(['read', 'write']), readKey: keyFor(['read']) }
  // Everything a board can have, with a word that no answer to Zoe may hold.
  const secret = 'Walrus',
    where = await place(),
    { board } = where,
    path = `/api/boards/${board}`
  const did = async (reply: Response | Promise<Response>) => {
    const { status } = await reply
    expect(status).toBe(200)
  }
  await did(ask(path, 'PATCH', owner(), { title: secret }))
  const edits = [
    { edit: 'renameFrame', id: 'b_1', label: secret },
    { edit: 'addComment', at: 'b_1', text: secret },
  ]
  await did(askWithKey(`/boards/${board}/edits`, 'POST', owner().key, { revision: 1, says: secret, edits }))
  await did(ask(`${path}/sharing`, 'POST', owner(), { principal: `organization:${home}`, role: 'editor' }))
  await did(ask(`${path}/filed`, 'PUT', owner(), { starred: true, folder: where.folder }))
  await did(ask(`${path}/versions/2`, 'PUT', owner(), { name: secret }))
  await did(ask(`${path}/timer`, 'POST', owner(), { do: 'start', seconds: 600 }))
  await did(ask(`${path}/vote`, 'POST', owner(), { frames: ['b_1'], each: 1 }))
  await did(ask(`${path}/round`, 'POST', owner()))
  await did(askWithKey(`/boards/${board}/private-notes/note`, 'POST', owner().key, { x: 0, y: 0, words: secret }))
  await did(ask('/api/templates', 'POST', owner(), { board, frames: ['b_1'], title: secret }))
  const { id: thrownAway } = await said(await ask('/api/boards', 'POST', owner(), { title: secret }))
  await did(ask(`/api/boards/${thrownAway}`, 'DELETE', owner()))
  const { connection = '', leave } = await windowOf(owner(), board),
    { id: hers } = await said(await ask('/api/boards', 'POST', zoe, { title: 'Hers' }))

  const theirs = new RegExp([secret, home, board, thrownAway, owner().id].join('|')),
    find = `/api/search?text=${secret}`
  expect(await (await ask(find, 'GET', owner())).text()).toMatch(board)
  const before = await everyRow(),
    answers: [asked: string, reply: Response][] = [
      ['search', await ask(find, 'GET', zoe)],
      ['search by an agent', await askWithKey('/boards', 'GET', zoe.key, { text: secret })],
    ]
  for (const [route, [needs, body]] of Object.entries(routes)) {
    const [method = '', at = ''] = route.split(' ')
    if (needs === 'nobody') continue
    for (const one of [board, thrownAway])
      answers.push([
        route,
        await ask(filled(at, { ...where, board: one }), method, zoe, body?.({ ...where, connection })),
      ])
  }
  for (const { name, method, path: at, tool } of actions) {
    const [, body] = tools[name],
      inPath = { board, template: where.template, note: 'b_none', object: 'b_1', change: where.change },
      named = Object.fromEntries(Object.entries(inPath).filter(([field]) => at.includes(`:${field}`)))
    answers.push([name, await askWithKey(filled(at, where), method, zoe.key, body?.(where))])
    if (tool !== false) answers.push([name, await askThroughMcp(name, zoe.key, { ...named, ...body?.(where) })])
  }
  // On a board of her own she can use nothing of theirs either, and she can make none for them.
  const { template, folder } = where,
    insert = { revision: 0, template }
  answers.push(
    ['theirs in a folder', await ask(`/api/boards/${hers}/filed`, 'PUT', zoe, { folder })],
    ['their template', await askWithKey(`/boards/${hers}/templates`, 'POST', zoe.key, insert)],
    ['a board for them', await ask('/api/boards', 'POST', zoe, { title: 'New', organization: home })],
    ['her board for them', await askWithKey('/boards', 'POST', zoe.key, { title: 'New', organization: home })],
  )
  for (const [asked, reply] of answers) expect(await reply.text(), asked).not.toMatch(theirs)
  for (const [asked, reply] of answers.slice(-4)) expect(reply.ok, asked).toBe(false)

  const after = await everyRow(),
    made = after.filter((row) => !before.includes(row))
  expect(before.filter((row) => !after.includes(row))).toEqual([])
  // What is new is all hers: boards, folders, templates.
  expect(made.length).toBeGreaterThan(3)
  for (const row of made) expect(row).not.toMatch(theirs)
  await leave()
})

test('a page gives each person what their role allows, and nobody anything without signing in', {
  timeout: 60_000,
}, async () => {
  for (const [route, [needs, body]] of Object.entries(routes)) {
    const [method = '', path = ''] = route.split(' ')
    if (needs === 'nobody') continue
    const where = await place()
    if (path.endsWith('/bring-back') || path === '/api/trash/:id')
      await ask(`/api/boards/${where.board}`, 'DELETE', owner())
    expect((await ask(filled(path, where), method, undefined, body?.(where))).status, `${route} signed out`).toBe(401)
    for (const role of everybody) {
      const who = people.get(role),
        name = `${route} as ${role}`
      if (path.endsWith('/live')) {
        const { connection, leave } = await windowOf(who, where.board)
        expect(connection !== undefined, name).toBe(may(role, needs))
        await leave()
        continue
      }
      const isSpoken = /\/(?:here|react|gather)$/.test(path),
        window = isSpoken ? await windowOf(who, where.board) : undefined,
        given = body?.({ ...where, connection: window?.connection ?? 'c_none' })
      const reply = await ask(filled(path, where), method, who, given)
      const same = role === 'stranger' && path.startsWith('/api/boards/:id') ? { ...where, board: 'a_none' } : undefined
      if (same !== undefined) {
        // Somebody else's board looks just like one that does not exist.
        const unknown = await ask(filled(path, same), method, who, given)
        expect([reply.status, await reply.clone().text()], name).toEqual([unknown.status, await unknown.text()])
      }
      expect(await isRefused(reply), name).toBe(!may(role, needs))
      await window?.leave()
    }
  }
})

test.each(['HTTP', 'MCP'])(
  'an agent gets what its person may through %s, and only reads with a key for reading',
  {
    timeout: 60_000,
  },
  async (way) => {
    for (const { name, method, path, scope, tool } of actions) {
      if (way === 'MCP' && tool === false) continue
      const [needs, body] = tools[name]
      const where = await place(),
        inPath = Object.fromEntries(
          path.split('/').flatMap((part) => (part.startsWith(':') ? [[part.slice(1), filled(part, where)]] : [])),
        ),
        asked = () =>
          way === 'HTTP'
            ? askWithKey(filled(path, where), method, key, body?.(where))
            : askThroughMcp(name, key, { ...inPath, ...body?.(where) })
      if (name === 'bring_back_board') await ask(`/api/boards/${where.board}`, 'DELETE', owner())
      let key = 'awb_none'
      expect((await asked()).status, name).toBe(401)
      for (const role of everybody) {
        key = people.get(role)?.readKey ?? ''
        expect(await isRefused(await asked()), `${name} as ${role} with a key for reading`).toBe(
          scope === 'write' || !may(role, needs),
        )
        key = people.get(role)?.key ?? ''
        const reply = await asked()
        // A template that does not exist is refused like one of somebody else.
        if (name === 'insert_template' && may(role, needs))
          expect((await said(reply)).message).toContain('no such template')
        else expect(await isRefused(reply), `${name} as ${role}`).toBe(!may(role, needs))
      }
    }
  },
)

test('each edit asks for its role, from a page and from an agent', { timeout: 60_000 }, async () => {
  const { board } = await place()
  for (const { name } of boardType.edits)
    for (const role of everybody) {
      const isAllowed = role !== 'stranger' && atLeast(role, forCommenters.includes(name) ? 'commenter' : 'editor')
      const who = people.get(role),
        fromPage = await ask(`/api/boards/${board}/changes`, 'POST', who, changed(name)),
        asked = { revision: 1, says: 'Try', edits: [{ edit: name }] },
        fromAgent = await askWithKey(`/boards/${board}/edits`, 'POST', who?.key ?? '', asked)
      for (const reply of [fromPage, fromAgent]) {
        const { refused, message } = await said(reply),
          isAboutRole = refused === 'not_there' || / needs (?:editor|commenter)$/.test(message)
        expect(isAboutRole, `${name} as ${role}: ${message}`).toBe(!isAllowed)
      }
    }
})
