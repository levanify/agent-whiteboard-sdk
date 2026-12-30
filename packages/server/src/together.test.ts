import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createWhiteboard } from './index.ts'
import { mostWindows } from './live.ts'
import {
  agentOf,
  Browser,
  batch,
  box,
  closing,
  type Line,
  origin,
  pause,
  prepared,
  room,
  staff,
  start,
} from './windows.testing.ts'

test('each window has its own pointer, and nothing of it is kept', async () => {
  const { ann, others, board, path } = await room('viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const first = await ann.open(board),
    second = await ann.open(board),
    theirs = await bob.open(board)
  expect((await first.until((line) => line.people.length === 3 && line.people)).map(({ name }) => name)).toEqual([
    'Ann Lee',
    'Ann Lee',
    'Guest 0',
  ])
  const say = (line: Line, here: object) => ann.send('POST', `${path}/here`, { connection: line.me, here })
  expect((await say(first, { pointer: { x: 10, y: 20 }, chosen: ['b_1'] })).status).toBe(200)
  await say(first, { pointer: { x: 11, y: 21 }, laser: [{ x: 11, y: 21 }] })
  const moved = await theirs.until((line) => line.all('moved')[0]?.moved)
  expect(moved).toEqual([
    { connection: first.me, here: { pointer: { x: 11, y: 21 }, chosen: ['b_1'], laser: [{ x: 11, y: 21 }] } },
  ])
  await say(second, { pointer: { x: 500, y: 500 } })
  await theirs.until((line) => line.all('moved').some((one) => one.moved[0]?.connection === second.me))
  expect(first.all('moved').flatMap((one) => one.moved.map(({ connection }) => connection))).toEqual([second.me])

  const late = await bob.open(board)
  expect(late.people.find(({ connection }) => connection === first.me)?.here).toEqual({
    pointer: { x: 11, y: 21 },
    chosen: ['b_1'],
  })
  first.stop()
  await late.until((line) => !line.people.some(({ connection }) => connection === first.me))
  expect((await ann.send('GET', path)).body.revision).toBe(0)
  expect((await ann.send('GET', `${path}/history`)).body.changes).toEqual([])
})

test('nobody speaks for the window of another, says too much, or says it too often', async () => {
  const { ann, others, board, path } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const mine = await ann.open(board),
    theirs = await bob.open(board)
  const say = (connection: string, here: object) => bob.send('POST', `${path}/here`, { connection, here })
  expect((await say(mine.me, { pointer: { x: 1, y: 1 } })).status).toBe(404)
  expect((await say(theirs.me, { chosen: Array(201).fill('b_1') })).status).toBe(400)
  expect((await say(theirs.me, { note: 'hello' })).status).toBe(400)
  expect((await say(theirs.me, { chosen: ['b_1'.repeat(20_000)] })).status).toBe(413)
  expect(
    (await bob.send('POST', `${path}/react`, { connection: theirs.me, emoji: 'words', at: { x: 0, y: 0 } })).status,
  ).toBe(400)
  const many = await Promise.all(Array.from({ length: 100 }, (_, x) => say(theirs.me, { pointer: { x, y: 0 } })))
  expect(many.filter(({ status }) => status === 429).length).toBeGreaterThan(20)
  await mine.until((line) => line.all('moved').length > 0)
  expect(mine.all('moved').length).toBeLessThan(20)
})

test('a reaction reaches everybody, and only editors call others to them', async () => {
  const { ann, others, board, path } = await room('viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const mine = await ann.open(board),
    theirs = await bob.open(board)
  await bob.send('POST', `${path}/react`, { connection: theirs.me, emoji: '🎉', at: { x: 3, y: 4 } })
  const [seen] = await mine.until((line) => line.all('reacted').length > 0 && line.all('reacted'))
  expect(seen?.reacted).toEqual({ connection: theirs.me, emoji: '🎉', at: { x: 3, y: 4 } })
  expect((await bob.send('POST', `${path}/gather`, { connection: theirs.me })).status).toBe(403)
  expect((await ann.send('POST', `${path}/gather`, { connection: mine.me })).status).toBe(200)
  expect(await theirs.until((line) => line.all('gathered')[0])).toMatchObject({ connection: mine.me, name: 'Ann Lee' })
  expect(mine.all('gathered')).toEqual([])
})

test('a timer is right for somebody who comes late, and only editors touch it', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T10:00:00Z') })
  const { ann, others, board, path } = await room('commenter')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const step = (who: Browser, body: object) => who.send('POST', `${path}/timer`, body)
  expect((await step(bob, { do: 'start', seconds: 60 })).status).toBe(403)
  expect((await step(ann, { do: 'start', seconds: 0 })).status).toBe(400)
  expect((await step(ann, { do: 'start', seconds: 300 })).status).toBe(200)
  vi.setSystemTime(new Date('2026-01-01T10:02:00Z'))
  const late = await bob.open(board)
  expect(late.meeting.timer).toEqual({ byName: 'Ann Lee', length: 300_000, left: 180_000, running: true })
  await step(ann, { do: 'pause' })
  vi.setSystemTime(new Date('2026-01-01T11:00:00Z'))
  await step(ann, { do: 'pause' })
  expect((await bob.open(board)).meeting.timer).toMatchObject({ left: 180_000, running: false })
  await step(ann, { do: 'resume' })
  vi.setSystemTime(new Date('2026-01-01T11:03:10Z'))
  expect((await bob.open(board)).meeting.timer).toMatchObject({ left: 0 })
  expect((await step(ann, { do: 'pause' })).status).toBe(404)
  vi.setSystemTime(new Date('2026-01-01T11:10:00Z'))
  expect((await bob.open(board)).meeting.timer).toBeNull()
  await step(ann, { do: 'start', seconds: 60 })
  await step(ann, { do: 'stop' })
  await late.until((line) => line.meeting.timer === null)
})

test('commenters and up vote, and nobody learns how before the vote is closed', async () => {
  const { ann, others, board, path } = await room('commenter', 'viewer')
  const [bob, eve] = others
  if (bob === undefined || eve === undefined) throw new Error('No guests')
  const agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 300), box('b_3', 600)))
  const ask = { frames: ['b_1', 'b_2'], each: 3 }
  expect((await bob.send('POST', `${path}/vote`, ask)).status).toBe(403)
  expect((await ann.send('POST', `${path}/vote`, { ...ask, frames: ['b_9'] })).status).toBe(404)
  expect((await ann.send('POST', `${path}/vote`, ask)).status).toBe(200)
  expect((await ann.send('POST', `${path}/vote`, ask)).body.message).toContain('Close it first')
  const lines = { ann: await ann.open(board), bob: await bob.open(board), eve: await eve.open(board) }
  const vote = lines.ann.meeting.vote?.id ?? ''
  const cast = (who: Browser, ...votes: string[]) => who.send('POST', `${path}/ballot`, { vote, votes })
  expect((await cast(eve, 'b_1')).status).toBe(403)
  expect((await cast(bob, 'b_1', 'b_1', 'b_2', 'b_2')).status).toBe(400)
  expect((await cast(bob, 'b_3')).status).toBe(400)
  expect((await cast(bob, 'b_1')).status).toBe(200)
  expect((await cast(bob, 'b_2', 'b_2')).status).toBe(200)
  expect((await cast(ann, 'b_1')).status).toBe(200)

  await lines.eve.until((line) => line.meeting.vote?.voted === 2)
  expect(lines.eve.meeting.vote).toEqual({ state: 'open', id: vote, byName: 'Ann Lee', ...ask, voted: 2, mine: [] })
  expect(lines.ann.meeting.vote).toMatchObject({ mine: ['b_1'] })
  expect(lines.bob.meeting.vote).toMatchObject({ mine: ['b_2', 'b_2'] })
  const early = (await agent('GET', `/boards/${board}/meeting`)).body.vote
  expect(Object.keys(early).sort()).toEqual(['byName', 'each', 'frames', 'id', 'state', 'voted'])
  const named = { vote, votes: ['b_1'], person: lines.ann.people[0]?.id }
  expect((await bob.send('POST', `${path}/ballot`, named)).status).toBe(400)
  expect((await bob.send('POST', `${path}/vote/${vote}/close`)).status).toBe(403)

  const closed = await agent('POST', `/boards/${board}/vote/${vote}/close`, {})
  expect(closed.body.vote).toMatchObject({
    state: 'closed',
    totals: [
      { frame: 'b_2', votes: 2, label: 'b_2' },
      { frame: 'b_1', votes: 1, label: 'b_1' },
    ],
  })
  await lines.bob.until((line) => line.meeting.vote?.state === 'closed')
  const [before, after] = ['open', 'closed'].map((state) =>
    [...lines.bob.all('meeting'), ...lines.eve.all('meeting')].filter(({ meeting }) => meeting.vote?.state === state),
  )
  expect(JSON.stringify(before)).not.toContain('totals')
  expect(JSON.stringify(after)).not.toContain('mine')
  expect((await cast(bob, 'b_1')).status).toBe(409)
  expect((await ann.send('DELETE', `${path}/vote/${vote}`)).status).toBe(200)
  await lines.bob.until((line) => line.meeting.vote === null)
})

