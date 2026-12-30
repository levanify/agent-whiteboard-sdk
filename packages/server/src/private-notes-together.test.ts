import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AccessError, hostApp, signHostPerson } from '@agent-access/client'
import { board as boardType, type Role } from '@agent-whiteboard/engine'
import { expect, test, vi } from 'vitest'
import { createWhiteboard, peopleOf } from './index.ts'
import {
  agentOf,
  allThat,
  Browser,
  batch,
  box,
  type Line,
  labelsOn,
  noteOf,
  origin,
  pause,
  room,
  roundIn,
  staff,
  start,
} from './windows.testing.ts'

test('what somebody writes privately reaches nobody else before the reveal, and then everybody', async () => {
  const here = await room('editor', 'viewer'),
    { ann, board, path, others, idOf } = here,
    [ben, vic] = others as [Browser, Browser]
  const [anns, bens, vics] = [await ann.open(board), await ben.open(board), await vic.open(board)]
  const round = await roundIn(here)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'PLUM'))).status).toBe(200)
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'PEAR', 200))).status).toBe(200)
  // Others see that a note is there and whose, and its writer sees the words.
  const [seen, own] = [
    await anns.until((line) => line.meeting.round?.notes.length === 2 && line.meeting.round.notes),
    await bens.until((line) => line.meeting.round?.notes.length === 2 && line.meeting.round.notes),
  ]
  expect(seen[0]).toEqual({ whose: 'theirs', id: 'b_ben', byName: 'Guest 0', x: 0, y: 0 })
  expect(own[0]).toEqual({ whose: 'mine', id: 'b_ben', byName: 'Guest 0', x: 0, y: 0, words: 'PLUM' })
  // Changing only the words is told to nobody else, not even that it happened.
  const told = vics.all('meeting').length
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'PLUM TREE'))
  await bens.until((line) => JSON.stringify(line.meeting).includes('PLUM TREE'))
  await pause(60)
  expect(vics.all('meeting')).toHaveLength(told)
  expect(await allThat(ann, anns, path)).not.toContain('PLUM')
  expect(await allThat(vic, vics, path)).not.toMatch(/PLUM|PEAR/)
  // Not even the agent of the writer reads them.
  const agent = await agentOf(ben)
  expect(JSON.stringify((await agent('GET', `/boards/${board}/meeting`)).body)).not.toContain('PLUM')
  // Only editors reveal.
  expect((await vic.send('POST', `${path}/round/${round}/reveal`)).status).toBe(403)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  await vics.until((line) => line.meeting.round === null && line.all('changed').length === 1)
  expect(await labelsOn(vic, path)).toEqual(['PLUM TREE', 'PEAR'])
  const [change] = vics.all('changed')
  expect(change?.change.says).toBe('Reveal 2 private notes')
  const { frames } = boardType.open(new TextEncoder().encode((await vic.send('GET', path)).body.snapshot))
  expect(Array.from(frames.values(), ({ noteOwner }) => noteOwner)).toEqual([await idOf(ben), await idOf(ann)])
  // It is one step to undo and to do again.
  const undone = await ann.send('POST', `${path}/undo`, {
    changeId: 'undo-reveal',
    connection: 'c',
    undoes: change?.change.id,
  })
  expect(await labelsOn(vic, path)).toEqual([])
  const again = { changeId: 'redo-reveal', connection: 'c', undoes: undone.body.change.id }
  expect((await ann.send('POST', `${path}/undo`, again)).status).toBe(200)
  expect(await labelsOn(vic, path)).toEqual(['PLUM TREE', 'PEAR'])
})
test('a second reveal and a note that comes too late are refused, and nothing is there twice', async () => {
  const here = await room('editor'),
    { ann, path, others } = here,
    [ben] = others as [Browser]
  const round = await roundIn(here)
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))
  expect(await roundIn(here)).toBe(round)
  const both = await Promise.all([ann, ben].map((who) => who.send('POST', `${path}/round/${round}/reveal`)))
  expect(both.map(({ status }) => status).toSorted()).toEqual([200, 409])
  const late = await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum tree'))
  expect([late.status, late.body.message]).toEqual([409, 'These private notes are revealed already'])
  // Nor does it slip into the next round.
  const next = await roundIn(here)
  expect(next).not.toBe(round)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_late', 'Late'))).status).toBe(409)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(next, 'b_ben', 'Again'))).body.message).toMatch(
    /not on the board yet/,
  )
  expect(await labelsOn(ann, path)).toEqual(['Plum'])
  // A round without notes just ends.
  expect((await ann.send('POST', `${path}/round/${next}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(['Plum'])
})
test('nobody touches the private note of somebody else', async () => {
  const here = await room('editor', 'commenter'),
    { ann, board, path, others } = here,
    [ben, cat] = others as [Browser, Browser]
  const round = await roundIn(here),
    line = await ben.open(board)
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Mine now'))).status).toBe(400)
  expect((await ann.send('DELETE', `${path}/private-note/b_ben`)).status).toBe(403)
  expect((await cat.send('POST', `${path}/private-note`, noteOf(round, 'b_cat', 'Kiwi'))).status).toBe(403)
  // Nor from another board, where the ID is not taken.
  const elsewhere = `/api/boards/${(await ann.send('POST', '/api/boards', { title: 'Other' })).body.id}`,
    other = await roundIn({ ann, path: elsewhere })
  expect((await ann.send('POST', `${elsewhere}/private-note`, noteOf(other, 'b_ben', 'Mine now'))).status).toBe(400)
  const mine = await line.until((one) => one.meeting.round?.notes[0])
  expect(mine).toMatchObject({ whose: 'mine', words: 'Plum' })
  // Somebody puts a frame with the same ID on the board. That does not hold up the reveal.
  const agent = await agentOf(ann)
  expect((await agent('POST', `/boards/${board}/edits`, batch(0, box('b_ben')))).status).toBe(200)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(['b_ben', 'Plum'])
  expect((await ben.send('DELETE', `${path}/private-note/b_ben`)).status).toBe(409)
})
test('whoever loses access takes their private notes along, and whoever only leaves does not', async () => {
  const here = await room('editor', 'editor', 'editor'),
    { ann, board, path, others, remove } = here,
    [ben, cat, dan] = others as [Browser, Browser, Browser]
  const round = await roundIn(here),
    line = await ann.open(board),
    bens = await ben.open(board)
  for (const [who, id, words] of [
    [ben, 'b_ben', 'Plum'],
    [cat, 'b_cat', 'Kiwi'],
    [dan, 'b_dan', 'Lime'],
  ] as const)
    await who.send('POST', `${path}/private-note`, noteOf(round, id, words))
  const there = (one: Line) => one.meeting.round?.notes.map(({ id }) => id).join()
  await line.until((one) => there(one) === 'b_ben,b_cat,b_dan')
  // Ben only closes the page.
  bens.stop()
  await remove(cat)
  await line.until((one) => there(one) === 'b_ben,b_dan')
  expect((await cat.send('POST', `${path}/private-note`, noteOf(round, 'b_cat', 'Still here'))).status).toBe(404)
  // Dan may only read from now on, and then writes again.
  const role = (as: Role) => staff.share(ann.app, ann.cookie, path.split('/')[3] ?? '', dan.who, as)
  await role('viewer')
  await line.until((one) => there(one) === 'b_ben')
  await role('editor')
  await line.until((one) => there(one) === 'b_ben,b_dan')
  await ann.send('POST', `${path}/round/${round}/reveal`)
  expect(await labelsOn(ann, path)).toEqual(['Plum', 'Lime'])
  expect(JSON.stringify(line.heard)).not.toContain('Kiwi')
})
test('no note is lost when Agent Access cannot say whether its writer may still write', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'private-')),
    file = join(folder, 'boards.db'),
    first = createWhiteboard({ database: file, origin, people: staff.people }),
    ann = new Browser(first.app),
    ben = new Browser(first.app, staff.join('Ben'))
  const { id: board } = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body,
    path = `/api/boards/${board}`,
    round = await roundIn({ ann, path })
  await staff.share(first.app, ann.cookie, board, ben.who, 'editor')
  await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'Pear'))
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))
  await first.close()

  let isAway = true
  const { people } = staff,
    call: typeof people.call = (name, asked) =>
      isAway && name === 'members'
        ? Promise.reject(new AccessError('upstream', 'Nobody there'))
        : people.call(name, asked),
    second = createWhiteboard({ database: file, origin, people: { ...people, call } }),
    again = new Browser(second.app, ann.who)
  const refused = await again.send('POST', `${path}/round/${round}/reveal`)
  expect([refused.status, refused.body]).toEqual([
    502,
    { refused: 'upstream', message: expect.stringMatching(/Try again soon.*still private/) },
  ])
  expect(await labelsOn(again, path)).toEqual([])
  isAway = false
  expect((await again.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(again, path)).toEqual(['Pear', 'Plum'])
  await second.close()
  rmSync(folder, { recursive: true })
})
test('a note that the reveal leaves out stays with its writer, and is back when they are let in again', async () => {
  const here = await room('editor'),
    { ann, board, path, others, remove } = here,
    [cat] = others as [Browser]
  const round = await roundIn(here)
  await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'Pear'))
  await cat.send('POST', `${path}/private-note`, noteOf(round, 'b_cat', 'Kiwi'))
  await remove(cat)
  const line = await ann.open(board)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  // For everybody else the round is over.
  await line.until((one) => one.all('changed').length === 1 && one.meeting.round === null)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(409)
  expect(await labelsOn(ann, path)).toEqual(['Pear'])
  await staff.share(ann.app, ann.cookie, board, cat.who, 'editor')
  const next = await roundIn(here)
  expect(next).not.toBe(round)
  expect((await cat.open(board)).meeting.round?.notes).toMatchObject([{ whose: 'mine', id: 'b_cat', words: 'Kiwi' }])
  expect(JSON.stringify(line.heard)).not.toContain('Kiwi')
  expect((await ann.send('POST', `${path}/round/${next}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(['Pear', 'Kiwi'])
})
test.each([
  ['are revealed', 'editor', ['Plum']],
  ['are left out if nobody there may write any more', 'viewer', []],
] as const)('in an app that names nobody who is away, the notes of somebody who left %s', async (_, role, labels) => {
  const secret = 's'.repeat(40),
    people = hostApp({ ...peopleOf(origin), secret, signInUrl: `${origin}/app` }),
    { app, close } = createWhiteboard({ database: ':memory:', origin, people })
  const enter = async (name: string) => {
    const who = { id: name, name, organizations: [{ id: 'acme', name: 'Acme' }] },
      token = await signHostPerson(secret, origin, who, { seconds: 3_000 }),
      { headers } = await app.request(`/access/enter?${new URLSearchParams({ token })}`)
    const cookie = headers.getSetCookie().map((one) => one.split(';')[0])
    return new Browser(app, staff.join(name), cookie.join('; '))
  }
  const [ann, ben] = [await enter('ann'), await enter('ben')]
  const { id: board } = (await ann.send('POST', '/api/boards', { title: 'Plan', organization: 'acme' })).body,
    path = `/api/boards/${board}`,
    share = (role: Role) => ann.send('POST', `${path}/sharing`, { principal: 'organization:acme', role })
  expect((await share('editor')).status).toBe(200)
  const round = await roundIn({ ann, path })
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))).status).toBe(200)
  // Later nobody remembers that he was here.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 40_000 })
  expect((await share(role)).status).toBe(200)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(labels)
  await close()
})
test('private notes are still there after a restart, and go along with no copy, export or deleted board', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'private-')),
    file = join(folder, 'boards.db')
  const first = createWhiteboard({ database: file, origin, people: staff.people })
  const ann = new Browser(first.app)
  const { id: board } = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body,
    path = `/api/boards/${board}`,
    round = await roundIn({ ann, path })
  await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'Pear'))
  await first.close()

  const again = new Browser(start(file), ann.who)
  const line = await again.open(board)
  expect(line.meeting.round).toMatchObject({ id: round, byName: 'Ann Lee', notes: [{ whose: 'mine', words: 'Pear' }] })
  const copy = (await again.send('POST', `${path}/duplicate`, { title: 'Copy' })).body.id
  expect(await labelsOn(again, `/api/boards/${copy}`)).toEqual([])
  expect((await again.open(copy)).meeting.round).toBeNull()
  const agent = await agentOf(again)
  expect(JSON.stringify((await agent('POST', `/boards/${board}/file`, { format: 'board' })).body)).not.toContain('Pear')
  // While the board is deleted there is nothing to see or to reveal. Brought back, it goes on.
  await again.send('DELETE', path)
  expect((await again.send('POST', `${path}/round/${round}/reveal`)).status).toBe(404)
  await again.send('POST', `${path}/bring-back`)
  expect((await again.open(board)).meeting.round?.notes).toHaveLength(1)
  expect((await again.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(again, path)).toEqual(['Pear'])
  rmSync(folder, { recursive: true })
})
test('there is an end to how many private notes there are and how long they get', async () => {
  const here = await room('editor'),
    { ann, path, others } = here,
    [ben] = others as [Browser]
  const round = await roundIn(here)
  const long = await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_long', 'x'.repeat(2_001)))
  expect([long.status, long.body.message]).toEqual([400, 'A private note holds at most 2000 letters'])
  for (let at = 0; at < 100; at++)
    expect((await ann.send('POST', `${path}/private-note`, noteOf(round, `b_${at}`, `${at}`))).status).toBe(200)
  const more = await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_more', 'One more'))
  expect([more.status, more.body.message]).toEqual([429, expect.stringContaining('100 private notes')])
  // One that is there can still be changed, and somebody else still has room.
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_1', 'New'))).status).toBe(200)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))).status).toBe(200)
})
