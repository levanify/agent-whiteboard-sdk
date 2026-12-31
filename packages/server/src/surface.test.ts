import { afterAll, expect, test, vi } from 'vitest'
import { crew } from './crew.ts'
import { addressesOf } from './edge/addresses.testing.ts'
import { version } from './edge/version.ts'
import { opened } from './opened.testing.ts'
import { inOrder } from './schema-record.testing.ts'

/**
 * What programs and agents see of a server, written out in ../fixtures/surface: all tools, the description of the HTTP
 * API, every address with every method, and the answers to requests that are wrong in some way. Update these with
 * `-u` only when the change is meant, and say so in the changelog.
 */
const origin = 'http://localhost:4400',
  { people, join } = crew(origin),
  { app, close } = await opened({ origin, people })
afterAll(close)
const ann = join('ann'),
  key = people.allow(ann.id),
  page = { Cookie: ann.cookie, Origin: origin },
  agent = { Authorization: `Bearer ${key}` },
  json = { 'Content-Type': 'application/json' }
const file = (name: string) => `../fixtures/surface/${name}.txt`,
  pretty = (value: unknown) => `${JSON.stringify(inOrder(value), null, 1).replaceAll(version, 'VERSION')}\n`

type Headers = Readonly<Record<string, string>>
const send = async (method: string, path: string, headers: Headers, body?: string): Promise<Response> =>
  app.request(path, { method, headers, ...(body === undefined ? {} : { body }) })
/** An answer in one line. What was made is not told, because its IDs are always others. */
async function told(reply: Response): Promise<string> {
  const type = reply.headers.get('Content-Type') ?? 'nothing'
  if (reply.ok) {
    await reply.body?.cancel()
    return `${reply.status} ${type}`
  }
  return `${reply.status} ${(await reply.text()).replaceAll(/\s+/g, ' ').slice(0, 300)}`
}
/** The same answers together, each with what was asked. */
function grouped(asked: readonly (readonly [what: string, answer: string])[]): string {
  const by = Map.groupBy(asked, ([, answer]) => answer)
  return Array.from(by, ([answer, all]) => `  ${answer}\n    ${all.map(([what]) => what).join(' · ')}`).join('\n')
}

const rpc = (method: string, params: object = {}) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  accept = { Accept: 'application/json, text/event-stream' },
  hello = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
const mcp = (body: string, headers: Headers = {}) =>
  send('POST', '/mcp', { ...agent, ...json, ...accept, ...headers }, body)

test('all that an agent hears of the tools is as it was', async () => {
  const answers = []
  for (const [method, params] of [['initialize', hello], ['tools/list'], ['resources/list'], ['prompts/list']] as const)
    answers.push(await (await mcp(rpc(method, params))).json())
  await expect(pretty(answers)).toMatchFileSnapshot(file('tools'))
})
test('the description of the HTTP API is as it was', async () => {
  await expect(pretty(await (await send('GET', '/v1/openapi.json', {})).json())).toMatchFileSnapshot(file('openapi'))
})

/** The only place here that knows how routes are written. */
const routes = addressesOf(origin)
  .filter((route) => !route.startsWith('ALL '))
  .toSorted()
const paths = [...new Set(routes.map((route) => route.slice(route.indexOf(' ') + 1)))],
  elsewhere = [
    '/',
    '/api',
    '/api/none',
    '/api/boards/',
    '/v1',
    '/v1/none',
    '/v1/boards/',
    '/fonts/none.ttf',
    '/healthz/',
    '/mcp',
    '/none',
  ]
test('every address answers every method as it did', { timeout: 60_000 }, async () => {
  const lines: string[] = []
  for (const path of [...paths, ...elsewhere]) {
    const at = path.replaceAll(/:\w+/g, 'none'),
      isForAgents = at === '/mcp' || at.startsWith('/v1'),
      asked: (readonly [string, string])[] = []
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
      for (const [who, headers] of [
        ['nobody', { Origin: origin }],
        [isForAgents ? 'an agent' : 'a person', isForAgents ? agent : page],
      ] as const) {
        const body = ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : '{}'
        asked.push([`${method} by ${who}`, await told(await send(method, at, { ...headers, ...json }, body))])
      }
    lines.push(path, grouped(asked), '')
  }
  await expect(`${[...routes, '', ...lines].join('\n')}\n`).toMatchFileSnapshot(file('routes'))
})

const made: { id: string } = await (await send('POST', '/api/boards', { ...page, ...json }, '{"title":"Plan"}')).json(),
  board = `/api/boards/${made.id}`,
  letters = (count: number) => 'x'.repeat(count),
  box = { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 200, height: 100, label: 'Start', clip: false }
