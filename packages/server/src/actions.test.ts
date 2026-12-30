import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as inFolder } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createCanvas } from '@napi-rs/canvas'
import { afterAll, expect, test, vi } from 'vitest'
import { type ActionName, actions } from './actions.ts'
import { crew, mcp, type Said } from './crew.ts'
import { createWhiteboard } from './index.ts'

/**
 * Every action, done over MCP and over HTTP. A new one does not compile until it has an example here. The example
 * has to do what it says, may be sent twice, and is told to Agent Access. Who may do it is in access.test.ts.
 */
interface World {
  readonly board: string
  /** The change that put the frames there. The board is at revision 1. */
  readonly change: string
  readonly folder: string
  readonly template: string
  /** The ID of a private note. No two boards have the same. */
  readonly note: string
  /** What `first` gave. */
  readonly made: Said
}
type Call = (name: ActionName, input: object) => Promise<Said>
interface Example {
  /** What has to be there already. */
  readonly first?: (call: Call, world: World) => Promise<unknown>
  readonly input: (world: World) => object
  /** A part of the answer. */
  readonly gives: (world: World) => object
  /** What somebody finds out afterwards who asks this. Every action that changes something has it. */
  readonly leaves?: (world: World, given: Said) => readonly [name: ActionName, input: object, found: object]
  /** When it is sent once more: the same answer and nothing new, a refusal, or why another answer is right. */
  readonly again: 'same' | 'refused' | { readonly because: string }
}
const any = expect.anything(),
  containing = (part: object) => expect.objectContaining(part),
  list = (some: unknown[]) => expect.arrayContaining(some)
const newOne = { because: 'It makes another one, which its person can delete' }
const add = (id: string, label: string, x = 0) => ({ edit: 'addFrame', id, x, y: 0, width: 200, height: 100, label })
const readBack = ({ board }: { board: string }, found: object) => ['read_board', { board }, found] as const
const startVote: Example['first'] = async (call, { board }) =>
  (await call('start_vote', { board, frames: ['b_1'], each: 2 })).vote
const startNotes: Example['first'] = (call, { board }) => call('start_private_notes', { board })
const writeNote: Example['first'] = async (call, { board, note }) => {
  await call('start_private_notes', { board })
  await call('write_private_note', { board, id: note, x: 0, y: 300, words: 'Mine' })
}
const file = JSON.stringify({
  ...{ format: 'agent-whiteboard', version: 1 },
  board: {
    ...{ version: 1, title: 'From a file' },
    frames: [{ ...add('b_7', 'Kept'), edit: undefined, parent: null, clip: true, locked: false }],
  },
})