test('ballots are still there after a restart', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-')),
    file = join(folder, 'boards.db')
  try {
    const first = createWhiteboard({ database: file, origin, people: staff.people })
    const ann = new Browser(first.app)
    const board = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
    await (await agentOf(ann))('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
    await first.close()

    const again = new Browser(start(file), ann.who)
    await again.send('POST', `/api/boards/${board}/vote`, { frames: ['b_1'], each: 1 })
    const { id } = (await again.open(board)).meeting.vote ?? { id: '' }
    await again.send('POST', `/api/boards/${board}/ballot`, { vote: id, votes: ['b_1'] })
    for (const close of closing.splice(0)) close()

    const third = new Browser(start(file), ann.who)
    expect((await third.open(board)).meeting.vote).toMatchObject({ state: 'open', voted: 1, mine: ['b_1'] })
  } finally {
    for (const close of closing.splice(0)) close()
    rmSync(folder, { recursive: true })
  }
})

test('whoever loses access loses the open board at once, with all that goes with it', async () => {
  const { ann, others, board, path, remove } = await room('editor', 'viewer')
  const [bob, eve] = others
  if (bob === undefined || eve === undefined) throw new Error('No guests')
  const agent = await agentOf(ann),
    theirs = await agentOf(bob, 'Helper')
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  await ann.send('POST', `${path}/vote`, { frames: ['b_1'], each: 1 })
  await theirs('GET', `/boards/${board}`)
  const line = await bob.open(board),
    watching = await eve.open(board)
  const vote = line.meeting.vote?.id ?? '',
    comment = await prepared(bob, board, [], { edit: 'addComment', at: 'b_1', text: 'Late' })
  await watching.until(({ people }) => people.some(({ name }) => name === 'Helper for Guest 0'))
  await remove(bob)
  await line.until((one) => one.isOver)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'no_access' })
  await agent('POST', `/boards/${board}/edits`, batch(1, box('b_2', 300)))
  await ann.send('POST', `${path}/timer`, { do: 'start', seconds: 60 })
  await pause(60)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'no_access' })
  await watching.until(({ people }) => !people.some(({ name }) => name.includes('Guest 0')))
  const tries = [
    ['here', { connection: line.me, here: { pointer: { x: 0, y: 0 } } }],
    ['react', { connection: line.me, emoji: '👍', at: { x: 0, y: 0 } }],
    ['gather', { connection: line.me }],
    ['timer', { do: 'stop' }],
    ['ballot', { vote, votes: ['b_1'] }],
    ['vote', { frames: ['b_1'], each: 1 }],
    [`vote/${vote}/close`, {}],
    ['changes', comment],
  ] as const
  for (const [what, body] of tries)
    expect([what, (await bob.send('POST', `${path}/${what}`, body)).status]).toEqual([what, 404])
  expect((await theirs('GET', `/boards/${board}/meeting`)).status).toBe(404)
  expect((await bob.open(board)).heard).toEqual([{ kind: 'closed', why: 'no_access' }])
})

