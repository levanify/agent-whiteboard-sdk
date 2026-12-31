import { once } from 'node:events'
import { type IncomingMessage, request } from 'node:http'
import { connect } from 'node:net'
import { text } from 'node:stream/consumers'
import { expect, test, vi } from 'vitest'
import { listenTo } from '../../packages/server/src/stopped.testing.ts'
import { startForAll } from './start.testing.ts'

// A machine that does much else at the same time can be many times slower.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

/** How requests arrive at the real server, which tests that hand them over without a network cannot see. */
const { origin } = await startForAll({ OWNER_KEY: 'an-owner-key-for-tests' })
const signedIn = await fetch(`${origin}/access/signin`, {
    ...{ method: 'POST', redirect: 'manual', headers: { Origin: origin } },
    body: new URLSearchParams({ key: 'an-owner-key-for-tests', return: '/' }),
  }),
  headers = { Cookie: signedIn.headers.get('Set-Cookie')?.split(';')[0] ?? '', Origin: origin }
const ask = async (method: string, path: string, body?: string) => {
  const reply = await fetch(`${origin}${path}`, { method, headers, body: body ?? null })
  return { status: reply.status, headers: reply.headers, text: await reply.text() }
}
/** Sends a long body on a connection of its own: the server says that it can be used again, and closes it soon after. */
const sendLong = async (body: string, more: Record<string, string | number>) => {
  const sent = request(`${origin}/api/boards`, { method: 'POST', agent: false, headers: { ...headers, ...more } })
  sent.end(body)
  const [reply]: IncomingMessage[] = await once(sent, 'response'),
    answer = { status: reply?.statusCode, text: reply === undefined ? '' : await text(reply) }
  // What of the body was not taken by then does not matter.
  sent.on('error', () => undefined).destroy()
  return answer
}

test('a body that is too large is refused whether or not it says how long it is, and the next request is answered', async () => {
  const long = 'x'.repeat(13 * 1024 * 1024),
    refusal = { status: 413, text: '{"refused":"too_large","message":"Send less at a time"}' }
  expect(await sendLong(long, { Connection: 'keep-alive', 'Content-Length': long.length })).toMatchObject(refusal)
  expect(await sendLong(long, { Connection: 'keep-alive', 'Transfer-Encoding': 'chunked' })).toMatchObject(refusal)
  expect(await ask('POST', '/api/boards', '{"title":"Plan"}')).toMatchObject({ status: 200 })
})

test('who asks is answered before the rest of a body has arrived, if they may not send it', async () => {
  const { hostname, port } = new URL(origin)
  /** A request that says it is long, and sends no more than its beginning. */
  const begun = async (path: string, ...lines: readonly string[]) => {
    const socket = connect(Number(port), hostname),
      head = [`POST ${path} HTTP/1.1`, `Host: ${hostname}:${port}`, ...lines, 'Content-Length: 9000000']
    socket.write(`${[...head, 'Connection: close'].join('\r\n')}\r\n\r\n{"ti`)
    const answer = await text(socket)
    socket.destroy()
    return [Number(/^HTTP\/1\.1 (\d+)/.exec(answer)?.[1]), answer.slice(answer.indexOf('\r\n\r\n') + 4)]
  }
  expect(await begun('/api/boards', `Origin: ${origin}`)).toEqual([
    401,
    '{"refused":"signed_out","message":"Sign in first"}',
  ])
  expect(await begun('/api/boards', `Cookie: ${headers.Cookie}`)).toEqual([
    403,
    JSON.stringify({ refused: 'not_allowed', message: `Open the whiteboard at ${origin}` }),
  ])
  expect((await begun('/v1/boards'))[0]).toBe(401)
  expect((await begun('/mcp'))[0]).toBe(401)
})