const examples: Readonly<Record<ActionName, Example>> = {
  list_boards: {
    input: () => ({ text: 'prepared' }),
    gives: ({ board, folder }) => ({
      boards: list([containing({ id: board, title: 'Prepared' })]),
      folders: list([containing({ id: folder })]),
    }),
    again: 'same',
  },
  create_board: {
    input: () => ({ title: 'New' }),
    gives: () => ({ board: any, revision: 0, address: expect.stringContaining('http://localhost:4400/#a_') }),
    leaves: (_, { board }) => readBack({ board }, { title: 'New', yourRole: 'owner', frames: [] }),
    again: newOne,
  },
  read_object: {
    input: ({ board }) => ({ board, object: 'b_1' }),
    gives: ({ board }) => ({ board, revision: 1, item: { id: 'b_1', label: 'Start' } }),
    again: 'same',
  },
  read_board: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ title: 'Prepared', yourRole: 'owner', mayEdit: true, revision: 1, frames: [{ id: 'b_1' }] }),
    again: 'same',
  },
  list_comments: {
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, comments: [{ text: 'Too early?', open: true }] }),
    again: 'same',
  },
  list_edits: {
    input: () => ({ names: ['moveFrame'] }),
    gives: () => ({ edits: [{ edit: 'moveFrame', input: { required: list(['id', 'x', 'y']) } }] }),
    again: 'same',
  },
  edit_board: {
    input: ({ board }) => ({
      ...{ board, revision: 1, says: 'Add and move', changeId: 'once' },
      edits: [add('b_3', 'Third', 900), { edit: 'moveFrame', id: 'b_1', x: 40, y: 20 }],
    }),
    gives: () => ({ revision: 2, change: any, made: ['b_3'] }),
    leaves: (world) =>
      readBack(world, { revision: 2, frames: list([containing({ id: 'b_1', x: 40 }), containing({ id: 'b_3' })]) }),
    again: 'same',
  },
  undo_change: {
    input: ({ board, change }) => ({ board, change, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: (world) => readBack(world, { revision: 2, frames: [] }),
    again: 'same',
  },
  board_history: {
    input: ({ board }) => ({ board }),
    gives: ({ change }) => ({ changes: [{ id: change, revision: 1, says: 'Prepare', via: 'agent' }] }),
    again: 'same',
  },
  rename_board: {
    input: ({ board }) => ({ board, title: 'Renamed' }),
    gives: ({ board }) => ({ board, title: 'Renamed' }),
    leaves: (world) => readBack(world, { title: 'Renamed', revision: 1 }),
    again: 'same',
  },
  duplicate_board: {
    input: ({ board }) => ({ board, title: 'Second' }),
    gives: () => ({ board: any, revision: 0 }),
    leaves: (_, { board }) =>
      readBack({ board }, { title: 'Second', frames: list([containing({ label: 'Start' })]), comments: [] }),
    again: newOne,
  },
  list_versions: {
    first: (call, { board }) => call('name_version', { board, name: 'Before' }),
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, versions: [{ revision: 1, name: 'Before' }] }),
    again: 'same',
  },
  name_version: {
    input: ({ board }) => ({ board, name: 'Agreed', version: 1 }),
    gives: () => ({ version: 1, name: 'Agreed' }),
    leaves: ({ board }) => ['list_versions', { board }, { versions: [{ revision: 1, name: 'Agreed' }] }],
    again: 'same',
  },
  compare_versions: {
    input: ({ board }) => ({ board, from: 0 }),
    gives: () => ({ from: 0, to: 1, changes: list([containing({ id: 'b_1', kind: 'added' })]) }),
    again: 'same',
  },
  restore_version: {
    input: ({ board }) => ({ board, version: 0, revision: 1, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: (world) => readBack(world, { revision: 2, frames: [] }),
    again: 'same',
  },
  read_meeting: {
    first: (call, { board }) => call('set_timer', { board, do: 'start', seconds: 60 }),
    input: ({ board }) => ({ board }),
    gives: () => ({ timer: { running: true, length: 60_000 }, vote: null }),
    again: { because: 'The time runs' },
  },
  set_timer: {
    input: ({ board }) => ({ board, do: 'start', seconds: 60 }),
    gives: () => ({ timer: { running: true, length: 60_000 } }),
    leaves: ({ board }) => ['read_meeting', { board }, { timer: { running: true, length: 60_000 } }],
    again: { because: 'The timer starts anew' },
  },
  start_vote: {
    input: ({ board }) => ({ board, frames: ['b_1'], each: 2 }),
    gives: () => ({ vote: { state: 'open', each: 2, frames: ['b_1'] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: { state: 'open' } }],
    again: 'refused',
  },
  close_vote: {
    first: startVote,
    input: ({ board, made }) => ({ board, vote: made.id }),
    gives: () => ({ vote: { state: 'closed', totals: [{ frame: 'b_1', label: 'Start' }] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: { state: 'closed' } }],
    again: 'same',
  },
  start_private_notes: {
    input: ({ board }) => ({ board }),
    gives: () => ({ privateNotes: { notes: [] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { privateNotes: { notes: [] } }],
    again: 'same',
  },
  write_private_note: {
    first: startNotes,
    input: ({ board, note }) => ({ board, id: note, x: 0, y: 300, words: 'Mine' }),
    gives: ({ note }) => ({ id: note }),
    leaves: ({ board, note }) => ['read_meeting', { board }, { privateNotes: { notes: [{ id: note, x: 0, y: 300 }] } }],
    again: 'same',
  },
  delete_private_note: {
    first: writeNote,
    input: ({ board, note }) => ({ board, note }),
    gives: () => ({ privateNotes: { notes: [] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { privateNotes: { notes: [] } }],
    again: 'same',
  },
  reveal_private_notes: {
    first: writeNote,
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 2 }),
    leaves: ({ board, note }) => ['read_board', { board, ids: [note] }, { frames: [{ id: note, label: 'Mine' }] }],
    again: 'refused',
  },
  export_svg: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ leftOut: [], svg: expect.stringMatching(/viewBox="0 0 248 148"/) }),
    again: 'same',
  },
  look_at_board: {
    input: ({ board }) => ({ board, ids: ['b_1'], size: 200 }),
    gives: () => ({ revision: 1, region: { width: any }, scale: any }),
    again: 'same',
  },
  check_board: {
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, findings: list([containing({ fault: 'overlap', ids: ['b_2', 'b_1'] })]) }),
    again: 'same',
  },
  plan_layout: {
    input: ({ board }) => ({ board, ids: ['b_1', 'b_2'], layout: 'grid' }),
    gives: () => ({ revision: 1, frames: list([containing({ id: 'b_2', x: any })]) }),
    again: 'same',
  },
  export_file: {
    input: ({ board }) => ({ board, format: 'board' }),
    gives: () => ({ name: any, text: expect.stringContaining('Start'), leftOut: any }),
    again: 'same',
  },
  read_picture: {
    input: ({ board }) => ({ board, frame: 'b_p' }),
    gives: () => ({ revision: 1, type: 'image/png', data: photo, across: 40, alt: 'Two halves' }),
    again: 'same',
  },
  open_board_file: {
    input: () => ({ file }),
    gives: () => ({ board: any, revision: 0 }),
    leaves: (_, { board }) => readBack({ board }, { title: 'From a file', frames: [{ label: 'Kept' }] }),
    again: newOne,
  },
  import_file: {
    input: ({ board }) => ({ board, kind: 'table', source: 'Name,Age\nAnn,41', label: 'People', changeId: 'once' }),
    gives: () => ({ revision: 2 }),
    leaves: ({ board }) => ['read_board', { board, text: 'Ann' }, { frames: [{ label: 'People' }] }],
    again: 'same',
  },
  upload_picture: {
    input: () => ({ data: photo }),
    gives: () => ({ upload: expect.stringMatching(/^p_/) }),
    leaves: ({ board }, { upload }) => [
      'edit_board',
      {
        board,
        revision: 1,
        says: 'x',
        edits: [{ edit: 'insertPicture', upload, x: 0, y: 900, width: 50, label: 'P' }],
      },
      { revision: 2 },
    ],
    again: { because: 'It is kept once more for a few minutes' },
  },
  remove_hidden_part: {
    input: ({ board }) => ({ board, revision: 1, frame: 'b_p', changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: ({ board }) => ['read_picture', { board, frame: 'b_p' }, { across: 20, alt: 'Two halves' }],
    again: 'same',
  },
  list_templates: {
    input: () => ({}),
    gives: ({ template }) => ({
      ready: list([containing({ template: 'kanban' })]),
      kept: list([containing({ template, title: 'Kept' })]),
    }),
    again: 'same',
  },
  insert_template: {
    input: ({ board, template }) => ({ board, revision: 1, template, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any, made: [any] }),
    leaves: ({ board }, { made }) => ['read_board', { board, ids: made }, { frames: [{ label: 'Start' }] }],
    again: 'same',
  },
  save_template: {
    input: ({ board }) => ({ board, frames: ['b_2'], title: 'Mine' }),
    gives: () => ({ template: any }),
    leaves: (_, { template }) => ['list_templates', {}, { kept: list([containing({ template, title: 'Mine' })]) }],
    again: newOne,
  },
  delete_template: {
    input: ({ template }) => ({ template }),
    gives: () => ({}),
    leaves: ({ template }) => ['delete_template', { template }, { refused: 'not_there' }],
    again: 'refused',
  },
  list_people: {
    input: ({ board }) => ({ board }),
    gives: () => ({ people: [{ role: 'owner', isHere: false }] }),
    again: 'same',
  },
  show_reaction: {
    input: ({ board }) => ({ board, emoji: '👍', at: { x: 0, y: 0 } }),
    gives: () => ({ people: [] }),
    again: { because: 'It is shown once more, and nothing is kept' },
  },
  show_place: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ people: [] }),
    again: { because: 'It is shown once more, and nothing is kept' },
  },
  clear_vote: {
    first: startVote,
    input: ({ board, made }) => ({ board, vote: made.id }),
    gives: () => ({}),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: null }],
    again: 'refused',
  },
  file_board: {
    input: ({ board, folder }) => ({ board, starred: true, folder }),
    gives: ({ board, folder }) => ({ board, starred: true, folder }),
    leaves: ({ board, folder }) => ['list_boards', { folder }, { boards: [{ id: board, starred: true }] }],
    again: 'same',
  },
  change_folder: {
    input: ({ folder }) => ({ do: 'rename', folder, name: 'Other' }),
    gives: ({ folder }) => ({ folder, name: 'Other' }),
    leaves: ({ folder }) => ['list_boards', {}, { folders: list([containing({ id: folder, name: 'Other' })]) }],
    again: 'same',
  },
  trash_board: {
    input: ({ board }) => ({ board }),
    gives: ({ board }) => ({ board, isInTrash: true }),
    leaves: ({ board }) => ['read_board', { board }, { refused: 'not_there' }],
    again: 'refused',
  },
  list_trash: {
    first: (call, { board }) => call('trash_board', { board }),
    input: () => ({}),
    gives: ({ board }) => ({ boards: list([containing({ id: board })]) }),
    again: 'same',
  },
  bring_back_board: {
    first: (call, { board }) => call('trash_board', { board }),
    input: ({ board }) => ({ board }),
    gives: ({ board }) => ({ board, address: `http://localhost:4400/#${board}` }),
    leaves: (world) => readBack(world, { revision: 1 }),
    again: 'refused',
  },
}

