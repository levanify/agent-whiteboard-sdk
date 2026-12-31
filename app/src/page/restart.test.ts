import { expect, test, vi } from 'vitest'
import {
  as,
  box,
  disk,
  Line,
  labels,
  lasting,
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

/** What a page does while its server stops and starts again, and when its line drops at a bad moment. */

test('a page goes on while its server stops and starts, and all it did is saved once and in order', async () => {
  const server = await lasting(),
    { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.together.connection).toBeDefined())
  mine.edit([box('zero')], 'Add zero')
  await settled(mine)
  await mine.together.startRound()
  mine.edit([box('one', 300)], 'Add one')
  mine.edit([box('two', 600)], 'Add two')
  // One of them can be at the server now, and its answer never comes. If it was not begun, that is an error there.
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await server.stop()
  logged.mockRestore()
  mine.edit([box('three', 900)], 'Add three')
  mine.edit([box('wrong', 1_200)], 'Add wrong')
  await mine.undo()
  const { privately } = mine.together
  privately.write(plum)
  privately.settle()
  expect(labels(mine)).toEqual(['zero', 'one', 'two', 'three'])
  await vi.waitFor(() => expect(mine.isSafe).toBe(true))
  await server.startAgain()
  // The page tries again after longer and longer times.
  await settled(mine, 20_000)
  await vi.waitFor(() => expect(privately.isSaved).toBe(true), 20_000)

  expect(labels(mine)).toEqual(['zero', 'one', 'two', 'three'])
  expect(says(mine)).toEqual([])
  expect(await saysOf(id)).toEqual(['Add three', 'Add two', 'Add one', 'Add zero'])
  await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]))
  const other = await visit(id, disk())
  expect(labels(other)).toEqual(labels(mine))
  await vi.waitFor(() => expect(notesOf(other)).toEqual(['Plum']))
  // Undo still knows what was done before, in the same order.
  await mine.undo()
  expect([notesOf(mine), labels(mine)]).toEqual([[], ['zero', 'one', 'two', 'three']])
  for (const left of [
    ['zero', 'one', 'two'],
    ['zero', 'one'],
  ]) {
    await mine.undo()
    expect(labels(mine)).toEqual(left)
  }
})

test('a page that closes while its server is away hands its changes to the next page, also after a restart', async () => {
  const server = await lasting(),
    { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  await server.stop()
  mine.edit([box('two', 300)], 'Add two')
  mine.edit([{ edit: 'renameFrame', id: 'b_two', label: 'Second' }], 'Write')
  await vi.waitFor(() => expect(mine.isSafe).toBe(true))
  mine.close()
  // Opened from what this browser has, and closed once more.
  const between = await visit(id, kept)
  expect(labels(between)).toEqual(['one', 'Second'])
  between.edit([box('three', 600)], 'Add three')
  await vi.waitFor(() => expect(between.isSafe).toBe(true))
  between.close()

  await server.startAgain()
  const after = await visit(id, kept)
  await settled(after)
  expect(labels(after)).toEqual(['one', 'Second', 'three'])
  expect(await saysOf(id)).toEqual(['Add three', 'Write', 'Add two', 'Add one'])
  expect(await waitsIn(kept)).toEqual([])
})

test('a page that closes after an answer was lost hands on what was done on top of it', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  now.losesAnswers = true
  mine.edit([box('two')], 'Add two')
  await vi.waitFor(async () => expect(await saysOf(id)).toEqual(['Add two']))
  now.isOnline = false
  mine.edit([{ edit: 'renameFrame', id: 'b_two', label: 'Second' }], 'Write')
  await vi.waitFor(() => expect(mine.isSafe).toBe(true))
  mine.close()

  now.losesAnswers = false
  now.isOnline = true
  const after = await visit(id, kept)
  expect(labels(after)).toEqual(['Second'])
  expect(await saysOf(id)).toEqual(['Write', 'Add two'])
  expect(await waitsIn(kept)).toEqual([])
})

test('an undo whose answer is lost is sent again as the same one, and so is a redo', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const mine = await visit(id, disk())
  mine.edit([box('one')], 'Add one')
  mine.edit([box('two', 300)], 'Add two')
  await settled(mine)
  for (const [press, history, left] of [
    [mine.undo, ['Undo', 'Add two', 'Add one'], ['one']],
    [mine.redo, ['Undo', 'Undo', 'Add two', 'Add one'], ['one', 'two']],
  ] as const) {
    now.losesAnswers = true
    const pressed = press()
    // The server has done it, and the page does not know.
    await vi.waitFor(async () => expect(await saysOf(id)).toEqual(history), 20_000)
    await vi.waitFor(() => expect(mine.view().connected).toBe(false))
    now.losesAnswers = false
    await pressed
    await vi.waitFor(() => expect(labels(mine)).toEqual(left), 20_000)
    expect(await saysOf(id)).toEqual(history)
  }
  expect(mine.view()).toMatchObject({ canUndo: true, canRedo: false })
  const fresh = await visit(id, disk())
  expect(labels(fresh)).toEqual(['one', 'two'])
  await vi.waitFor(() => expect(fresh.view().members).toHaveLength(1))
})

test('a line that drops between a change and the news of it tells it when it is back, once', async () => {
  const { id, bob } = await shared()
  const theirs = await as(bob, () => visit(id, disk())),
    [bobs] = Line.all,
    mine = await visit(id, disk())
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  await vi.waitFor(() => expect(labels(theirs)).toEqual(['one']))
  bobs?.drop()
  mine.edit([box('two', 300)], 'Add two')
  mine.edit([{ edit: 'renameFrame', id: 'b_one', label: 'uno' }], 'Rename')
  await settled(mine)
  expect(labels(theirs)).toEqual(['one'])
  expect(theirs.view().connected).toBe(false)
  // Meanwhile the other one works too, on the board as they know it.
  theirs.edit([box('three', 600)], 'Add three')
  await as(bob, async () => bobs?.connect())
  await as(bob, () => settled(theirs))
  await vi.waitFor(() => expect(labels(theirs)).toEqual(['uno', 'two', 'three']), 20_000)
  await vi.waitFor(() => expect(labels(mine)).toEqual(['uno', 'two', 'three']))
  expect(await saysOf(id)).toEqual(['Add three', 'Rename', 'Add two', 'Add one'])
  expect(says(theirs)).toEqual([])
})
