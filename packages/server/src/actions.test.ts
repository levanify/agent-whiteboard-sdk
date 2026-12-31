import { randomUUID } from 'node:crypto'
import { afterAll, expect, test, vi } from 'vitest'
import { type ActionName, actions } from './actions/index.ts'
import { crew, mcp } from './crew.ts'
import { add, any, type Call, containing, type Example, examples, photo } from './examples.testing.ts'
import { opened } from './opened.testing.ts'

const breaks = vi.hoisted(() => ({ now: false }))
vi.mock(import('./rules/tokens.ts'), async (original) => {
  const { newId } = await original()
  return {
    newId: (prefix) => {
      if (breaks.now) throw new Error('No answer from 10.0.0.7')
      return newId(prefix)
    },
  }
})

const origin = 'http://localhost:4400',
  { people, join } = crew(origin),
  { app, close } = await opened({ origin, people })
afterAll(close)
const trace = randomUUID(),
  headers = { 'X-Kit-Trace': trace }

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
  const silent = actions.filter(({ name, scope }) => scope === 'write' && examples[name].leaves === undefined)
  expect(silent.map(({ name }) => name).toSorted()).toEqual(nothingStays.toSorted())
})

const ways = actions.flatMap(({ name, tool }) => [
  ...(tool === false ? [] : [{ name, way: 'MCP', over: overMcp }]),
  { name, way: 'HTTP', over: overHttp },
])
test.each(ways)('$name does what it says over $way, also when it is sent twice', async ({ name, over }) => {
  const example = examples[name],
    { key, ask, world } = await prepare(example),
    call = over(key),
    input = example.input(world),
    logged = vi.spyOn(console, 'error')
  const started = people.actions.length,
    given = await call(name, input)
  expect(given).toMatchObject(example.gives(world))
  // Such as that its answer is not as its schema says.
  expect(logged.mock.calls).toEqual([])
  logged.mockRestore()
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
test('Agent Access hears of an action that broke, and the agent does not hear what is behind it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  breaks.now = true
  const key = people.allow(join('eve').id),
    asked = { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: '{"title":"New"}' },
    failed = containing({ action: 'create_board', outcome: 'failed', item: null })
  const heard = await told(async () => {
    const reply = await app.request('/v1/boards', asked)
    expect([reply.status, await reply.text()]).toEqual([500, expect.stringContaining('Something went wrong')])
    const { isError, content } = await mcp(app, key).call('create_board', { title: 'New' })
    expect([isError, content]).toEqual([true, [{ type: 'text', text: 'Something went wrong here. Try again' }]])
  })
  expect(heard).toEqual([failed, failed])
  expect(JSON.stringify(logged.mock.calls.map(String))).toContain('10.0.0.7')
  breaks.now = false
  logged.mockRestore()
})
test('the server waits until Agent Access knows what agents did, and then has stopped', async () => {
  let hears = (): void => undefined
  const slow = new Promise<void>((resolve) => {
    hears = resolve
  })
  const server = await opened({ origin, people: { ...people, recorded: () => slow } })
  let hasStopped = false
  const stopping = server.close().then(() => {
    hasStopped = true
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(hasStopped).toBe(false)
  hears()
  await stopping
})
