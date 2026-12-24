import { atLeast, board as boardType, type Role, refuse, roles } from '@agent-whiteboard/engine'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { actions } from './actions.ts'
import { createWhiteboard } from './index.ts'
import { statusOf } from './refusals.ts'

const origin = 'http://localhost:4400',
  { app, close } = createWhiteboard({ database: ':memory:', origin })
afterAll(close)

type Needs = 'nobody' | 'person' | 'keeper' | Role
interface Where {
  readonly board: string
  /** A change of the owner, and the owner, whom nobody else may take off the board. */
  readonly change: string
  readonly member: string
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
  'POST /api/sign-up': ['nobody'],
  'POST /api/sign-in': ['nobody'],
  'POST /api/sign-out': ['person'],
  'POST /api/invites/accept': ['person', () => ({ invite: 'none' })],
  'GET /api/keys': ['person'],
  'POST /api/keys': ['person', () => ({ name: 'Claude', edits: true })],
  'DELETE /api/keys/:id': ['person'],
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
  'GET /api/boards/:id/members': ['viewer'],
  'POST /api/boards/:id/members': ['owner', () => ({ email: 'viewer@example.com', role: 'viewer' })],
  'DELETE /api/boards/:id/members/:person': ['owner'],
  'DELETE /api/boards/:id/invites': ['owner', () => ({ email: 'nobody@example.com' })],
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
const tools: Readonly<Record<string, Rule>> = {
  list_boards: ['person'],
  create_board: ['person', () => ({ title: 'New' })],
  read_board: ['viewer'],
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
  const { result } = await read(reply),
    [, refused, message] = /^Refused \((\w+)\): (.*)$/s.exec(result.content.at(-1).text) ?? []
  return refused === undefined
    ? Response.json(result, { status: result.isError === true ? 400 : 200 })
    : Response.json({ refused, message }, { status: statusOf(refuse(refused, message ?? '')) })
}
// biome-ignore lint/suspicious/noExplicitAny: each caller looks at the part it asked for
const read = async (reply: Response): Promise<any> => reply.json()

const owner = (): Person => {
  const person = people.get('owner')
  if (person === undefined) throw new Error('Nobody has signed up')
  return person
}
beforeAll(async () => {
  let invite: string | undefined
  for (const name of ['owner', 'editor', 'commenter', 'viewer', 'stranger'] as const) {
    if (name !== 'owner') {
      const home = (await read(await ask('/api/boards', 'POST', owner(), { title: 'Home' }))).id
      const asked = { email: `${name}@example.com`, role: 'viewer' }
      const link = (await read(await ask(`/api/boards/${home}/members`, 'POST', owner(), asked))).invite
      invite = new URL(link).searchParams.get('invite') ?? ''
    }
    const signed = await ask('/api/sign-up', 'POST', undefined, {
      ...{ name, email: `${name}@example.com`, password: 'long enough 1', invite },
    })
    const person = { cookie: signed.headers.get('Set-Cookie')?.split(';')[0] ?? '', id: '', key: '', readKey: '' }
    const keyFor = async (edits: boolean) =>
      (await read(await ask('/api/keys', 'POST', person, { name: 'Claude', edits }))).key
    people.set(name, {
      ...person,
      id: (await read(await ask('/api/me', 'GET', person))).person.id,
      key: await keyFor(true),
      readKey: await keyFor(false),
    })
  }
})
/** A new board with one frame and everybody but the stranger on it. */
async function place(): Promise<Where> {
  const { id: board } = await read(await ask('/api/boards', 'POST', owner(), { title: 'Plan' }))
  for (const role of ['editor', 'commenter', 'viewer'])
    await ask(`/api/boards/${board}/members`, 'POST', owner(), { email: `${role}@example.com`, role })
  const { parent: _none, locked: _free, ...box } = frame,
    asked = { revision: 0, says: 'Add', edits: [{ edit: 'addFrame', ...box }] },
    { change } = await read(await askWithKey(`/boards/${board}/edits`, 'POST', owner().key, asked)),
    kept = { board, frames: ['b_1'], title: 'Kept' },
    { id: template } = await read(await ask('/api/templates', 'POST', owner(), kept)),
    { id: folder } = await read(await ask('/api/folders', 'POST', owner(), { name: 'Work' }))
  return { board, change, member: owner().id, template, folder, connection: '' }
}
const filled = (path: string, { board, member, template, folder }: Where) =>
  path
    .replace('/templates/:id', `/templates/${template}`)
    .replace(':template', template)
    .replace('/folders/:id', `/folders/${folder}`)
    .replace(':revision', '0')
    .replace(/:(?:board|id)\b/, board)
    .replace(':person', member)
    .replace(':vote', 'v_none')
    .replace(':note', 'b_none')
/** Whether an answer is about rights, and not about what was asked. */
async function isRefused(reply: Response): Promise<boolean> {
  if (![401, 403, 404].includes(reply.status)) return false
  const { refused, message } = await read(reply)
  return ['signed_out', 'not_allowed', 'not_there'].includes(refused) && !message.startsWith('There is no such change')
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

const served = [...new Set(app.routes.map(({ method, path }) => `${method} ${path}`))].filter(
  (route) => !route.startsWith('ALL '),
)
test('every route, every action and every edit has a rule about who may use it', () => {
  const agents = actions.map(({ method, path }) => `${method} /v1${path}`)
  expect(served.filter((route) => !agents.includes(route)).toSorted()).toEqual(Object.keys(routes).toSorted())
  expect(actions.map(({ name }) => name).toSorted()).toEqual(Object.keys(tools).toSorted())
  const open = boardType.edits.flatMap(({ name }) => (boardType.listed(name)?.role === 'editor' ? [] : [name]))
  expect(open.toSorted()).toEqual(forCommenters.toSorted())
})

test('a page gives each person what their role allows, and nobody anything without signing in', {
  timeout: 60_000,
}, async () => {
  for (const [route, [needs, body]] of Object.entries(routes)) {
    const [method = '', path = ''] = route.split(' ')
    if (needs === 'nobody' || path === '/api/sign-out' || path === '/api/invites/accept') continue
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
    for (const { name, method, path, reads, isTool } of actions) {
      if (way === 'MCP' && isTool === false) continue
      const [needs, body] = tools[name] ?? ['nobody']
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
          !reads || !may(role, needs),
        )
        key = people.get(role)?.key ?? ''
        const reply = await asked()
        // A template that does not exist is refused like one of somebody else.
        if (name === 'insert_template' && may(role, needs))
          expect((await read(reply)).message).toContain('no such template')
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
        const { refused, message } = await read(reply),
          isAboutRole = refused === 'not_there' || / needs (?:editor|commenter)$/.test(message)
        expect(isAboutRole, `${name} as ${role}: ${message}`).toBe(!isAllowed)
      }
    }
})
