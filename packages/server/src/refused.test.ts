import { AccessError } from '@agent-access/client'
import { boardFileLimit } from '@agent-whiteboard/engine'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { actions } from './actions/index.ts'
import { crew, said } from './crew.ts'
import { opened } from './opened.testing.ts'

/**
 * What a program hears that asks for something wrong: the status, the words, the headers, and which mistake is named
 * when there are several. Who may do what is in access.test.ts.
 */
const origin = 'http://localhost:4400',
  staff = crew(origin),
  { app, close } = await opened({ origin, people: staff.people })
afterAll(close)

const ann = staff.join('Ann Lee'),
  bob = staff.join('Bob'),
  key = staff.people.allow(ann.id, { name: 'Claude' }),
  readKey = staff.people.allow(ann.id, { name: 'Reader', scopes: ['read'] }),
  blindKey = staff.people.allow(ann.id, { name: 'Blind', scopes: [] })
let board = ''
beforeAll(async () => {
  board = (await said(await page('POST', '/api/boards', '{"title":"Plan"}'))).id
})
type Init = { readonly cookie?: string; readonly from?: string | null }
const page = (method: string, path: string, body?: BodyInit | null, { cookie = ann.cookie, from }: Init = {}) =>
  app.request(path.replace(':id', board), {
    method,
    headers: {
      ...(cookie === '' ? {} : { Cookie: cookie }),
      ...(from === null ? {} : { Origin: from ?? origin }),
      'Content-Type': 'application/json',
    },
    ...(body === undefined || body === null ? {} : { body }),
  })