const origin = 'http://localhost:4400',
  { people, join } = crew(origin),
  { app, close } = createWhiteboard({ database: ':memory:', origin, people })
afterAll(close)
const trace = randomUUID(),
  headers = { 'X-Kit-Trace': trace }
const paint = createCanvas(40, 20)
paint.getContext('2d').fillRect(0, 0, 20, 20)
const photo = (await paint.encode('png')).toString('base64')

const overMcp = (key: string): Call => {
  const agent = mcp(app, key, headers)
  return async (name, input) => (await agent.call(name, input)).structuredContent
}
const overHttp =
  (key: string): Call =>
  async (name, input) => {
    const action = actions.find((one) => one.name === name),
      rest = new Map(Object.entries(input))
    const path = action?.path.replaceAll(/:(\w+)/g, (_, field: string) => {
      const value = String(rest.get(field))
      rest.delete(field)
      return encodeURIComponent(value)
    })
    const inQuery = action?.method === 'GET',
      text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value)),
      query = new URLSearchParams([...rest].map(([field, value]) => [field, text(value)]))
    const reply = await app.request(`/v1${path}${inQuery ? `?${query}` : ''}`, {
      method: action?.method ?? 'GET',
      headers: { ...headers, Authorization: `Bearer ${key}` },
      ...(inQuery ? {} : { body: JSON.stringify(Object.fromEntries(rest)) }),
    })
    const about = reply.headers.get('Board-Picture')
    return about === null ? reply.json() : JSON.parse(about)
  }

