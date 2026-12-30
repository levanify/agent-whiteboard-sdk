import { boardCopies, forgetWaitingChanges, LiveBoard, waitingChanges } from '@agent-whiteboard/react'
import { expect, test, vi } from 'vitest'
import { myBoards } from './my-boards.ts'
import {
  allOf,
  as,
  box,
  disk,
  labels,
  notesOf,
  now,
  plum,
  request,
  says,
  saysOf,
  send,
  settled,
  shared,
  studio,
  visit,
  waitsIn,
  written,
} from './offline.testing.ts'

test('changes made without a connection survive a reload and are saved once', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const before = await visit(id, kept)
  before.edit([box('one')], 'Add one')
  await settled(before)
  expect(await waitsIn(kept)).toEqual([])
  now.isOnline = false
  before.edit([box('two', 300)], 'Add two')
  before.edit([{ edit: 'renameFrame', id: 'b_two', label: 'Second' }], 'Write')
  expect(before.view().waiting).toBe(2)
  await vi.waitFor(() => expect(before.isSafe).toBe(true))
  before.close()

  now.isOnline = true
  const after = await visit(id, kept)
  expect(labels(after)).toEqual(['one', 'Second'])
  expect(after.view().notices.map((notice) => notice.message)).toEqual([
    '2 changes you made without a connection are saved now',
  ])
  expect(await waitsIn(kept)).toEqual([])
  expect((await send('GET', `/api/boards/${id}/history`)).changes.map((one: { says: string }) => one.says)).toEqual([
    'Write',
    'Add two',
    'Add one',
  ])
})

test('a board that was open before opens without a connection, with the time of its state and what was not sent', async () => {
  const { id, bob } = await shared(),
    kept = disk()
  const theirs = await as(bob, () => visit(id, disk())),
    mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  await as(bob, async () => {
    theirs.edit([box('two', 300)], 'Add two')
    await settled(theirs)
  })
  await vi.waitFor(() => expect(labels(mine)).toEqual(['one', 'two']))
  await written()
  now.isOnline = false
  mine.edit([box('three', 600)], 'Add three')
  await vi.waitFor(() => expect(mine.isSafe && mine.view().asOf).toBeTruthy())
  const lost = mine.view().asOf
  await written()
  mine.close()

  const later = await visit(id, kept)
  expect(labels(later)).toEqual(['one', 'two', 'three'])
  expect(later.view()).toMatchObject({ title: 'Plan', role: 'owner', connected: false, asOf: lost, waiting: 1 })
  later.edit([{ edit: 'renameFrame', id: 'b_three', label: 'Third' }], 'Write')
  expect(labels(later)).toEqual(['one', 'two', 'Third'])
  await written()
  later.close()
  // The browser was closed once more, and meanwhile somebody else went on.
  now.isOnline = true
  await as(bob, async () => {
    theirs.edit([box('four', 900)], 'Add four')
    await settled(theirs)
  })
  now.isOnline = false
  const last = await visit(id, kept)
  expect(labels(last)).toEqual(['one', 'two', 'Third'])
  now.isOnline = true
  await vi.waitFor(() => expect(labels(last)).toEqual(['one', 'two', 'four', 'Third']), 10_000)
  await settled(last)
  await vi.waitFor(() => expect(last.view()).toMatchObject({ connected: true, asOf: undefined }), 10_000)
  expect(says(last)).toEqual([])
  expect(await waitsIn(kept)).toEqual([])
  expect(await saysOf(id)).toEqual(['Write', 'Add three', 'Add four', 'Add two', 'Add one'])
}, 30_000)

test('a board that this browser never opened says that it has no copy', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  now.isOnline = false
  await expect(LiveBoard.open(id, '', disk())).rejects.toThrow(
    /no connection to the server, and this browser has no copy/,
  )
})

test('a change that was saved while its answer was lost is there once, also when opened without a connection', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  now.isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  const [row] = (await waitsIn(kept)) as [{ sent: object }]
  now.isOnline = true
  // It arrived, and another window of the same person has the newer board.
  await send('POST', `/api/boards/${id}/changes`, row.sent)
  const other = disk()
  await (await visit(id, other)).view()
  await written()
  await other.put(row as never)

  now.isOnline = false
  const later = await visit(id, other)
  now.isOnline = true
  await vi.waitFor(() => expect(later.view().waiting).toBe(0), 10_000)
  expect(labels(later)).toEqual(['one'])
  expect(await saysOf(id)).toEqual(['Add one'])
  // It is not stuck behind it.
  later.edit([box('two', 300)], 'Add two')
  await settled(later)
}, 20_000)