test('signing out ends the open board of that session at once, and of no other', async () => {
  const { ann, others, board } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const elsewhere = new Browser(bob.app, bob.who, staff.people.signIn(bob.who.id))
  const line = await bob.open(board),
    other = await elsewhere.open(board)
  await bob.app.request('/access/signout', { method: 'POST', headers: { Cookie: bob.cookie, Origin: origin } })
  await line.until((one) => one.isOver)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'signed_out' })
  await (await agentOf(ann))('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  await other.until((one) => one.all('changed')[0])
  expect(line.all('changed')).toEqual([])
})

test('whoever leaves the organization, or whose account ends, is soon out of an open board', async () => {
  const { ann, others, board } = await room('editor', 'editor'),
    [bob, eve] = others
  if (bob === undefined || eve === undefined) throw new Error('No guests')
  const lines = [await bob.open(board), await eve.open(board)] as const
  staff.people.leave(bob.who.id, staff.home)
  staff.people.remove(eve.who.id)
  await Promise.all(lines.map((line) => line.until((one) => one.isOver)))
  expect(lines.map((line) => line.heard.at(-1))).toEqual([
    { kind: 'closed', why: 'no_access' },
    { kind: 'closed', why: 'signed_out' },
  ])
  await agentOf(ann).then((agent) => agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'))))
  expect(lines.flatMap((line) => line.all('changed'))).toEqual([])
})
test('a change that is still arriving when its person signs out is not made', async () => {
  const { ann, others, board, path } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const change = JSON.stringify(await prepared(bob, board, [], box('b_1')))
  let finish = (): void => undefined
  const slowly = new ReadableStream({
    start: (stream) => {
      const bytes = new TextEncoder().encode(change)
      stream.enqueue(bytes.slice(0, 10))
      finish = () => {
        stream.enqueue(bytes.slice(10))
        stream.close()
      }
    },
  })
  const cookie = bob.cookie
  const answer = bob.app.request(`${path}/changes`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin },
    body: slowly,
    duplex: 'half',
  } as RequestInit)
  await pause(20)
  await bob.app.request('/access/signout', { method: 'POST', headers: { Cookie: bob.cookie, Origin: origin } })
  finish()
  expect((await answer).status).toBe(401)
  expect((await ann.send('GET', path)).body.revision).toBe(0)
})

