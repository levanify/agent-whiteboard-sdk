import { waitingChanges } from '@agent-whiteboard/react'
import { expect, test, vi } from 'vitest'
import {
  as,
  box,
  disk,
  labels,
  notesOf,
  now,
  plum,
  says,
  saysOf,
  send,
  settled,
  shared,
  visit,
  waitsIn,
} from './offline.testing.ts'

test('undo right after writing a private note takes that back, and not an older change of the board', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const mine = await visit(id, disk())
  await vi.waitFor(() => expect(mine.together.connection).toBeDefined())
  mine.edit([box('one')], 'Add one')
  await mine.together.startRound()
  const { privately } = mine.together
  for (const words of ['', 'P', 'Pl', 'Plum']) privately.write({ ...plum, words })
  privately.settle()
  privately.write({ ...plum, words: 'Plum tree' })
  privately.settle()
  await mine.undo()
  expect([notesOf(mine), labels(mine)]).toEqual([['Plum'], ['one']])
  await mine.undo()
  expect([notesOf(mine), labels(mine)]).toEqual([[], ['one']])
  await mine.redo()
  expect(notesOf(mine)).toEqual(['Plum'])
  await mine.undo()
  await mine.undo()
  expect([notesOf(mine), labels(mine)]).toEqual([[], []])
  await mine.redo()
  await mine.redo()
  expect([notesOf(mine), labels(mine)]).toEqual([['Plum'], ['one']])
  // It needs no connection.
  now.isOnline = false
  privately.remove(plum.id)
  privately.settle()
  await mine.undo()
  expect(notesOf(mine)).toEqual(['Plum'])
  now.isOnline = true
  await vi.waitFor(() => expect(privately.isSaved).toBe(true), 10_000)
  await mine.together.reveal(mine.together.view().meeting.round?.id ?? '')
  await vi.waitFor(() => expect(labels(mine)).toEqual(['one', 'Plum']))
  // Now the reveal is what was done last.
  await mine.undo()
  expect(labels(mine)).toEqual(['one'])
}, 30_000)

test('undo without a connection takes back at once what the server never had, and it never hears of it', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  now.isOnline = false
  mine.edit([box('two', 300)], 'Add two')
  mine.edit([box('three', 600)], 'Add three')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  await mine.undo()
  expect(labels(mine)).toEqual(['one', 'two'])
  expect(mine.view().waiting).toBe(1)
  await mine.redo()
  expect(labels(mine)).toEqual(['one', 'two', 'three'])
  await mine.undo()
  now.isOnline = true
  await settled(mine)
  expect(labels(mine)).toEqual(['one', 'two'])
  expect(await saysOf(id)).toEqual(['Add two', 'Add one'])
  expect(await waitsIn(kept)).toEqual([])
  await mine.redo()
  await settled(mine)
  expect(labels(await visit(id, disk()))).toEqual(['one', 'two', 'three'])
})

test('a change that may have reached the server is taken back here at once, and there as soon as it can be', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.view().members).toHaveLength(1))
  now.losesAnswers = true
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  expect(await saysOf(id)).toEqual(['Add one'])
  now.isOnline = false
  now.losesAnswers = false
  await mine.undo()
  expect(labels(mine)).toEqual([])
  // The same frame again, which the server only takes once the first one is gone.
  await mine.redo()
  mine.edit([{ edit: 'renameFrame', id: 'b_one', label: 'uno' }], 'Rename')
  expect(labels(mine)).toEqual(['uno'])
  now.isOnline = true
  await settled(mine)
  expect(labels(mine)).toEqual(['uno'])
  expect(mine.view().notices).toEqual([])
  expect(labels(await visit(id, disk()))).toEqual(['uno'])
  expect(await waitsIn(kept)).toEqual([])
})

test('what was taken back without a connection stays so when the page is closed before the server knows', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    me = (await send('GET', '/api/me')).person.id
  const mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.view().members).toHaveLength(1))
  now.losesAnswers = true
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  now.isOnline = false
  now.losesAnswers = false
  await mine.undo()
  await vi.waitFor(() => expect(mine.isSafe).toBe(true))
  mine.close()
  // Signing out asks about it, or it would stay on the board.
  expect((await waitingChanges(me, '', kept)).count).toBe(1)
  // Opened again without a connection, by another page of this browser.
  const again = await visit(id, kept)
  expect(labels(again)).toEqual([])
  again.close()
  now.isOnline = true
  const after = await visit(id, kept)
  expect(labels(after)).toEqual([])
  expect(after.view().notices).toEqual([])
  expect(await waitsIn(kept)).toEqual([])
})

