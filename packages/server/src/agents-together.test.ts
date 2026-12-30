import { viewOf } from '@agent-whiteboard/engine'
import { expect, test, vi } from 'vitest'
import { agentOf, type Browser, batch, box, labelsOn, noteOf, origin, room, staff } from './windows.testing.ts'

test('an agent cannot vote for its person, but can run a timer and a vote', async () => {
  const { ann, board } = await room()
  const agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  expect((await agent('POST', `/boards/${board}/timer`, { do: 'start', seconds: 90 })).body.timer).toMatchObject({
    byName: 'Claude for Ann Lee',
    length: 90_000,
  })
  const { vote } = (await agent('POST', `/boards/${board}/vote`, { frames: ['b_1'] })).body
  expect(vote).toMatchObject({ state: 'open', each: 3 })
  const ballot = { vote: vote.id, votes: ['b_1'] }
  expect((await agent('POST', `/boards/${board}/ballot`, ballot)).status).toBe(404)
  const key = staff.people.allow(ann.who.id, { name: 'Voter' })
  const direct = await ann.app.request(`/api/boards/${board}/ballot`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, Origin: origin },
    body: JSON.stringify(ballot),
  })
  expect(direct.status).toBe(401)
})

test('an agent is shown under its own name, where it works', async () => {
  const { ann, board, idOf } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 300)))
  const shown = await line.until(({ people }) => people.find(({ via }) => via === 'agent'))
  expect(shown).toMatchObject({
    id: await idOf(ann),
    name: 'Claude for Ann Lee',
    here: { chosen: ['b_1', 'b_2'], pointer: { x: 400, y: 50 } },
  })
  expect(line.people).toHaveLength(2)
})

test('what an agent changed is marked for a moment, and the agent stays in sight', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  const marked = (chosen: readonly string[]) =>
    line.until(({ people }) => people.find(({ via, here }) => via === 'agent' && here.chosen?.length === chosen.length))
  await marked(['b_1'])
  vi.advanceTimersByTime(4_000)
  expect(await marked([])).toMatchObject({ here: { pointer: { x: 100, y: 50 } } })
})

test('an agent that draws a loose line is shown at that line', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  const loose = { edit: 'connectFrames', id: 'e_1', from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, label: '' }
  expect((await agent('POST', `/boards/${board}/edits`, batch(0, loose))).status).toBe(200)
  const shown = await line.until(({ people }) => people.find(({ via }) => via === 'agent'))
  expect(shown.here).toEqual({ chosen: ['e_1'], pointer: { x: 100, y: 0 } })
})

