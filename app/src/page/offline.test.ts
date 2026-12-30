import {
  forgetWaitingChanges,
  keptInBrowser,
  type LateChanges,
  LiveBoard,
  lateInWords,
  sendLateChanges,
  waitingChanges,
} from '@agent-whiteboard/react'
import { expect, test, vi } from 'vitest'
import {
  box,
  disk,
  labels,
  notesOf,
  now,
  plum,
  request,
  saysOf,
  send,
  settled,
  studio,
  visit,
  waitsIn,
  withBob,
  written,
} from './offline.testing.ts'

test('what the server refuses after a reload is named, with the reason, and the rest is saved', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = now.cookie
  const bob = await withBob(id)
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  now.isOnline = false
  mine.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Ann' }], 'Rename one')
  mine.edit([box('two', 300)], 'Add two')
  mine.close()
  now.isOnline = true

  now.cookie = bob.cookie
  // Somebody else on the same computer does not send them.
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 0, refused: [], left: 0 })
  const theirs = await visit(id, disk())
  theirs.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Bob' }], 'Rename')
  await settled(theirs)

  now.cookie = ann
  const late = await sendLateChanges(undefined, '', kept)
  expect(late).toEqual({
    saved: 1,
    refused: [{ board: id, says: 'Rename one', message: expect.stringContaining('bob changed this') }],
    left: 0,
  } satisfies LateChanges)
  expect(lateInWords(late, () => 'Plan')).toEqual([
    '1 change you made without a connection is saved now',
    expect.stringMatching(/^“Rename one” on Plan, made without a connection, was not saved\. bob changed this/),
  ])
  expect(labels(await visit(id, kept))).toEqual(['By Bob', 'two'])
})

test('changes stay in the browser while the server cannot be reached', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  now.isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  expect(await sendLateChanges(undefined, '', kept)).toMatchObject({ saved: 0 })
  expect(await waitsIn(kept)).toHaveLength(1)
  now.isOnline = true
  expect(await sendLateChanges(undefined, '', kept)).toMatchObject({ saved: 1, left: 0 })
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 0, refused: [], left: 0 })
})

test('a page left open does not send its changes as the next person who signs in to this browser', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = now.cookie,
    annId = (await send('GET', '/api/me')).person.id
  const { cookie: bobs } = await withBob(id)
  const left = await visit(id, kept)
  now.isOnline = false
  left.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(left.isSafe).toBe(true))
  now.isOnline = true
  now.cookie = bobs

  await vi.waitFor(() => expect(left.view().closed).toBe('signed_out'), 5_000)
  expect(await saysOf(id)).toEqual([])
  const bobId = (await send('GET', '/api/me')).person.id
  expect(await waitingChanges(bobId, '', kept)).toMatchObject({ count: 0, boards: [] })
  const theirs = await visit(id, kept)
  expect(labels(theirs)).toEqual([])
  expect(theirs.view().notices).toEqual([])
  expect(await waitingChanges(annId, '', kept)).toEqual({ count: 1, boards: [id] })

  now.cookie = ann
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 1, refused: [], left: 0 })
  expect((await send('GET', `/api/boards/${id}/history`)).changes[0]).toMatchObject({ says: 'Add one', byName: 'ann' })
})

test('waiting changes of one person can be thrown away without touching those of another', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = (await send('GET', '/api/me')).person.id
  const { cookie: bobs } = await withBob(id)
  const mine = await visit(id, kept)
  now.isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  now.isOnline = true
  now.cookie = bobs
  const bob = (await send('GET', '/api/me')).person.id
  const theirs = await visit(id, kept)
  now.isOnline = false
  theirs.edit([box('two')], 'Add two')
  theirs.close()

  await forgetWaitingChanges(ann, '', kept)
  expect((await waitingChanges(ann, '', kept)).count).toBe(0)
  expect((await waitingChanges(bob, '', kept)).count).toBe(1)
})