test('somebody whose access was taken away loses the copy as soon as there is a connection', async () => {
  const { id, ann, bob, bobId } = await shared(),
    kept = disk()
  now.cookie = bob
  const own = (await send('POST', '/api/boards', { title: 'Of Bob' })).id
  for (const one of [id, own]) (await visit(one, kept)).close()
  await written()
  expect((await boardCopies(kept)).map(({ title }) => title).toSorted()).toEqual(['Of Bob', 'Plan'])
  now.isOnline = false
  const theirs = await visit(id, kept)
  now.isOnline = true
  await as(ann, () => send('DELETE', `/api/boards/${id}/sharing`, { principal: `member:${studio}:${bobId}` }))
  await vi.waitFor(() => expect(theirs.view().closed).toBe('no_access'), 10_000)
  await vi.waitFor(async () => expect((await boardCopies(kept)).map(({ title }) => title)).toEqual(['Of Bob']))

  // Also one that is not open now, when the list of boards arrives.
  await as(ann, () =>
    send('POST', `/api/boards/${id}/sharing`, { principal: `member:${studio}:${bobId}`, role: 'viewer' }),
  )
  ;(await visit(id, kept)).close()
  await written()
  expect(await boardCopies(kept)).toHaveLength(2)
  await as(ann, () => send('DELETE', `/api/boards/${id}/sharing`, { principal: `member:${studio}:${bobId}` }))
  await myBoards(kept)
  expect((await boardCopies(kept)).map(({ title }) => title)).toEqual(['Of Bob'])
  expect(JSON.stringify(await allOf(kept))).not.toContain(id)
}, 30_000)

test('after signing out, in this window or in another, nothing of the boards is left in the browser', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    me = (await send('GET', '/api/me')).person.id
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  await written()
  expect(JSON.stringify(await allOf(kept))).toContain('one')
  await request('/access/signout', { method: 'POST' })
  await vi.waitFor(() => expect(mine.view().closed).toBe('signed_out'), 5_000)
  expect(mine.edit([box('two')], 'Add two')).toBeDefined()
  await forgetWaitingChanges(me, '', kept)
  await written()
  expect(await allOf(kept)).toEqual([])
})

test('when the browser is full, the boards that were not used for longest make room', async () => {
  const kept = disk((rows) => [...rows.keys()].filter((key) => key.startsWith('snapshot#')).length > 2)
  for (const title of ['First', 'Second', 'Third']) {
    ;(await visit((await send('POST', '/api/boards', { title })).id, kept)).close()
    await written()
  }
  expect((await boardCopies(kept)).map(({ title }) => title).toSorted()).toEqual(['Second', 'Third'])
})

test('a private note written without a connection survives a reload and stays private', async () => {
  const { id, ann, bob } = await shared(),
    kept = disk()
  const theirs = await as(bob, () => visit(id, disk()))
  const mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.together.connection).toBeDefined())
  await mine.together.startRound()
  await vi.waitFor(() => expect(notesOf(theirs)).toEqual([]))
  await written()
  now.isOnline = false
  mine.together.privately.write(plum)
  await vi.waitFor(() => expect(mine.together.view().unsaved.size).toBe(1))
  await written()
  expect((await waitingChanges(mine.view().me?.id ?? '', '', kept)).count).toBe(1)
  mine.close()

  const later = await visit(id, kept)
  expect(notesOf(later)).toEqual(['Plum'])
  expect(labels(later)).toEqual([])
  later.together.privately.write({ ...plum, words: 'Plum tree' })
  await written()
  now.isOnline = true
  now.cookie = ann
  await vi.waitFor(() => expect(notesOf(theirs)).toEqual(['theirs']), 10_000)
  await vi.waitFor(() => expect(later.together.privately.isSaved).toBe(true), 10_000)
  await written()
  expect(await waitsIn(kept)).toEqual([])
  expect([labels(later), notesOf(later)]).toEqual([[], ['Plum tree']])
}, 30_000)

test('words written without a connection come to the board if all was revealed before their writer is back', async () => {
  const { id, ann, bob } = await shared(),
    kept = disk()
  const theirs = await as(bob, () => visit(id, disk())),
    mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.together.connection).toBeDefined())
  await mine.together.startRound()
  const round = await vi.waitUntil(() => theirs.together.view().meeting.round?.id)
  await written()
  now.isOnline = false
  mine.together.privately.write(plum)
  await written()
  mine.close()
  now.isOnline = true
  expect(await as(bob, () => theirs.together.reveal(round))).toBeUndefined()
  now.cookie = ann
  const later = await visit(id, kept)
  await vi.waitFor(() => expect(labels(later)).toEqual(['Plum']), 10_000)
  await settled(later)
  expect(await waitsIn(kept)).toEqual([])
}, 30_000)

test('signing out also removes what an older release kept and this one cannot read, but nothing of others', async () => {
  const kept = disk(),
    of = (key: string, person: string) => ({ key, person, kind: 'change', address: '/api/boards/b', sent: 'old' })
  await kept.put(of('wait#1', 'ann'))
  await kept.put(of('wait#2', 'bob'))
  await kept.put({ key: 'wait#3' })
  await forgetWaitingChanges('ann', '', kept)
  expect(await waitsIn(kept)).toEqual([of('wait#2', 'bob')])
})
