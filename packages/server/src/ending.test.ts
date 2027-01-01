/** What a server owes when it is asked to stop: what it has begun is saved and answered, and nothing new begins. */
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { People } from '@agent-access/client'
import { afterAll, expect, onTestFinished, test, vi } from 'vitest'
import { crew } from './crew.ts'
import { lastingDatabase, opened } from './opened.testing.ts'
import { gate, startBucket } from './stopped.testing.ts'

const origin = 'http://localhost:4400',
  staff = crew(origin),
  ann = staff.join('ann')
const { url: database, remove } = await lastingDatabase()
afterAll(remove)
// It takes a while to make one, and none of the tests is about that.
await (await opened({ database, origin, people: staff.people })).close()
const headers = { Authorization: `Bearer ${staff.people.allow(ann.id)}`, 'Content-Type': 'application/json' }
type App = Awaited<ReturnType<typeof opened>>['app']
const asked = async (app: App, path: string, body?: object) => {
  const reply = await app.request(
    `/v1${path}`,
    body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) },
  )
  // biome-ignore lint/suspicious/noExplicitAny: a board, or what came of a change
  return { status: reply.status, said: (await reply.json()) as any }
}
const adding = (id: string) => ({
  revision: 0,
  says: 'Add',
  edits: [{ edit: 'addFrame', id, x: 0, y: 0, width: 80, height: 60, label: id }],
})
const framesOn = async (board: string) => {
  const { app, close } = await opened({ database, origin, people: staff.people }),
    { frames } = (await asked(app, `/boards/${board}`)).said
  await close()
  return frames.map(({ label }: { readonly label: string }) => label)
}

test('a change that is saved is answered, also when the server ends in the moment between the two', async () => {
  // What an agent did is told once it is saved, and before anybody hears of it.
  let whenSaved = (): void => undefined
  const people: People = {
    ...staff.people,
    record: (agent, done) => {
      staff.people.record(agent, done)
      whenSaved()
    },
  }
  const { app, close } = await opened({ database, origin, people }),
    { board } = (await asked(app, '/boards', { title: 'Plan' })).said
  const order: string[] = []
  let closed: Promise<void> | undefined
  whenSaved = () => {
    closed ??= close().then(() => void order.push('closed'))
  }
  const reply = await app.request(`/v1/boards/${board}/edits`, {
    ...{ method: 'POST', headers },
    body: JSON.stringify(adding('b_last')),
  })
  order.push('told')
  expect([reply.status, await reply.json()]).toMatchObject([200, { revision: 1 }])
  await closed
  expect(order).toEqual(['told', 'closed'])
  expect(await framesOn(board)).toEqual(['b_last'])
})
test('everybody who waits for a turn when the server ends is saved and answered, and nobody after that', async () => {
  const { app, close } = await opened({ database, origin, people: staff.people }),
    { board } = (await asked(app, '/boards', { title: 'Plan' })).said
  const names = Array.from({ length: 12 }, (_, at) => `b_${at}`),
    sent = names.map((id) => asked(app, `/boards/${board}/edits`, adding(id)))
  const closed = close()
  expect((await asked(app, `/boards/${board}/edits`, adding('b_late'))).status).toBe(503)
  await closed
  expect((await Promise.all(sent)).map(({ status }) => status)).toEqual(names.map(() => 200))
  expect((await framesOn(board)).toSorted()).toEqual(names.toSorted())
})
test('neither half a request nor an open line holds up the end, which comes once', async () => {
  const { app, close } = await opened({ database, origin, people: staff.people }),
    { board } = (await asked(app, '/boards', { title: 'Plan' })).said
  const body = new ReadableStream({ start: (half) => half.enqueue(new TextEncoder().encode('{"title":')) }),
    never = app.fetch(
      new Request(`${origin}/v1/boards`, { method: 'POST', headers, body, duplex: 'half' } as RequestInit),
    ),
    line = await app.request(`/api/boards/${board}/live`, { headers: { Cookie: ann.cookie, Origin: origin } }),
    reader = line.body?.getReader()
  expect((await reader?.read())?.done).toBe(false)
  // A window goes on reading, so the line ends for it as one that is whole.
  const read = (async () => {
    while ((await reader?.read())?.done === false);
  })()
  await Promise.all([close(), close()])
  await close()
  expect((await never).status).toBe(503)
  await read
})
test('whoever sent a change that the end cuts off hears that it may have been saved, also over MCP', async () => {
  const bucket = await startBucket(),
    { wait, open } = gate()
  onTestFinished(bucket.close)
  onTestFinished(open)
  const { app, close } = await opened({ database, origin, people: staff.people, bucket: bucket.settings }),
    tool = { name: 'create_board', arguments: { title: 'Late' } },
    message = 'The server stopped before this was done. It may have been saved.'
  // The storage does not answer any more, so neither board gets done.
  const before = bucket.asked
  bucket.onUpload = () => wait
  const sent = asked(app, '/boards', { title: 'Late' }),
    called = app.request('/mcp', {
      ...{ method: 'POST', headers: { ...headers, Accept: 'application/json, text/event-stream' } },
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: tool }),
    })
  await vi.waitFor(() => expect(bucket.asked).toBe(before + 2), 10_000)
  await close()
  expect(await sent).toEqual({ status: 503, said: { refused: 'stopped', message } })
  const answer = await called
  expect([answer.status, await answer.json()]).toMatchObject([
    200,
    { id: 7, result: { isError: true, structuredContent: { refused: 'stopped', message } } },
  ])
  // The end gives them ten seconds.
}, 60_000)
test('a program that never closes it still ends by itself, also after something was drawn', async () => {
  const program = fileURLToPath(new URL('never-closed.testing.ts', import.meta.url)),
    own = await lastingDatabase()
  onTestFinished(own.remove)
  // The process that draws rests for five minutes before it ends, and nobody waits for that.
  const { stdout } = await promisify(execFile)(process.execPath, [program, own.url], { timeout: 50_000 })
  expect(stdout).toBe('200 image/png')
}, 60_000)