let turn = 0
/** Everything that the examples use, for a person who has nothing else. */
async function prepare({ first }: Example) {
  const key = people.allow(join(`ann${++turn}`).id),
    ask = overMcp(key)
  const must: Call = async (name, input) => {
    const given = await ask(name, input)
    if ('refused' in given) throw new Error(`${name}: ${given.message}`)
    return given
  }
  const { board } = await must('create_board', { title: 'Prepared' }),
    { upload } = await must('upload_picture', { data: photo })
  const { change } = await must('edit_board', {
    ...{ board, revision: 0, says: 'Prepare' },
    edits: [
      ...[add('b_1', 'Start'), add('b_2', 'End', 150)],
      { edit: 'insertPicture', id: 'b_p', upload, x: 0, y: 300, width: 200, label: 'Photo', alt: 'Two halves' },
      { edit: 'setPicture', id: 'b_p', crop: { x: 20, y: 0, width: 20, height: 20 } },
      { edit: 'addComment', at: 'b_1/0.25/0.5', text: 'Too early?' },
    ],
  })
  const { template } = await must('save_template', { board, frames: ['b_1'], title: 'Kept' }),
    { folder } = await must('change_folder', { do: 'add', name: 'Work' }),
    world = { board, change, template, folder, note: `b_note${turn}`, made: undefined }
  return { key, ask, world: { ...world, made: await first?.(must, world) } }
}