test('only somebody who can open the board can be mentioned', async () => {
  const { ann, others, board, path, idOf, remove } = await room('commenter')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const agent = await agentOf(ann),
    guest = { id: await idOf(bob), name: 'Guest 0' }
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  expect((await agent('GET', `/boards/${board}`)).body.people).toEqual([
    { id: await idOf(ann), name: 'Ann Lee' },
    guest,
  ])
  const say = { edit: 'addComment', at: 'b_1', text: 'Ask @guest 0 and @Zoe, not bob@guest 0' }
  await agent('POST', `/boards/${board}/edits`, batch(1, say))
  expect((await agent('GET', `/boards/${board}`)).body.comments).toMatchObject([{ mentions: [guest] }])

  const line = await ann.open(board)
  expect(line.all('members').at(-1)?.members).toContainEqual(guest)
  const zoe = { id: 'u_zoe', name: 'Zoe' }
  const toZoe = await prepared(ann, board, [zoe], { ...say, text: 'Look, @Zoe' })
  expect((await ann.send('POST', `${path}/changes`, toZoe)).body.message).toContain('Only people who can open')
  const toBob = await prepared(ann, board, [guest], { ...say, text: 'Look, @Guest 0' })
  expect((await ann.send('POST', `${path}/changes`, toBob)).status).toBe(200)
  const another = await prepared(ann, board, [guest], { ...say, text: 'Look, @Guest 0' })
  await remove(bob)
  await line.until((one) => one.all('members').at(-1)?.members.length === 1)
  expect((await ann.send('POST', `${path}/changes`, another)).status).toBe(403)
})

test('one person can open many windows, but not without end', async () => {
  const { ann, board } = await room()
  const lines: Line[] = []
  for (let at = 0; at < mostWindows; at++) lines.push(await ann.open(board))
  expect(lines.some((line) => line.all('closed').length > 0)).toBe(false)
  expect((await ann.open(board)).heard).toEqual([{ kind: 'closed', why: 'too_many_windows' }])
  lines[0]?.stop()
  await pause(20)
  expect((await ann.open(board)).all('joined')).toHaveLength(1)
})