for (const [path, body] of [
  ['edits', { revision: 0, says: 'Add', edits: [box] }],
  ['private-notes', {}],
] as const)
  expect(
    (await send('POST', `/v1/boards/${made.id}/${path}`, { ...agent, ...json }, JSON.stringify(body))).status,
  ).toBe(200)
const odd: Readonly<Record<string, unknown>> = {
  ...{
    nothing: undefined,
    null: null,
    5: 5,
    '-1': -1,
    1.5: 1.5,
    '"1"': '1',
    true: true,
    'an object': {},
    'a list': [],
  },
  ...{
    'no words': '',
    'a space': ' ',
    words: ' words ',
    'half a letter': '\ud800',
    'letter zero': '\u0000',
    '[1]': [1],
    '["b_1"]': ['b_1'],
  },
  ...Object.fromEntries([7, 8, 100, 101, 120, 121, 200, 201].map((count) => [`${count} letters`, letters(count)])),
  ...{ '["201 letters"]': [letters(201)], '1001 IDs': Array.from({ length: 1001 }, (_, n) => `b_${n}`) },
}
/** Requests that a page makes, with a right body. */
const bodies: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'POST /api/boards': { title: 'New', organization: undefined },
  'POST /api/templates': { board: made.id, frames: ['b_1'], title: 'Mine' },
  'POST /api/folders': { name: 'Work' },
  'PATCH /api/folders/f_none': { name: 'Work' },
  [`PATCH ${board}`]: { title: 'Plan' },
  [`POST ${board}/duplicate`]: { title: 'Copy', revision: 0 },
  [`PUT ${board}/filed`]: { starred: true, folder: null },
  [`PUT ${board}/seen-comments`]: { ids: [] },
  [`PUT ${board}/versions/0`]: { name: 'First' },
  [`POST ${board}/file`]: { format: 'board', pages: 'one', clear: true, ids: ['b_1'] },
  [`POST ${board}/changes`]: {
    ...{ changeId: 'change-1', baseRevision: 1, connection: 'c_none', says: 'Lock it' },
    edits: [{ edit: 'lockFrame', version: 1, recorded: { kind: 'locked', id: 'b_1', before: false, after: true } }],
  },
  [`POST ${board}/undo`]: { changeId: 'undo-1-1', connection: 'c_none', undoes: 'h_none' },
  [`POST ${board}/here`]: { connection: 'c_none', here: { chosen: [] } },
  [`POST ${board}/react`]: { connection: 'c_none', emoji: '👍', at: { x: 0, y: 0 } },
  [`POST ${board}/gather`]: { connection: 'c_none' },
  [`POST ${board}/timer`]: { do: 'start', seconds: 60 },
  [`POST ${board}/ballot`]: { vote: 'v_none', votes: [] },
  [`POST ${board}/private-note`]: { round: 'r_none', id: 'b_9', x: 0, y: 0, words: 'Mine' },
  // Last, because a vote stays open and an earlier version has no frame.
  [`POST ${board}/vote`]: { frames: ['b_1'], each: 1 },
  [`POST ${board}/restore`]: { revision: 0, changeId: 'restore-1' },
}
const plainly = (text: string) => text.replaceAll(made.id, 'BOARD')
test('a page hears of a wrong body what it heard before', { timeout: 60_000 }, async () => {
  const lines: string[] = []
  for (const [route, right] of Object.entries(bodies)) {
    const [method = '', path = ''] = route.split(' '),
      ask = async (body: string) => plainly(await told(await send(method, path, { ...page, ...json }, body)))
    lines.push(plainly(route))
    const whole: (readonly [string, string])[] = [['right', await ask(JSON.stringify(right))]]
    for (const body of ['', '{', '{}', '[]', 'null', '"words"', '{"more":1}'])
      whole.push([body || 'no body', await ask(body)])
    whole.push(['one more field', await ask(JSON.stringify({ ...right, more: 1 }))])
    lines.push(grouped(whole))
    for (const field of Object.keys(right)) {
      const asked: (readonly [string, string])[] = []
      for (const [what, value] of Object.entries(odd))
        asked.push([what, await ask(JSON.stringify({ ...right, [field]: value }))])
      lines.push(` ${field}`, grouped(asked))
    }
    lines.push('')
  }
  await expect(lines.join('\n')).toMatchFileSnapshot(file('bodies'))
})