test('every action that changes something is asked about afterwards', () => {
  const nothingStays: readonly ActionName[] = ['show_reaction', 'show_place']
  const silent = actions.filter(({ name, reads }) => !reads && examples[name].leaves === undefined)
  expect(silent.map(({ name }) => name).toSorted()).toEqual(nothingStays.toSorted())
})

const ways = actions.flatMap(({ name, isTool }) => [
  ...(isTool === false ? [] : [{ name, way: 'MCP', over: overMcp }]),
  { name, way: 'HTTP', over: overHttp },
])
test.each(ways)('$name does what it says over $way, also when it is sent twice', async ({ name, over }) => {
  const example = examples[name],
    { key, ask, world } = await prepare(example),
    call = over(key),
    input = example.input(world)
  const started = people.actions.length,
    given = await call(name, input)
  expect(given).toMatchObject(example.gives(world))
  // Told once, with nothing that somebody wrote.
  const item = 'board' in input ? world.board : (given.board ?? null)
  expect(people.actions.slice(started)).toEqual([
    containing({ action: name, outcome: 'ok', trace, item, ms: expect.any(Number) }),
  ])

  const [question, about, found] = example.leaves?.(world, given) ?? []
  if (question !== undefined && about !== undefined) expect(await ask(question, about)).toMatchObject(found ?? {})

  const now = () => ask('read_board', { board: world.board }),
    before = await now(),
    twice = await call(name, input)
  if (example.again === 'same') expect(twice).toEqual(given)
  if (example.again === 'refused') expect(twice).toMatchObject({ refused: any })
  expect(await now()).toEqual(before)
})

const told = async (work: () => Promise<unknown>) => {
  const started = people.actions.length
  await work()
  return people.actions.slice(started)
}
test.each([
  ['MCP', overMcp],
  ['HTTP', overHttp],
])('Agent Access hears once of each call that is refused over %s, and nothing that somebody wrote', async (_, over) => {
  const { world } = await prepare({ input: () => ({}), gives: () => ({}), again: 'same' }),
    { board } = world,
    stranger = join(`stranger${++turn}`)
  const call = over(people.allow(stranger.id)),
    reader = over(people.allow(stranger.id, { scopes: ['read'] }))
  const refused = { outcome: 'refused', person: stranger.id, trace }
  for (const [ask, name, input, item] of [
    [call, 'read_board', { board }, board],
    [call, 'read_board', { board, after: 'secret words' }, board],
    [call, 'rename_board', { board: 'secret-words', title: 'secret words' }, null],
    [reader, 'create_board', { title: 'secret words' }, null],
  ] as const) {
    const heard = await told(async () => expect(await ask(name, input)).toMatchObject({ refused: any }))
    expect(heard).toEqual([containing({ ...refused, action: name, item })])
    expect(JSON.stringify(heard)).not.toMatch(/secret.words/)
  }
})
test('Agent Access hears of an action that broke', async () => {
  const folder = mkdtempSync(inFolder(tmpdir(), 'whiteboard-')),
    database = inFolder(folder, 'boards.db'),
    broken = createWhiteboard({ database, origin, people }),
    file = new DatabaseSync(database)
  file.exec("CREATE TRIGGER no BEFORE INSERT ON boards BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  file.close()
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
  const key = people.allow(join('eve').id),
    asked = { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: '{"title":"New"}' }
  const heard = await told(async () => expect((await broken.app.request('/v1/boards', asked)).status).toBe(500))
  expect(heard).toEqual([containing({ action: 'create_board', outcome: 'failed', item: null })])
  await broken.close()
  rmSync(folder, { recursive: true })
})
test('the server waits until Agent Access knows what agents did, and then has stopped', async () => {
  let hears = (): void => undefined
  const slow = new Promise<void>((resolve) => {
    hears = resolve
  })
  const server = createWhiteboard({ database: ':memory:', origin, people: { ...people, recorded: () => slow } })
  let hasStopped = false
  const stopping = server.close().then(() => {
    hasStopped = true
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(hasStopped).toBe(false)
  hears()
  await stopping
})
