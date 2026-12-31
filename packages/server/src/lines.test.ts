import { isRefusal, type LiveEvent, type RawEdit } from '@agent-whiteboard/engine'
import { afterEach, expect, test, vi } from 'vitest'
import { openedBoards } from './opened.testing.ts'
import { serverOn } from './rooms.testing.ts'
import type { Actor } from './rules/people.ts'
import { listenTo } from './stopped.testing.ts'
import { agentOf, type Browser, batch, box, room, roomOn, staff, start } from './windows.testing.ts'

/** What a window hears when its line drops, when it reads slowly, and when another server saves the changes. */
const inOrder = (count: number, from = 1) => Array.from({ length: count }, (_, at) => from + at)
const connect = async (who: Browser, board: string, { query = '', headers = {}, as = who.cookie } = {}) =>
  who.app.request(`/api/boards/${board}/live${query}`, { headers: { Cookie: as, ...headers } })

test('a line says what it is, how things are now, and which change a browser had last', async () => {
  const { ann, others, board } = await room('viewer'),
    [bob] = others,
    agent = await agentOf(ann)
  if (bob === undefined) throw new Error('No guest')
  for (const at of inOrder(3)) await agent('POST', `/boards/${board}/edits`, batch(at - 1, box(`b_${at}`, at * 300)))
  const response = await connect(ann, board, { query: '?after=1' })
  expect(response.status).toBe(200)
  expect(Object.fromEntries(response.headers)).toMatchSnapshot()
  const line = listenTo(response),
    kinds = new Set<string>()
  const first = await line.next()
  expect(first).toEqual({ id: undefined, event: { kind: 'joined', connection: expect.stringMatching(/^c_/) } })
  const revisions: string[] = []
  while (kinds.size < 5 || revisions.length < 2) {
    const one = await line.next()
    if (one === undefined) throw new Error('It ended')
    if (one.event.kind === 'changed') revisions.push(String(one.id))
    // Only a change has a number that a browser sends again.
    else expect(one.id).toBeUndefined()
    kinds.add(one.event.kind)
    if (one.event.kind === 'board') expect(one.event).toEqual({ kind: 'board', title: 'Plan', role: 'owner' })
  }
  expect([...kinds].toSorted()).toEqual(['board', 'changed', 'meeting', 'members', 'people'])
  expect(revisions).toEqual(['2', '3'])
  await line.stop()

  // What the browser says itself counts more than the address, which stays as it was when the page opened.
  const again = listenTo(await connect(ann, board, { query: '?after=0', headers: { 'Last-Event-ID': '2' } }))
  expect(await again.until(3)).toEqual([3])
  await again.stop()
  for (const headers of [{ 'Last-Event-ID': 'no' }, { 'Last-Event-ID': '-1' }]) {
    const wrong = await connect(ann, board, { headers })
    expect([wrong.status, wrong.headers.get('Content-Type')]).toEqual([400, 'application/json'])
    expect(await wrong.json()).toMatchObject({ refused: 'invalid' })
  }
  // Whoever may not see the board gets a line that says so and ends.
  const stranger = listenTo(await connect(ann, board, { as: staff.join('Eve').cookie }))
  expect(await stranger.next()).toEqual({ id: undefined, event: { kind: 'closed', why: 'no_access' } })
  expect(await stranger.next()).toBeUndefined()
})

test('a line on which nothing happens says every 20 seconds that it is there', async () => {
  // Each look at who is here says something, so there is none.
  const { ann, board } = await roomOn(await start(undefined, 3_600_000))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const reader = (await connect(ann, board)).body?.getReader(),
      text = new TextDecoder(),
      heard: { at: number; said: string }[] = []
    let now = 0
    const reading = (async () => {
      for (let read = await reader?.read(); read?.done === false; read = await reader?.read())
        heard.push({ at: now, said: text.decode(read.value) })
    })()
    const soon = () => new Promise((resolve) => setImmediate(resolve))
    // The time stands still until the line is let in, however long the database takes.
    while (!heard.some(({ said }) => said.includes('"kind":"members"'))) await soon()
    for (; now < 70; now++) {
      await vi.advanceTimersByTimeAsync(1_000)
      await soon()
    }
    // Who is here is told a moment after that, and each sign comes that long after whatever was said last.
    const last = heard.findLastIndex(({ said }) => said !== ': still here\n\n'),
      signs = heard.slice(last + 1).map(({ at }, which) => at - (heard[last + which]?.at ?? 0))
    expect(heard[last]?.at).toBeLessThan(3)
    expect(signs).toHaveLength(3)
    for (const wait of signs) expect([19, 20, 21]).toContain(wait)
    await reader?.cancel()
    await reading
  } finally {
    vi.useRealTimers()
  }
})