const program = (method: string, path: string, body?: BodyInit, token = key) =>
  app.request(path.replace(':board', board), {
    method,
    headers: { ...(token === '' ? {} : { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body }),
  })
/** The answer in one line. IDs are new each time. */
async function inWords(reply: Response | Promise<Response>): Promise<string> {
  const { status, body, headers } = await reply,
    text = body === null ? '' : await new Response(body).text()
  if (headers.get('Content-Type')?.startsWith('application/json') !== true) return `${status} ${text}`.trim()
  const { refused, message, ...rest } = JSON.parse(text)
  if (refused === undefined) return `${status} ${JSON.stringify(rest).replaceAll(board, 'BOARD')}`
  expect(rest).toEqual({})
  return `${status} ${refused}: ${message}`.replaceAll(board, 'BOARD')
}
/** One line for each route. Those that are answered alike stand together. */
async function table(routes: readonly string[], ask: (method: string, path: string) => Response | Promise<Response>) {
  const alike = new Map<string, string[]>()
  for (const route of routes) {
    const [method = '', path = ''] = route.split(' '),
      answer = await inWords(ask(method, path))
    alike.set(answer, [...(alike.get(answer) ?? []), route])
  }
  return Object.fromEntries(alike)
}

const boardFile = JSON.stringify({
  ...{ format: 'agent-whiteboard', version: 1 },
  board: { version: 1, title: 'Plan', frames: [] },
})
/** What takes a body, and what it holds at least. */
const withBody = [
  'POST /api/templates',
  'POST /api/boards',
  'POST /api/board-files',
  'PATCH /api/boards/:id',
  'POST /api/boards/:id/duplicate',
  'PUT /api/boards/:id/filed',
  'PUT /api/boards/:id/seen-comments',
  'POST /api/folders',
  'PATCH /api/folders/f_none',
  'POST /api/boards/:id/sharing',
  'DELETE /api/boards/:id/sharing',
  'POST /api/boards/:id/changes',
  'POST /api/boards/:id/undo',
  'PUT /api/boards/:id/versions/0',
  'POST /api/boards/:id/restore',
  'POST /api/boards/:id/file',
]
const together = ['here', 'react', 'gather', 'timer', 'vote', 'ballot', 'private-note'].map(
  (what) => `POST /api/boards/:id/${what}`,
)
const withoutBody = [
  'DELETE /api/templates/t_none',
  'DELETE /api/trash/a_none',
  'DELETE /api/folders/f_none',
  'POST /api/boards/a_none/bring-back',
  'DELETE /api/boards/a_none',
  'POST /api/boards/:id/vote/v_none/close',
  'DELETE /api/boards/:id/vote/v_none',
  'POST /api/boards/:id/round/r_none/reveal',
  'DELETE /api/boards/:id/private-note/b_none',
]
const reads = [
  'GET /api/connecting',
  'GET /api/templates',
  'GET /api/templates/t_none',
  'GET /api/boards',
  'GET /api/boards/a_none',
  'GET /api/boards/a_none/preview.svg',
  'GET /api/boards/a_none/seen-comments',
  'GET /api/boards/a_none/sharing',
  'GET /api/boards/a_none/history',
  'GET /api/boards/a_none/versions',
  'GET /api/boards/a_none/versions/0',
  'GET /api/boards/:id/versions/9',
  'GET /api/search',
]
const writes = [...withBody, ...together, ...withoutBody]

test('where a request comes from is asked first, then who sends it, and only then what it says', async () => {
  const wrong = '{ not JSON'
  for (const from of ['https://evil.example', 'null', null])
    for (const cookie of [ann.cookie, ''])
      expect(Object.keys(await table(writes, (method, path) => page(method, path, wrong, { from, cookie })))).toEqual([
        '403 not_allowed: Open the whiteboard at http://localhost:4400',
      ])
  for (const cookie of ['', 'pretend-session=none', bob.cookie])
    expect(
      Object.keys(
        await table([...writes, ...reads], (method, path) =>
          page(method, `${path}?as=${ann.id}`, method === 'GET' ? null : wrong, { cookie }),
        ),
      ),
    ).toEqual(['401 signed_out: Sign in first'])
  // To look at something needs no Origin: a browser does not send it.
  expect((await page('GET', '/api/boards', null, { from: null })).status).toBe(200)
  expect(await inWords(page('GET', '/api/me', null, { cookie: '' }))).toBe('200 {"person":null}')
})

test('what is no JSON is refused as that, and what is not there as that', async () => {
  const none = (method: string, path: string) => page(method, path.replace(':id', 'a_none'), '{}')
  expect({
    'no JSON': await table([...withBody, ...together], (method, path) => page(method, path, '{ not JSON')),
    'no body': await table([...withBody, ...together], (method, path) => page(method, path)),
    'a body that nobody asked for': await table(withoutBody, (method, path) => page(method, path, '{ not JSON')),
    'nothing there': await table(reads.slice(4), (method, path) => page(method, path)),
    'no such board': await table(withoutBody, none),
    'a file beside a board that is not there': await inWords(page('POST', '/api/board-files?beside=a_none', '{')),
    'a file for others': await inWords(page('POST', '/api/board-files?organization=org_none', boardFile)),
    'a file of what is not there': await inWords(
      page('POST', '/api/boards/:id/file', '{"format":"pdf","ids":["b_9"]}'),
    ),
  }).toMatchSnapshot()
})

// The words in the next two tests come from the library for schemas. Another library shows here and nowhere else.
test('what is JSON but not what was asked for is refused with the field that is wrong', async () => {
  const all = [...withBody, ...together]
  expect({
    'an empty object': await table(all, (method, path) => page(method, path, '{}')),
    null: await table(all, (method, path) => page(method, path, 'null')),
    'a wrong revision': await table(
      ['GET /api/boards/:id/versions/x', 'GET /api/boards/:id/history?before=-1', 'GET /api/boards/:id/live?after=x'],
      (method, path) => page(method, path),
    ),
    'a title without letters': await inWords(page('POST', '/api/boards', '{"title":"  "}')),
    'a title that is too long': await inWords(page('POST', '/api/boards', JSON.stringify({ title: 'x'.repeat(201) }))),
    'a field that nobody knows': await inWords(page('POST', '/api/folders', '{"name":"Work","colour":"red"}')).then(
      (answer) => answer.replace(/f_\w+/, 'FOLDER'),
    ),
  }).toMatchSnapshot()
})

test('a list is not taken for an object, also where every field may be left out', async () => {
  const answers = await table([...withBody, ...together], (method, path) => page(method, path, '[]'))
  expect(Object.keys(answers).filter((answer) => !answer.startsWith('400 '))).toEqual([])
})

test('a program is told every field that is wrong, and where it is', async () => {
  const ask = (path: string) => inWords(program('GET', `/v1/boards/:board?${path}`))
  expect({
    'a list': await table(['POST /v1/boards'], (method, path) => program(method, path, '[]')),
    'a field that nobody knows': await table(
      actions.map(({ method, path }) => `${method} /v1${path}`),
      (method, path) =>
        program(method, `${path}${method === 'GET' ? '?none=1' : ''}`, method === 'GET' ? undefined : '{"none":1}'),
    ),
    'a number in a query that is none': await ask('after=soon'),
    'JSON in a query that is none': await ask('region={"x":'),
  }).toMatchSnapshot()
  // What takes text gets text, also when it looks like a number.
  expect(await ask('text=12')).toMatch(/^200 {"title":"Plan"/)
})

test('a body that is too large is refused before it is read, and each kind has its own limit', async () => {
  const most = 12 * 1024 * 1024,
    long = (length: number) => `{"more":"${'x'.repeat(length - 11)}"}`,
    refusal = '413 too_large: Send less at a time',
    path = '/api/boards/:id/changes'
  const over = long(most + 1),
    /** Without its length, as a program sends what it makes on the way. */
    streamed = (text: string) => new Blob([text]).stream()
  const send = (address: string, body: BodyInit, headers: HeadersInit) =>
    app.request(address.replace(':id', board), { method: 'POST', headers, body, duplex: 'half' } as RequestInit)
  const asAnn = { Cookie: ann.cookie, Origin: origin },
    asAgent = { Authorization: `Bearer ${key}` }
  expect(await inWords(send(path, over, asAnn))).toBe(refusal)
  expect(await inWords(send(path, streamed(over), asAnn))).toBe(refusal)
  expect(await inWords(send(path, 'x', { ...asAnn, 'Content-Length': String(most + 1) }))).toBe(refusal)
  expect(await inWords(send(path, long(most), asAnn))).toMatch(/^400 invalid/)
  expect(await inWords(send('/v1/boards', over, asAgent))).toBe(refusal)
  expect(await inWords(send('/mcp', over, asAgent))).toBe(refusal)
  // A file with a whole board can be larger.
  expect(await inWords(send('/api/board-files', over, asAnn))).toBe('400 invalid: This is not a board file')
  const { status } = await send('/api/board-files', 'x', { ...asAnn, 'Content-Length': String(boardFileLimit + 1) })
  expect(status).toBe(413)
  // What comes many times a second is short.
  for (const route of together) {
    const [, address = ''] = route.split(' ')
    expect(await inWords(send(address, long(32 * 1024 + 1), asAnn)), route).toBe(refusal)
    expect(await inWords(send(address, long(32 * 1024), asAnn)), route).toMatch(/^400 invalid/)
  }
  // Who somebody is comes before how much they send, and where it comes from before both.
  expect(await inWords(send(path, over, { Origin: origin }))).toBe('401 signed_out: Sign in first')
  expect(await inWords(send(path, over, { ...asAnn, Origin: 'https://evil.example' }))).toMatch(/^403/)
  expect((await send('/access/signin', long(64 * 1024 + 1), { Origin: origin })).status).toBe(413)
})

test('an address or a method that is not there says so, inside and outside of what programs use', async () => {
  const at = (methods: readonly string[], ...paths: readonly string[]) =>
    paths.flatMap((path) => methods.map((method) => `${method} ${path}`))
  expect({
    'as a page': await table(
      [
        ...at(['PUT', 'DELETE', 'OPTIONS'], '/api/boards', '/api/me'),
        ...at(['PUT', 'POST'], '/api/boards/:id', '/api/boards/:id/history'),
        ...at(['GET', 'POST'], '/api', '/api/', '/api/none', '/api/boards/', '/api/boards/:id/none'),
        ...at(['GET'], '/api/boards/:id/changes', '/api/boards/:id/here', '/api/trash/:id'),
        ...at(['GET', 'POST'], '/', '/none', '/healthz', '/fonts/none.ttf', '/v1/openapi.json', '/fonts/..%2Fline.ts'),
      ],
      (method, path) => page(method, path),
    ).then((answers) =>
      Object.fromEntries(Object.entries(answers).map(([answer, routes]) => [answer.slice(0, 90), routes])),
    ),
    'as an agent': await table(
      [
        ...at(['GET', 'POST', 'DELETE'], '/v1', '/v1/', '/v1/none'),
        ...at(['PUT', 'DELETE'], '/v1/boards', '/v1/boards/:board'),
        ...at(['GET'], '/v1/boards/:board/edits', '/v1/boards/a_none', '/v1/boards/%20'),
      ],
      (method, path) => program(method, path),
    ),
  }).toMatchSnapshot()
  // A question for the headers alone gets the same headers, and no body.
  for (const path of ['/healthz', '/api/boards', '/v1/openapi.json']) {
    const [whole, head] = [await page('GET', path), await page('HEAD', path)]
    expect([head.status, await head.text()], path).toEqual([200, ''])
    expect(head.headers.get('Content-Type'), path).toBe(whole.headers.get('Content-Type'))
  }
})

test('a program is told what is wrong with its key, its body and its fields, in this order', async () => {
  const all = actions.map(({ method, path }) => `${method} /v1${path.replace(':template', 't_none')}`),
    posts = actions.filter(({ method }) => method === 'POST').map(({ path }) => `POST /v1${path}`),
    withKey = (token: string, body?: string) => (method: string, path: string) =>
      program(method, path, method === 'GET' ? undefined : body, token)
  for (const token of ['', 'awb_none'])
    expect(Object.keys(await table(all, withKey(token, '{ not JSON')))).toEqual([
      '401 signed_out: Say which agent this is: Authorization: Bearer ...',
    ])
  expect(Object.keys(await table(all, withKey(blindKey, '{ not JSON')))).toEqual([
    '403 not_allowed: This agent may not read boards. Connect it again and let it',
  ])
  expect(Object.keys(await table(posts, withKey(key, '{ not JSON')))).toEqual(['400 invalid: Send JSON'])
  const forReading = new Set(
    actions.flatMap(({ method, scope, path }) => (scope === 'read' && method === 'POST' ? [`POST /v1${path}`] : [])),
  )
  for (const [answer, routes] of Object.entries(await table(posts, withKey(readKey, '{"none":1}'))))
    for (const route of routes) {
      const mayOnlyRead =
        '403 not_allowed: This agent is for reading only. Its person can connect it again and let it change boards'
      if (forReading.has(route)) expect(answer, route).toMatch(/^400 invalid: /)
      else expect(answer, route).toBe(mayOnlyRead)
    }
  // No body is a body without fields, and so is one with nothing in it.
  for (const body of [undefined, '', ' \n'])
    expect(await inWords(program('POST', '/v1/boards', body))).toBe(await inWords(program('POST', '/v1/boards', '{}')))
})

test('who signs out while what they send is on its way has sent nothing', async () => {
  const { cookie } = staff.join('Cleo'),
    { readable, writable } = new TransformStream<Uint8Array>(),
    writer = writable.getWriter(),
    asked = vi.spyOn(staff.people, 'who')
  const answer = app.request('/api/boards', {
    ...{ method: 'POST', headers: { Cookie: cookie, Origin: origin }, body: readable, duplex: 'half' },
  } as RequestInit)
  await writer.write(new TextEncoder().encode('{"title":'))
  await vi.waitFor(() => expect(asked).toHaveBeenCalled())
  await asked.mock.results[0]?.value
  asked.mockRestore()
  await app.request('/access/signout', { method: 'POST', headers: { Cookie: cookie, Origin: origin } })
  void writer.write(new TextEncoder().encode('"Late"}'))
  void writer.close()
  expect(await inWords(answer)).toBe('401 signed_out: Sign in first')
})

test('each kind of answer has the headers that it had', async () => {
  const headersOf = async (reply: Response | Promise<Response>) => {
    const { status, headers } = await reply
    return { status, ...Object.fromEntries(headers) }
  }
  const usual = await headersOf(page('GET', '/healthz')),
    /** Only what is not the same everywhere. */
    own = async (reply: Response | Promise<Response>) => {
      const all = Object.entries(await headersOf(reply))
      for (const name of Object.keys(usual)) expect(all.map(([one]) => one)).toContain(name)
      return Object.fromEntries(
        all.filter(
          ([name, value]) => name === 'status' || Object.entries(usual).every(([a, b]) => a !== name || b !== value),
        ),
      )
    }
  const mcp = (method: string, headers: Record<string, string>) => app.request('/mcp', { method, headers })
  const bearer = { Authorization: `Bearer ${key}` }
  expect({
    usual,
    boards: await own(page('GET', '/api/boards')),
    'a refusal': await own(page('GET', '/api/boards/a_none')),
    'nobody signed in': await own(page('GET', '/api/boards', null, { cookie: '' })),
    'another Origin': await own(page('POST', '/api/boards', '{}', { from: 'https://evil.example' })),
    'too large': await own(page('POST', '/api/boards/:id/here', 'x'.repeat(40_000))),
    'nothing there': await own(page('GET', '/none')),
    'a preview': await own(page('GET', '/api/boards/:id/preview.svg')),
    'a file': await own(page('POST', '/api/boards/:id/file', '{"format":"board"}')),
    'who asks': await own(page('GET', '/api/me')),
    'the description': await own(page('GET', '/v1/openapi.json')),
    'an action': await own(program('GET', '/v1/boards')),
    'a wrong key': await own(program('GET', '/v1/boards', undefined, 'none')),
    'no key': await own(program('GET', '/v1/boards', undefined, '')),
    'MCP without a key': await own(mcp('POST', {})),
    'MCP from another page': await own(mcp('POST', { ...bearer, Origin: 'https://evil.example' })),
    'MCP from its own page without a key': await own(mcp('POST', { Origin: origin })),
    'MCP with GET': await own(mcp('GET', { ...bearer, Accept: 'text/event-stream' })),
    'MCP with DELETE': await own(mcp('DELETE', bearer)),
  }).toMatchSnapshot()
  expect(await said(await mcp('POST', { Origin: 'https://evil.example' }))).toEqual({
    ...{ jsonrpc: '2.0', id: null },
    error: { code: -32000, message: 'Origin not allowed' },
  })
  expect(await said(await mcp('GET', bearer))).toEqual({
    ...{ jsonrpc: '2.0', id: null },
    error: { code: -32000, message: 'Method not allowed.' },
  })
})

test('a server behind https tells browsers to stay there', async () => {
  const safe = 'https://board.example.com',
    { people, join } = crew(safe),
    { app: secure, close: closeIt } = await opened({ origin: safe, people }),
    { headers } = await secure.request('/api/boards', { headers: { Cookie: join('Ann').cookie } })
  expect(headers.get('Strict-Transport-Security')).toBe('max-age=15552000; includeSubDomains')
  await closeIt()
})

test('what breaks here is told without the reason, and what Agent Access says is passed on', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const failWith = async (error: Error) => {
    const people = { ...staff.people, connecting: () => Promise.reject(error) },
      { app: broken, close: closeIt } = await opened({ origin, people })
    const reply = await broken.request('/api/connecting?more=1', { headers: { Cookie: ann.cookie } })
    const answer = await inWords(reply)
    await closeIt()
    return answer
  }
  expect(await failWith(new AccessError('upstream', 'Agent Access cannot be reached'))).toBe(
    '502 upstream: Agent Access cannot be reached',
  )
  expect(logged).not.toHaveBeenCalled()
  expect(await failWith(new Error('No answer from 10.0.0.7'))).toBe('500 broken: Something went wrong here. Try again')
  // Whoever runs the server finds the reason, and where it was.
  expect(logged.mock.calls.map((all) => all.map(String))).toEqual([
    ['GET /api/connecting failed:', 'Error: No answer from 10.0.0.7'],
  ])
  logged.mockRestore()
})
