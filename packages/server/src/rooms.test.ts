import { type Change, isRefusal, type LiveEvent } from '@agent-whiteboard/engine'
import { Effect, Exit, Fiber, Latch, Stream } from 'effect'
import { afterEach, expect, test, vi } from 'vitest'
import { openedBoards } from './opened.testing.ts'
import { serverOn } from './rooms.testing.ts'
import type { Actor } from './rules/people.ts'
import { makeLine } from './services/line.ts'
import { atEachMoment, Stopped, stoppable } from './stopped.testing.ts'
import { box, staff } from './windows.testing.ts'

/** What windows hear at bad moments, on a server without HTTP around it. */
const closing: (() => unknown)[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const close of closing.splice(0).reverse()) await close()
})
const never = 1_000_000
async function boardOfAnn() {
  const all = await openedBoards(staff),
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  closing.push(all.close, () => logged.mockRestore())
  const server = async (options: Parameters<typeof serverOn>[1] = {}) => {
    const one = await serverOn(all, options)
    closing.push(one.close)
    return one
  }
  return { ...all, server, logged }
}
type Server = Awaited<ReturnType<typeof serverOn>>
const add = async ({ boards }: Server, who: Actor, board: string, name: string): Promise<number> => {
  const made = await boards.edit(who, board, {
    ...{ changeId: `change-${name}`, says: 'Add', baseRevision: 0 },
    edits: [box(`b_${name}`)],
  })
  if (isRefusal(made)) throw new Error(made.message)
  return made.revision
}

test('what another server saved reaches a window that was there before, also if somebody comes in between', async () => {
  const { server, ann, id } = await boardOfAnn(),
    [mine, other] = [await server({ checkEvery: never }), await server({ checkEvery: never })],
    first = mine.windowOf(ann)
  await first.until(() => first.all('people').length > 0)
  await add(other, ann, id, 'one')
  await other.boards.rename(ann, id, 'New name')
  // With the second window this server learns of both.
  const second = mine.windowOf(ann)
  await second.until(() => second.revisions().length === 1)
  await mine.run(mine.rooms.check)
  await first.until(() => first.revisions().length === 1)
  expect([first.revisions(), second.revisions()]).toEqual([[1], [1]])
  expect([first, second].map((window) => window.all('board').at(-1)?.title)).toEqual(['New name', 'New name'])
})

test('no window hears of a change that was not saved, and each hears of one that was', async () => {
  const { server, ann, id } = await boardOfAnn(),
    { db: database, stopAt, hasStopped } = stoppable(),
    mine = await server({ database }),
    window = mine.windowOf(ann)
  await window.until(() => window.all('people').length > 0)
  let count = 0
  await atEachMoment(async (moment) => {
    const name = String(++count),
      before = window.revisions().at(-1) ?? 0
    stopAt(moment)
    const done = await add(mine, ann, id, name).catch((error: unknown) => error)
    if (!hasStopped()) return false
    expect(done).toBeInstanceOf(Stopped)
    const { revision } = await mine.boards.read(id)
    expect(revision).toBe(moment === 'answer' ? before + 1 : before)
    // Whoever made it does not know that it was saved. Everybody else soon does.
    await window.until(() => (window.revisions().at(-1) ?? 0) === revision)
    return true
  })
  const last = await add(mine, ann, id, 'last')
  await window.until(() => window.revisions().at(-1) === last)
  expect(window.revisions()).toEqual(Array.from({ length: last }, (_, at) => at + 1))
})

test('whoever goes away while they wait for the board was never there, and holds up nobody', async () => {
  const { server, ann, signUp, id } = await boardOfAnn(),
    mine = await server(),
    bob = await signUp('bob')
  await mine.boards.share(id, { principal: `person:${bob.person.id}`, role: 'viewer' }, () => undefined)
  const busy = Latch.makeUnsafe(false),
    working = mine.boards.turn(id, () => Effect.runPromise(busy.await)),
    early = mine.windowOf(bob),
    window = mine.windowOf(ann)
  await early.stop()
  busy.openUnsafe()
  await working
  await window.until(() => window.all('people').length > 0)
  expect(early.heard).toEqual([])
  expect(window.all('people').flatMap(({ people }) => people.map(({ name }) => name))).toEqual(['ann'])

  const late = mine.windowOf(bob)
  await window.until(() => window.all('people').at(-1)?.people.length === 2)
  await late.stop()
  await window.until(() => window.all('people').at(-1)?.people.length === 1)
  expect(await mine.run(mine.rooms.peopleOn(id))).toEqual(new Set([ann.person.id]))
})