test('an agent writes for its person, and changes only what it wrote itself', async () => {
  const here = await room('editor'),
    { ann, board, path, others } = here,
    [ben] = others as [Browser],
    agent = await agentOf(ben, 'Claude')
  const write = (body: object) => agent('POST', `/boards/${board}/private-notes/note`, { x: 0, y: 0, ...body })
  expect((await write({ words: 'Too early' })).body.message).toContain('Start them first')
  const { body: started } = await agent('POST', `/boards/${board}/private-notes`, {})
  expect(started.privateNotes).toMatchObject({ byName: 'Claude for Guest 0', notes: [] })
  await ben.send('POST', `${path}/private-note`, noteOf(started.privateNotes.id, 'b_ben', 'Plum'))
  expect((await write({ id: 'b_ben', words: 'Mine now' })).status).toBe(400)
  expect((await agent('POST', `/boards/${board}/private-notes/note/b_ben/delete`, {})).status).toBe(403)
  const { id } = (await write({ words: 'Fig' })).body
  expect((await write({ id, words: 'Fig tree' })).status).toBe(200)
  const { id: gone } = (await write({ words: 'Not this' })).body
  expect((await agent('POST', `/boards/${board}/private-notes/note/${gone}/delete`, {})).status).toBe(200)
  // Its person reads what it wrote, and others do not.
  const mine = (await ben.open(board)).meeting.round?.notes
  expect(mine?.map((note) => (note.whose === 'mine' ? note.words : ''))).toEqual(['Plum', 'Fig tree'])
  expect((await ann.open(board)).meeting.round?.notes.map(({ whose }) => whose)).toEqual(['theirs', 'theirs'])
  expect((await agent('POST', `/boards/${board}/private-notes/reveal`, {})).body).toEqual({ revision: 1 })
  expect(await labelsOn(ann, path)).toEqual(['Plum', 'Fig tree'])
})
test('an agent shows everybody a place under its own name, and its own person is asked too', async () => {
  const { ann, others, board, idOf } = await room('viewer', 'viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const lines = [await ann.open(board), await bob.open(board)],
    agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 2_800)))
  const asked = await agent('POST', `/boards/${board}/gather`, { ids: ['b_1', 'b_2'] })
  // The other guest has not opened the board.
  expect(asked).toEqual({ status: 200, body: { people: ['Ann Lee', 'Guest 0'] } })
  for (const line of lines) {
    const { connection, name } = await line.until((one) => one.all('gathered')[0]),
      shown = line.people.find((one) => one.connection === connection)
    expect(name).toBe('Claude for Ann Lee')
    // Whoever goes there sees both frames, whatever the size of their window.
    expect(shown).toMatchObject({ via: 'agent', id: await idOf(ann) })
    expect(viewOf(connection, line.people, { x: 0, y: 0, zoom: 1, width: 1_560, height: 800 })).toMatchObject({
      x: 1_500,
      y: 50,
      zoom: 0.5,
    })
  }
  // When it goes on with its work, those who look on follow the work and do not stay at the old place.
  await agent('POST', `/boards/${board}/edits`, batch(1, box('b_3', 9_000)))
  const later = await lines[0]?.until(({ people }) => people.find(({ here }) => here.chosen?.includes('b_3')))
  expect(later?.here).toEqual({ chosen: ['b_3'], pointer: { x: 9_100, y: 50 } })

  const refusedFor = async (body: object) => (await agent('POST', `/boards/${board}/gather`, body)).body.refused
  expect(await refusedFor({})).toBe('invalid')
  expect(await refusedFor({ ids: ['b_1'], region: { x: 0, y: 0, width: 1, height: 1 } })).toBe('invalid')
  expect(await refusedFor({ ids: ['b_1', 'b_gone'] })).toBe('deleted')
  const small = { region: { x: 5_000, y: 5_000, width: 2, height: 2 } }
  let last = await agent('POST', `/boards/${board}/gather`, small)
  const near = lines[0]?.people.find(({ via }) => via === 'agent')?.connection ?? ''
  expect(viewOf(near, lines[0]?.people ?? [], { x: 0, y: 0, zoom: 1, width: 800, height: 500 })?.zoom).toBe(1)
  for (let tries = 0; tries < 10 && last.status === 200; tries++)
    last = await agent('POST', `/boards/${board}/gather`, small)
  expect(last).toMatchObject({ status: 429, body: { refused: 'too_many' } })
  // An agent that does too much does not take the turn of its person.
  const own = { connection: lines[0]?.me, emoji: '👍', at: { x: 0, y: 0 } }
  expect((await ann.send('POST', `/api/boards/${board}/react`, own)).status).toBe(200)
})

test('people see the reaction of an agent and whose it is, and it is not kept', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  const reply = await agent('POST', `/boards/${board}/reaction`, { emoji: '🎉', at: { x: 40, y: 50 } })
  expect(reply.body).toEqual({ people: ['Ann Lee'] })
  const { reacted } = await line.until((one) => one.all('reacted')[0])
  expect(reacted).toMatchObject({ emoji: '🎉', at: { x: 40, y: 50 } })
  expect(line.people.find((one) => one.connection === reacted.connection)).toMatchObject({
    name: 'Claude for Ann Lee',
    here: { pointer: { x: 40, y: 50 } },
  })
  expect((await agent('GET', `/boards/${board}`)).body.revision).toBe(0)
  expect((await agent('POST', `/boards/${board}/reaction`, { emoji: 'no', at: { x: 0, y: 0 } })).status).toBe(400)
})

test('an agent learns who can open the board and who is there, without their addresses', async () => {
  const { ann, others, board, idOf } = await room('commenter', 'viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  await bob.open(board)
  const { body } = await (await agentOf(ann))('GET', `/boards/${board}/people`)
  expect(body.count).toBe(3)
  expect(body.people).toContainEqual({ id: await idOf(ann), name: 'Ann Lee', role: 'owner', isHere: false })
  expect(body.people).toContainEqual({ id: await idOf(bob), name: 'Guest 0', role: 'commenter', isHere: true })
  expect(JSON.stringify(body)).not.toContain('@')
})

test('an agent takes a vote off the board, and nobody can read it any more', async () => {
  const { ann, board } = await room()
  const agent = await agentOf(ann),
    line = await ann.open(board)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  const vote = (await agent('POST', `/boards/${board}/vote`, { frames: ['b_1'] })).body.vote.id
  await line.until(({ meeting }) => meeting.vote !== null)
  expect((await agent('POST', `/boards/${board}/vote/${vote}/clear`, {})).status).toBe(200)
  await line.until(({ meeting }) => meeting.vote === null)
  expect((await agent('GET', `/boards/${board}/meeting`)).body.vote).toBeNull()
  expect((await agent('POST', `/boards/${board}/vote/${vote}/clear`, {})).body.refused).toBe('deleted')
})