test('somebody who lost access is told what was not saved, also when the board does not open', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = now.cookie
  const { cookie: bob, id: bobId } = await withBob(id)
  now.cookie = bob
  const theirs = await visit(id, kept)
  now.isOnline = false
  theirs.edit([box('two')], 'Add two')
  theirs.close()
  now.isOnline = true
  now.cookie = ann
  await send('DELETE', `/api/boards/${id}/sharing`, { principal: `member:${studio}:${bobId}` })

  now.cookie = bob
  await expect(LiveBoard.open(id, '', kept)).rejects.toThrow(/“Add two”, made without a connection, was not saved/)
  expect(await waitsIn(kept)).toEqual([])
  now.cookie = ann
  expect(await saysOf(id)).toEqual([])
})

test('when the browser refuses storage, changes last as long as the page and the person is asked before it closes', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    ann = (await send('GET', '/api/me')).person.id
  // Node has no IndexedDB, as in a browser that refuses it.
  const mine = await visit(id, keptInBrowser)
  now.isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.edit([box('two')], 'Add two')
  await new Promise((done) => setTimeout(done, 20))
  expect(mine.isSafe).toBe(false)
  expect(keptInBrowser.atRisk()).toBe(2)
  expect(await waitingChanges(ann)).toEqual({ count: 2, boards: [id] })
  // Back to the list of boards, in the same page.
  mine.close()
  now.isOnline = true
  expect(await sendLateChanges()).toEqual({ saved: 2, refused: [], left: 0 })
  expect(keptInBrowser.atRisk()).toBe(0)
  expect(await saysOf(id)).toEqual(['Add two', 'Add one'])
})

test('what a closed window could not send is sent by another window of the board when the connection is back', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const one = await visit(id, kept),
    two = await visit(id, kept)
  await vi.waitFor(() => expect(one.together.connection).toBeDefined())
  await one.together.startRound()
  await vi.waitFor(() => expect(notesOf(two)).toEqual([]))
  now.isOnline = false
  one.edit([box('one')], 'Add one')
  two.edit([box('two', 300)], 'Add two')
  two.together.privately.write(plum)
  await written()
  two.close()
  await vi.waitFor(() => expect(one.view().connected).toBe(false))
  now.isOnline = true
  await vi.waitFor(() => expect(labels(one).toSorted()).toEqual(['one', 'two']), 10_000)
  await vi.waitFor(() => expect(notesOf(one)).toEqual(['Plum']), 10_000)
  await settled(one)
  await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]))
}, 20_000)

test('a page that is older than the server says so, and its last changes are saved when it is loaded again', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const live = await visit(id, kept),
    other = await visit(id, disk())
  await vi.waitFor(() => expect(live.view().members).toHaveLength(1))
  now.fromServer = (text) => text.replaceAll('"edit":"addFrame"', '"edit":"addHologram"')
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (String(init?.body).includes('b_mine')) throw new TypeError('Failed to fetch')
    return request(path, init)
  })
  live.edit([box('mine', 300)], 'Add mine')
  other.edit([box('new')], 'Add something new')
  await vi.waitFor(() => expect(live.view().closed).toBe('newer'))
  expect(live.view().waiting).toBe(1)
  await vi.waitFor(() => expect(live.isSafe).toBe(true))
  live.close()
  now.fromServer = (text) => text
  vi.stubGlobal('fetch', request)
  expect(labels(await visit(id, kept))).toEqual(['new', 'mine'])
})
test('a page that is older than a board says why it cannot open it', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  vi.stubGlobal('fetch', async (path: string) => {
    const response = await request(path)
    return new Response((await response.text()).replace('frames', 'holograms'), response)
  })
  await expect(LiveBoard.open(id, '', disk())).rejects.toThrow('Load this page again')
})
test('news of a kind that a page does not know is passed over', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const live = await visit(id, disk()),
    other = await visit(id, disk())
  now.fromServer = (text) => text.replaceAll('"kind":"members"', '"kind":"smell"')
  other.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(labels(live)).toEqual(['one']))
  expect(live.view().closed).toBeUndefined()
})