test('a line that drops again and again while others work misses nothing and tells nothing twice', async () => {
  const { ann, board } = await room(),
    agent = await agentOf(ann),
    all = 60
  let sent = 0
  const working = (async () => {
    for (const at of inOrder(all)) {
      const { status } = await agent('POST', `/boards/${board}/edits`, batch(0, box(`b_${at}`, at * 300)))
      if (status === 200) sent++
    }
  })()
  const heard: number[] = []
  let drops = 0
  // Whatever is told twice makes it longer than all, and ends it.
  while (heard.at(-1) !== all && heard.length <= all) {
    const last = heard.at(-1)
    const line = listenTo(
      await connect(ann, board, {
        query: '?after=0',
        headers: last === undefined ? {} : { 'Last-Event-ID': String(last) },
      }),
    )
    // It ends after another number of events each time, so also between a change and the news of it.
    for (let left = (drops++ % 9) + 1; left > 0 && heard.at(-1) !== all; left--) {
      const one = await line.next()
      if (one?.event.kind === 'changed') heard.push(one.event.change.revision)
    }
    await line.stop()
  }
  await working
  expect(sent).toBe(all)
  expect(heard).toEqual(inOrder(all))
  expect(drops).toBeGreaterThan(5)
})

test('a window that does not read holds up nobody, and hears everything in order when it reads again', async () => {
  const { ann, others, board, path } = await room('viewer'),
    [bob] = others,
    agent = await agentOf(ann)
  if (bob === undefined) throw new Error('No guest')
  const slow = listenTo(await connect(bob, board, { query: '?after=0' })),
    quick = await ann.open(board),
    all = 150
  await slow.next()
  for (const at of inOrder(all)) {
    expect((await agent('POST', `/boards/${board}/edits`, batch(0, box(`b_${at}`, at * 300)))).status).toBe(200)
    if (at % 10 === 0)
      await ann.send('POST', `${path}/here`, { connection: quick.me, here: { pointer: { x: at, y: 0 } } })
  }
  await quick.until((line) => line.all('changed').length === all)
  const events: LiveEvent[] = []
  let revision = 0
  while (revision < all) {
    const one = await slow.next()
    if (one === undefined) throw new Error('It ended')
    events.push(one.event)
    if (one.event.kind === 'changed') revision = one.event.change.revision
  }
  expect(events.flatMap((one) => (one.kind === 'changed' ? [one.change.revision] : []))).toEqual(inOrder(all))
  // Places are not news any more once somebody has moved on.
  expect(events.filter(({ kind }) => kind === 'moved').length).toBeLessThan(15)
  await slow.stop()
})

const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
test('two servers on one database: windows of each hear all changes, and what is sent to both happens once', async () => {
  const all = await openedBoards(staff),
    { db, another, ann, id } = all,
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  closing.push(all.close, () => logged.mockRestore())
  const server = async () => {
    const one = await serverOn(all)
    closing.push(one.close, one.boards.settled)
    return one
  }
  type Server = Awaited<ReturnType<typeof server>>
  const servers = [await server(), await server()] as const,
    [old, next] = servers
  const windowOn = async ({ windowOf }: Server, who: Actor) => {
    const window = windowOf(who)
    closing.push(window.stop)
    await window.until(() => window.heard.length > 0)
    return window
  }
  const windows = [await windowOn(old, ann), await windowOn(next, ann)]
  const add = ({ boards }: Server, name: string, x: number) =>
    boards.edit(ann, id, {
      ...{ changeId: `add-${name}`, says: 'Add', baseRevision: 0 },
      edits: [{ edit: 'addFrame', id: `b_${name}`, x, y: 0, width: 80, height: 60, label: name } satisfies RawEdit],
    })

  // One request that was sent to the one that stops, and again to the one that starts.
  const twice = await Promise.all(servers.map((one) => add(one, 'same', 0)))
  expect(twice[0]).toMatchObject({ revision: 1 })
  expect(twice[1]).toEqual(twice[0])
  const [made] = twice
  if (made === undefined || isRefusal(made)) throw new Error('Refused')
  const undo = { changeId: 'undo-same', connection: 'c', undoes: made.id },
    undone = await Promise.all(servers.map(({ boards }) => boards.undo(ann, id, undo)))
  expect(undone[0]).toMatchObject({ revision: 2 })
  expect(undone[1]).toEqual(undone[0])

  // Enough that both make snapshots, one of them for a board that the other has taken further.
  await Promise.all(inOrder(118).map((at) => add(servers[at % 3 === 0 ? 0 : 1], String(at), at * 100)))
  await vi.waitFor(() => {
    for (const { revisions } of windows) expect(revisions()).toEqual(inOrder(120))
  }, 5_000)
  await Promise.all(servers.map(({ boards }) => boards.settled()))
  for (const { boards } of servers) expect((await boards.version(id, 120)) ?? {}).toHaveProperty('revision', 120)

  // The one that heard nothing of its own accord is as it should be as soon as it is asked for something.
  const last = await add(old, 'last', 0)
  expect(last).toMatchObject({ revision: 121 })
  await add(next, 'last', 0)
  const [here, there, stored] = await Promise.all(
    [old.boards, next.boards, (await another()).boards].map(async (boards) => {
      const { revision, snapshot } = await boards.read(id)
      return { revision, contents: Buffer.from(snapshot()).toString() }
    }),
  )
  expect(here).toMatchObject({ revision: 121 })
  expect(there).toEqual(here)
  expect(stored).toEqual(here)
  const kept = await db.all<{ key: string }>('SELECT key FROM files WHERE starts_with(key, $1)', [id]),
    snapshot = await db.one<{ revision: number; parts: number }>('SELECT revision, parts FROM snapshots')
  expect(kept).toHaveLength(snapshot?.parts ?? 0)
  expect(snapshot?.revision).toBeGreaterThanOrEqual(50)
})
