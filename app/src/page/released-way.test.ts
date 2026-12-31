/** How a page called `@agent-whiteboard/react` in version 0.8.0. Whoever wrote such a page changes nothing in it. */
import {
  boardCopies,
  forgetCopies,
  forgetWaitingChanges,
  Keep,
  LiveBoard,
  lateInWords,
  MemoryBoard,
  StillBoard,
  sendLateChanges,
  waitingChanges,
} from '@agent-whiteboard/react'
import { expect, test, vi } from 'vitest'
import { box, disk, labels, now, open, request, settled, shared, visit } from './offline.testing.ts'

/** What was asked of the server, each with what it carried, in the order of asking. */
function asked(): string[] {
  const all: string[] = []
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    all.push(`${init.method ?? 'GET'} ${path.split('?')[0]} ${String(init.body ?? '')}`)
    return request(path, init)
  })
  return all
}
/** A place to keep things that tells when it was used. */
function watched(kept: Keep): { readonly keep: Keep; readonly uses: () => number } {
  let uses = 0
  const keep = new Keep((work) => {
    uses++
    return kept.database(work)
  })
  return { keep, uses: () => uses }
}
const already = (promise: unknown, isAsked: boolean) =>
  expect([promise instanceof Promise, isAsked]).toEqual([true, true])

test('a board without a server is saved and opened again', async () => {
  const board = new MemoryBoard()
  let told = 0
  const stop = board.subscribe(() => told++)
  board.edit([box('one')] as Parameters<typeof board.edit>[0])
  expect(told).toBe(1)
  stop()
  const again = new MemoryBoard(board.save())
  expect([...again.view().reader.frames.keys()]).toEqual(['b_one'])
  const still = new StillBoard('w_1', 'Plan', 3, board.save())
  expect(still.edit()).toMatchObject({ refusal: { refused: 'not_allowed' } })
  await expect(still.sendFile()).rejects.toBeInstanceOf(Error)
})

test('what gives a promise has asked before it gives it', async () => {
  const { id } = await shared(),
    all = asked(),
    kept = disk()
  const since = () => all.splice(0)
  const opening = LiveBoard.open(id, '', kept)
  const { keep, uses } = watched(kept)
  const live = await opening
  open.push(live)
  since()

  live.edit([box('one')], 'Add one')
  await settled(live)
  since()
  // Steps go one after another, so these ask a moment later, also when nobody waits for them.
  expect(live.undo()).toBeInstanceOf(Promise)
  await vi.waitFor(() => expect(labels(live)).toEqual([]))
  expect(live.redo()).toBeInstanceOf(Promise)
  await vi.waitFor(() => expect(labels(live)).toEqual(['one']))

  const { together } = live
  const steps: [string, () => Promise<unknown>][] = [
    ['gather', () => together.gather()],
    ['reactions', () => together.react('👍', { x: 1, y: 2 })],
    ['timer', () => together.startTimer(60)],
    ['timer', () => together.timer('stop')],
    ['round', () => together.startRound()],
    ['votes', () => together.startVote(['b_one'], 2)],
  ]
  for (const [path, step] of steps) {
    since()
    const promise = step()
    expect([path, promise instanceof Promise, since().length]).toEqual([path, true, 1])
    await promise
  }

  const before = uses()
  const waiting = waitingChanges('u_ann', '', keep)
  already(waiting, uses() > before)
  expect(await waiting).toMatchObject({ boards: expect.any(Array) })
  for (const begin of [
    () => sendLateChanges(id, '', keep),
    () => forgetWaitingChanges('u_ann', '', keep),
    () => boardCopies(keep),
    () => forgetCopies(keep, () => false),
  ]) {
    const earlier = uses(),
      promise = begin()
    already(promise, uses() > earlier)
    await promise
  }
})

test('what is given is read at once: the caller may change it right after', async () => {
  const { id } = await shared(),
    all = asked(),
    live = await visit(id, disk())
  const edits = [box('one')]
  live.edit(edits, 'Add one')
  edits.splice(0)
  await settled(live)
  expect(labels(live)).toEqual(['one'])
  const spot = { x: 5, y: 6 },
    frames = ['b_one']
  all.splice(0)
  const reacting = live.together.react('👍', spot)
  spot.x = 99
  const voting = live.together.startVote(frames, 2)
  frames.splice(0)
  await Promise.all([reacting, voting])
  expect(all.find((one) => one.includes('react'))).toContain('"x":5')
  expect(all.find((one) => one.includes('vote'))).toContain('b_one')
  const bytes = new Uint8Array([1, 2, 3]),
    name = live.sendFile({ bytes: async () => bytes })
  expect(name).toBeInstanceOf(Promise)
  expect(typeof (await name)).toBe('string')
})

test('what goes wrong is an Error with a message for a person, and changes that wait are told', async () => {
  const { id } = await shared(),
    kept = disk()
  const missing = LiveBoard.open('w_none', '', kept)
  expect(missing).toBeInstanceOf(Promise)
  const wrong = await missing.catch((error: unknown) => error)
  expect(wrong).toBeInstanceOf(Error)
  expect((wrong as Error).constructor).toBe(Error)
  const live = await visit(id, kept)
  now.isOnline = false
  const offline = await LiveBoard.open('w_other', '', disk()).catch((error: unknown) => error)
  expect([(offline as Error).constructor, (offline as Error).message]).toEqual([
    Error,
    'There is no connection to the server, and this browser has no copy of this board',
  ])
  live.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(live.isSafe).toBe(true))
  live.close()
  expect((await boardCopies(kept)).map(({ title, role }) => [title, role])).toEqual([['Plan', 'owner']])
  now.isOnline = true
  const late = await sendLateChanges(undefined, '', kept)
  expect(late).toEqual({ saved: 1, refused: [], left: 0 })
  expect(lateInWords(late)).toEqual(['1 change you made without a connection is saved now'])
})

test('a page may write into what boardCopies gives, and nobody else sees it', async () => {
  const { id } = await shared(),
    kept = disk()
  await visit(id, kept)
  await vi.waitFor(async () => expect(await boardCopies(kept)).toHaveLength(1))
  for (const copy of await boardCopies(kept)) {
    copy.title = 'Mine'
    copy.person.name = 'Me'
  }
  expect((await boardCopies(kept)).map(({ title }) => title)).toEqual(['Plan'])
})