test('a slow window that loses the board hears nothing but that, however far behind it is', async () => {
  const { server, ann, signUp, id } = await boardOfAnn(),
    mine = await server(),
    bob = await signUp('bob'),
    principal = `person:${bob.person.id}` as const
  await mine.boards.share(id, { principal, role: 'viewer' }, () => undefined)
  const taken = Latch.makeUnsafe(false),
    slow = mine.windowOf(bob, { slowly: () => taken.await }),
    quick = mine.windowOf(ann)
  await slow.until(() => slow.heard.length === 1)
  for (let at = 1; at <= 5; at++) await add(mine, ann, id, String(at))
  await quick.until(() => quick.revisions().length === 5)
  await mine.boards.unshare(id, principal, () => undefined)
  taken.openUnsafe()
  expect(Exit.isSuccess(await slow.over())).toBe(true)
  expect(slow.heard.map(({ kind }) => kind)).toEqual(['joined', 'closed'])
  expect(slow.heard.at(-1)).toEqual({ kind: 'closed', why: 'no_access' })
})

test('when the server stops, lines end without a word, so that pages connect again', async () => {
  const { server, ann, id, logged } = await boardOfAnn(),
    mine = await server(),
    window = mine.windowOf(ann)
  await window.until(() => window.all('people').length > 0)
  await mine.run(mine.rooms.agentAt(id, ann.person.id, 'Claude for ann'))
  await mine.close()
  expect(Exit.isSuccess(await window.over())).toBe(true)
  expect(window.all('closed')).toEqual([])
  expect(logged).not.toHaveBeenCalled()
})

test('who cannot be asked for is out, and the looks at who is here go on after one that failed', async () => {
  const { server, ann, signUp, id, logged } = await boardOfAnn()
  let fails = 0
  const mine = await server({
      database: (db) => ({
        ...db,
        one: (text, values) =>
          text.includes('timers') && fails > 0
            ? Effect.suspend(() => {
                fails--
                return Effect.die(new Error('The database is away'))
              })
            : db.one(text, values),
      }),
    }),
    bob = await signUp('bob')
  await mine.boards.share(id, { principal: `person:${bob.person.id}`, role: 'viewer' }, () => undefined)
  let answers: Effect.Effect<Actor | undefined> = Effect.succeed(bob)
  const window = mine.windowOf(ann),
    other = mine.windowOf(bob, { now: Effect.suspend(() => answers) })
  await window.until(() => window.all('people').at(-1)?.people.length === 2)
  // The news of the timer cannot be read at first. The next look tells it.
  const { timer } = mine.meetings
  fails = 1
  await timer(ann, id, { do: 'start', seconds: 60 })
  await window.until(() => window.all('meeting').at(-1)?.meeting.timer)
  expect(fails).toBe(0)
  expect(logged).toHaveBeenCalledTimes(1)
  expect(logged.mock.lastCall?.[0]).toBe('Telling the people on a board what is new failed:')

  answers = Effect.die(new Error('Nobody there'))
  await other.over()
  expect(other.heard.at(-1)).toEqual({ kind: 'closed', why: 'signed_out' })
  await window.until(() => window.all('people').at(-1)?.people.length === 1)
})

test('an agent is shown for a minute after the last thing that it did', async () => {
  const { server, ann, id } = await boardOfAnn(),
    mine = await server({ checkEvery: never }),
    window = mine.windowOf(ann)
  await window.until(() => window.all('people').length > 0)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const works = (here: object) => mine.run(mine.rooms.agentAt(id, ann.person.id, 'Claude for ann', here)),
    shown = async (after: number) => {
      await vi.advanceTimersByTimeAsync(after)
      return window
        .all('people')
        .at(-1)
        ?.people.find(({ via }) => via === 'agent')
    }
  const connection = await works({ chosen: ['b_1'], pointer: { x: 1, y: 2 } })
  expect(await shown(3_900)).toMatchObject({ connection, here: { chosen: ['b_1'] } })
  expect(await shown(200)).toMatchObject({ connection, here: { chosen: [], pointer: { x: 1, y: 2 } } })
  await shown(50_000)
  expect(await works({ chosen: ['b_2'] })).toBe(connection)
  expect(await shown(59_900)).toMatchObject({ connection, here: { chosen: [], pointer: { x: 1, y: 2 } } })
  expect(await shown(200)).toBeUndefined()
})

test('a reader who is cut off while a change is read gets that change next', async () => {
  const change = { revision: 1 } as Change
  let isSlow = true
  const line = makeLine(0, () => (isSlow ? Effect.never : Effect.succeed(change)))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const next = yield* Stream.toPull(line.events),
          reading = yield* Effect.forkChild(next)
        yield* Effect.yieldNow
        yield* Fiber.interrupt(reading)
        isSlow = false
        const expected: readonly LiveEvent[] = [{ kind: 'changed', change }]
        expect(yield* next).toEqual(expected)
      }),
    ),
  )
})