test('undo of what the server has says that it waits, and more presses do not add up', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const mine = await visit(id, disk())
  mine.edit([box('one')], 'Add one')
  mine.edit([box('two', 300)], 'Add two')
  await settled(mine)
  now.isOnline = false
  await mine.undo()
  expect(says(mine).at(-1)).toMatch(/saved already.*undone when the connection is back/)
  await mine.undo()
  await mine.undo()
  expect(says(mine)).toEqual([expect.stringMatching(/waits already/)])
  // Meanwhile what is only here can still be done and taken back.
  mine.edit([box('three', 600)], 'Add three')
  await mine.undo()
  expect(labels(mine)).toEqual(['one', 'two'])
  now.isOnline = true
  await vi.waitFor(() => expect(labels(mine)).toEqual(['one']), 5_000)
  await new Promise((done) => setTimeout(done, 200))
  expect(await saysOf(id)).toEqual(['Undo', 'Add two', 'Add one'])
  expect(says(mine)).toEqual(['The undo that waited is done'])
})

test('a change that others tell of before its own answer comes can be undone like any other', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const mine = await visit(id, disk())
  await vi.waitFor(() => expect(mine.view().members).toHaveLength(1))
  now.losesAnswers = 'answers'
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view()).toMatchObject({ connected: false, waiting: 0 }))
  await mine.undo()
  expect(says(mine).at(-1)).toMatch(/undone when the connection is back/)
  now.losesAnswers = false
  await vi.waitFor(() => expect(labels(mine)).toEqual([]), 5_000)
  expect(await saysOf(id)).toEqual(['Undo', 'Add one'])
})

test('whatever is lost on the way, what a person sees after editing, undo and redo is what the server has', async () => {
  for (let seed = 1; seed <= 12; seed++) {
    let state = seed
    const random = (below: number): number => {
      state = (state * 48_271) % 2_147_483_647
      return state % below
    }
    const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
      kept = disk()
    const mine = await visit(id, kept),
      shown: string[][] = [[]]
    let at = 0
    for (let step = 0; step < 14; step++) {
      const what = random(8)
      now.isOnline = random(3) > 0
      now.losesAnswers = [false, false, true, 'answers' as const][random(4)] ?? false
      if (what < 4) {
        mine.edit([box(`${step}`, step * 300)], `Add ${step}`)
        shown.splice(++at, Infinity, labels(mine))
      } else if (mine.view().waiting > 0 && !mine.view().connected && at > 0) {
        await mine.undo()
        expect(labels(mine), `seed ${seed}, step ${step}`).toEqual(shown[--at])
        if (what > 5) {
          await mine.redo()
          expect(labels(mine), `seed ${seed}, step ${step}`).toEqual(shown[++at])
        }
      }
      await new Promise((done) => setTimeout(done, random(40)))
    }
    now.isOnline = true
    now.losesAnswers = false
    await settled(mine)
    await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]), 5_000)
    expect(labels(mine), `seed ${seed}`).toEqual(shown[at])
    expect(mine.view().notices, `seed ${seed}`).toEqual([])
    expect(labels(await visit(id, disk())), `seed ${seed}`).toEqual(shown[at])
    mine.close()
  }
})

test.each(['the page is still open', 'the page was closed meanwhile'])(
  'what somebody else built on can no longer be taken back, and the person is told when %s',
  async (when) => {
    const { id, bob } = await shared(),
      kept = disk()
    const mine = await visit(id, kept)
    await vi.waitFor(() => expect(mine.view().members).toHaveLength(2))
    now.losesAnswers = true
    mine.edit([box('one')], 'Add one')
    await vi.waitFor(() => expect(mine.view().connected).toBe(false))
    now.losesAnswers = false
    const theirs = await as(bob, () => visit(id, disk()))
    const ann = now.cookie
    now.cookie = bob
    theirs.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Bob' }], 'Rename')
    await settled(theirs)
    now.cookie = ann
    now.isOnline = false
    await mine.undo()
    expect(labels(mine)).toEqual([])
    if (when === 'the page is still open') {
      now.isOnline = true
      await vi.waitFor(() => expect(labels(mine)).toEqual(['By Bob']), 5_000)
      expect(says(mine)).toEqual([expect.stringMatching(/^“Add one” is still on the board\. /)])
    } else {
      await vi.waitFor(() => expect(mine.isSafe).toBe(true))
      mine.close()
      now.isOnline = true
      const after = await visit(id, kept)
      expect(labels(after)).toEqual(['By Bob'])
      expect(says(after)).toEqual([expect.stringMatching(/taken back without a connection, is still there\. /)])
    }
    expect(await waitsIn(kept)).toEqual([])
  },
)