test('pages to sign in keep their own rules for browsers, and odd addresses are only not there', async () => {
  const page = await ask('GET', '/access/signin')
  expect(page.status).toBe(200)
  expect(page.headers.get('Content-Security-Policy')).toMatch(/^default-src 'none'; style-src 'unsafe-inline'/)
  expect(page.headers.get('Cache-Control')).toBe('no-store')
  expect(page.headers.get('X-Frame-Options')).toBe('DENY')
  for (const path of ['/api/boards/%E0%A4%A', '/api/boards/a%2Fb', '/api/boards/%00'])
    expect(await ask('GET', path), path).toMatchObject({ status: 404, text: expect.stringContaining('no such board') })
  expect(await ask('HEAD', '/healthz')).toMatchObject({ status: 200, text: '' })
  expect((await ask('GET', '/../package.json')).status).toBe(404)
  expect((await ask('GET', '/%2e%2e/package.json')).status).toBe(404)
})

test('whoever closes the window is gone for the others, whatever way their connection ends', async () => {
  const { id } = JSON.parse((await ask('POST', '/api/boards', '{"title":"Plan"}')).text)
  const live = async (signal?: AbortSignal) =>
    listenTo(await fetch(`${origin}/api/boards/${id}/live`, { headers, signal: signal ?? null }))
  const stays = await live(),
    counts: number[] = []
  void (async () => {
    for (let one = await stays.next(); one !== undefined; one = await stays.next())
      if (one.event.kind === 'people') counts.push(one.event.people.length)
  })()
  const has = (count: number) => vi.waitFor(() => expect(counts.at(-1)).toBe(count), 5_000)
  await has(1)
  const leaves = await live()
  await has(2)
  await leaves.stop()
  await has(1)
  const cut = new AbortController()
  await live(cut.signal)
  await has(2)
  cut.abort()
  await has(1)
  await stays.stop()
})

test('whoever hangs up in the middle of a change can send it again, and nobody else notices', async () => {
  const { id } = JSON.parse((await ask('POST', '/api/boards', '{"title":"Plan"}')).text),
    { key } = JSON.parse((await ask('GET', '/api/connecting')).text),
    all = Array.from({ length: 60 }, (_, at) => at + 1)
  const change = (at: number) =>
    JSON.stringify({
      ...{ changeId: `change-${at}`, says: `Add ${at}`, revision: 0 },
      edits: [{ edit: 'addFrame', id: `b_${at}`, x: at * 100, y: 0, width: 80, height: 60, label: `${at}` }],
    })
  const send = (at: number, signal: AbortSignal | null = null) => {
    const asAgent = { Authorization: `Bearer ${key}` }
    return fetch(`${origin}/v1/boards/${id}/edits`, { method: 'POST', headers: asAgent, body: change(at), signal })
  }
  const line = await listenTo(await fetch(`${origin}/api/boards/${id}/live`, { headers }))
  /** Hangs up after another time each time: before the change is begun, in the middle of it, and after it. */
  const hangUp = async (at: number) => {
    const cut = new AbortController(),
      sent = send(at, cut.signal)
    setTimeout(() => cut.abort(), at % 20)
    const reply = await sent.catch(() => undefined)
    return reply?.status
  }
  // Each third one stays, and has its answer though those before and after it are gone.
  const first = await Promise.all(all.map(async (at) => (at % 3 === 0 ? (await send(at)).status : hangUp(at))))
  expect(first.filter((_, at) => (at + 1) % 3 === 0)).toEqual(Array.from({ length: 20 }, () => 200))
  const answers = await Promise.all(all.map((at) => send(at)))
  const revisions = await Promise.all(
    answers.map(async (reply) => Number(((await reply.json()) as { revision: number }).revision)),
  )
  expect(revisions.toSorted((a, b) => a - b)).toEqual(all)
  expect(await line.until(all.length)).toEqual(all)
  await line.stop()
  const board = JSON.parse((await ask('GET', `/api/boards/${id}`)).text)
  expect(board.revision).toBe(all.length)
  expect(JSON.parse(board.snapshot).frames).toHaveLength(all.length)
})