test('whoever is gone without a word is out for the others once they are signed out, and holds up no stop', async () => {
  const { server, ann, signUp, id } = await boardOfAnn(),
    mine = await server(),
    bob = await signUp('bob')
  await mine.boards.share(id, { principal: `person:${bob.person.id}`, role: 'viewer' }, () => undefined)
  let isIn = true
  const gone = mine.windowOf(bob, {
      slowly: () => Effect.never,
      now: Effect.sync(() => (isIn ? bob : undefined)),
    }),
    window = mine.windowOf(ann)
  closing.push(gone.stop)
  await window.until(() => window.all('people').at(-1)?.people.length === 2)
  for (let at = 1; at <= 3; at++) await add(mine, ann, id, String(at))
  await window.until(() => window.revisions().length === 3)
  // Nobody can tell a line that is slow from one whose reader is gone. It stays, and takes nothing that it does not read.
  expect(gone.heard.map(({ kind }) => kind)).toEqual(['joined'])
  isIn = false
  await window.until(() => window.all('people').at(-1)?.people.length === 1)
  expect(await mine.run(mine.rooms.peopleOn(id))).toEqual(new Set([ann.person.id]))
  await mine.close()
  expect(Exit.isSuccess(await window.over())).toBe(true)
})

test('500 windows on one board all hear a change, also beside one that does not read', {
  timeout: 60_000,
}, async () => {
  const { server, ann, signUp, id } = await boardOfAnn(),
    mine = await server({ checkEvery: never }),
    people = await Promise.all(Array.from({ length: 10 }, (_, at) => signUp(`Guest ${at}`)))
  await mine.boards.share(id, { principal: `organization:${staff.home}`, role: 'viewer' }, () => undefined)
  const stuck = mine.windowOf(ann, { slowly: () => Effect.never }),
    windows = people.flatMap((who) => Array.from({ length: 50 }, () => mine.windowOf(who)))
  closing.push(stuck.stop)
  const [first] = windows
  if (first === undefined) throw new Error('No window')
  await first.until(() => first.all('people').at(-1)?.people.length === 501, 30_000)
  await add(mine, ann, id, 'one')
  await add(mine, ann, id, 'two')
  await first.until(() => windows.every((window) => window.revisions().length === 2), 10_000)
  for (const window of windows) expect(window.revisions()).toEqual([1, 2])
  expect(stuck.heard).toHaveLength(1)
  // Those who come at once are told of together.
  expect(first.all('people').length).toBeLessThan(400)

  await Promise.all(windows.slice(1).map((window) => window.stop()))
  await first.until(() => first.all('people').at(-1)?.people.length === 2, 10_000)
  expect(await mine.run(mine.rooms.peopleOn(id))).toEqual(new Set([ann.person.id, people[0]?.person.id]))
})

test('a change that is being saved when the server stops is saved, and a window hears of it from the next server', async () => {
  const { server, ann, id } = await boardOfAnn(),
    [begun, goOn] = [Latch.makeUnsafe(false), Latch.makeUnsafe(false)]
  let isSlow = false
  const mine = await server({
      database: (db) => ({
        ...db,
        transaction: (work, options) =>
          db.transaction(
            Effect.tap(work, () =>
              Effect.suspend(() => {
                if (!isSlow) return Effect.void
                begun.openUnsafe()
                return goOn.await
              }),
            ),
            options,
          ),
      }),
    }),
    window = mine.windowOf(ann)
  await add(mine, ann, id, 'one')
  await window.until(() => window.revisions().length === 1)
  isSlow = true
  // It belongs to a request, which goes on while everything closes.
  const saving = Effect.runPromise(
    mine.changes.edit(ann, id, { changeId: 'change-two', says: 'Add', baseRevision: 0, edits: [box('b_two')] }),
  )
  await Effect.runPromise(begun.await)
  let isClosed = false
  const stopping = mine.close().then(() => {
    isClosed = true
  })
  // The line ends at once. The change is not saved yet, so nobody heard of it, and the server waits for it.
  expect(Exit.isSuccess(await window.over())).toBe(true)
  expect([window.revisions(), window.all('closed'), isClosed]).toEqual([[1], [], false])
  goOn.openUnsafe()
  expect(await saving).toMatchObject({ revision: 2 })
  await stopping
  const next = await server(),
    again = next.windowOf(ann, { after: 1 })
  await again.until(() => again.revisions().length > 0)
  expect(again.revisions()).toEqual([2])
})