test('odd addresses, large requests and wrong messages get the answers that they got', {
  timeout: 60_000,
}, async () => {
  const lines: string[] = [],
    numbers = ['0', '1', '-1', '1.5', '1e0', '0x0', '%200', 'x', 'null', 'true', '']
  for (const path of [`${board}/versions/`, `${board}/history?before=`]) {
    const asked: (readonly [string, string])[] = []
    for (const one of numbers) asked.push([one || 'nothing', plainly(await told(await send('GET', path + one, page)))])
    lines.push(plainly(path), grouped(asked), '')
  }
  const asked: (readonly [string, string])[] = [],
    about = async (what: string, reply: Response) => asked.push([what, plainly(await told(reply))])
  for (const path of ['/api/boards/%E0%A4%A', '/api/boards/%2F', '/api/boards/a%20b', '/api//boards', '/API/boards'])
    await about(path, await send('GET', path, page))
  const mine = `/v1/boards/${made.id}`
  for (const query of [
    '?ids=["b_1"]',
    '?ids=b_1',
    '?ids=[',
    '?text=5',
    '?text=',
    '?version=0',
    '?version=x',
    '?more=1',
    '?ids=["b_1"]&ids=["b_2"]',
  ])
    await about(`GET ${plainly(mine)}${query}`, await send('GET', mine + query, agent))
  for (const body of ['', ' ', '{', '[]', 'null', '5'])
    await about(
      `POST /v1/boards with ${body || 'nothing'}`,
      await send('POST', '/v1/boards', { ...agent, ...json }, body),
    )
  await about(
    'POST /v1/boards as text',
    await send('POST', '/v1/boards', { ...agent, 'Content-Type': 'text/plain' }, '{"title":"A"}'),
  )
  const large = JSON.stringify({ title: letters(12 * 1024 * 1024) })
  await about('a large body of a page', await send('POST', '/api/boards', { ...page, ...json }, large))
  await about('a large body of an agent', await send('POST', '/v1/boards', { ...agent, ...json }, large))
  await about('a large body of nobody', await send('POST', '/api/boards', { Origin: origin, ...json }, large))
  await about(
    'from another site',
    await send('POST', '/api/boards', { ...page, ...json, Origin: 'http://other' }, '{}'),
  )
  await about('for somebody else', await send('GET', '/api/boards?as=u_none', page))
  lines.push('Requests', grouped(asked), '')

  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const messages: readonly (readonly [what: string, body: string, headers?: Headers])[] = [
    ['no JSON', '{'],
    ['no message', '{}'],
    ['an empty list', '[]'],
    ['a list of messages', `[${rpc('ping')},${rpc('ping')}]`],
    ['ping', rpc('ping')],
    ['a notification', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })],
    ['an unknown method', rpc('none')],
    ['an unknown tool', rpc('tools/call', { name: 'none', arguments: {} })],
    ['no tool', rpc('tools/call')],
    ['a tool without input', rpc('tools/call', { name: 'list_trash' })],
    ['a wrong input', rpc('tools/call', { name: 'read_board', arguments: { board: 5, more: 1 } })],
    ['no such board', rpc('tools/call', { name: 'read_board', arguments: { board: 'a_none' } })],
    ['an unknown resource', rpc('resources/read', { uri: 'ui://none' })],
    ['an old protocol', rpc('initialize', { ...hello, protocolVersion: '2024-11-05' })],
    ['an unknown protocol', rpc('initialize', { ...hello, protocolVersion: '1999-01-01' })],
    ['an unknown protocol in a header', rpc('ping'), { 'MCP-Protocol-Version': '1999-01-01' }],
    ['accepts only JSON', rpc('ping'), { Accept: 'application/json' }],
    ['accepts anything', rpc('ping'), { Accept: '*/*' }],
    ['sent as text', rpc('ping'), { 'Content-Type': 'text/plain' }],
    ['a wrong key', rpc('ping'), { Authorization: 'Bearer none' }],
    ['another site', rpc('ping'), { Origin: 'http://other' }],
  ]
  for (const [what, body, headers] of messages) {
    const reply = await mcp(body, headers)
    lines.push(
      `MCP, ${what}`,
      `  ${reply.status} ${plainly((await reply.text()).replaceAll(version, 'VERSION')).slice(0, 700)}`,
    )
  }
  const heard = [
    ['GET /healthz', await send('GET', '/healthz', {})],
    ['GET /api/me', await send('GET', '/api/me', page)],
    ['GET /api/boards', await send('GET', '/api/boards', {})],
    ['GET /v1/boards', await send('GET', '/v1/boards', {})],
    ['GET /v1/boards with a key', await send('GET', '/v1/boards', agent)],
    ['POST /mcp', await send('POST', '/mcp', json, '{}')],
    ['POST /mcp with a key', await mcp(rpc('ping'))],
    ['GET preview.svg', await send('GET', `${board}/preview.svg`, page)],
    ['POST file', await send('POST', `${board}/file`, { ...page, ...json }, '{"format":"board"}')],
  ] as const
  for (const [what, reply] of heard)
    lines.push(
      '',
      `Headers of ${what}`,
      ...Array.from(reply.headers, ([name, value]) => `  ${name}: ${plainly(value)}`).toSorted(),
    )
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot(file('requests'))
})
