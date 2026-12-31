/** What a server owes when it is asked to stop: what it has begun is saved and answered, and nothing new begins. */
import type { People } from '@agent-access/client'
import { afterEach, expect, test } from 'vitest'
import { crew } from './crew.ts'
import { lastingDatabase, opened } from './opened.testing.ts'
import { listenTo } from './stopped.testing.ts'

const origin = 'http://localhost:4400',
  staff = crew(origin),
  ann = staff.join('ann')
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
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
const framesOn = async (database: string, board: string) => {
  const { app, close } = await opened({ database, origin, people: staff.people })
  closing.push(close)
  return (await asked(app, `/boards/${board}`)).said.frames.map(({ label }: { readonly label: string }) => label)
}

test('a change that is saved is answered, also when the server ends in the moment between the two', async () => {
  const { url: database, remove } = await lastingDatabase()
  closing.push(remove)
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
  const { status, said } = await asked(app, `/boards/${board}/edits`, adding('b_last')).finally(() =>
    order.push('told'),
  )
  expect([status, said.revision]).toEqual([200, 1])
  await closed
  expect(order).toEqual(['told', 'closed'])
  expect(await framesOn(database, board)).toEqual(['b_last'])
})
test('everybody who waits for a turn when the server ends is saved and answered, and nobody after that', async () => {
  const { url: database, remove } = await lastingDatabase()
  closing.push(remove)
  const { app, close } = await opened({ database, origin, people: staff.people }),
    { board } = (await asked(app, '/boards', { title: 'Plan' })).said
  const names = Array.from({ length: 12 }, (_, at) => `b_${at}`),
    sent = names.map((id) => asked(app, `/boards/${board}/edits`, adding(id)))
  const closed = close()
  expect((await asked(app, `/boards/${board}/edits`, adding('b_late'))).status).toBe(503)
  await closed
  expect((await Promise.all(sent)).map(({ status }) => status)).toEqual(names.map(() => 200))
  expect((await framesOn(database, board)).toSorted()).toEqual(names.toSorted())
})
test('neither half a request nor an open line holds up the end, which comes once', async () => {
  const { app, close } = await opened({ origin, people: staff.people }),
    { board } = (await asked(app, '/boards', { title: 'Plan' })).said
  const body = new ReadableStream({ start: (half) => half.enqueue(new TextEncoder().encode('{"title":')) }),
    never = app.fetch(
      new Request(`${origin}/v1/boards`, { method: 'POST', headers, body, duplex: 'half' } as RequestInit),
    ),
    line = await app.request(`/api/boards/${board}/live`, { headers: { Cookie: ann.cookie, Origin: origin } })
  // It says how things are once it has had its turn of the board. Until then the end finds nobody there.
  const heard = listenTo(line.clone())
  for (let one = await heard.next(); one?.event.kind !== 'board'; one = await heard.next())
    if (one === undefined) throw new Error('It ended')
  await Promise.all([close(), close()])
  await close()
  expect((await never).status).toBe(503)
  expect(await line.text()).toContain('"title":"Plan"')
})
