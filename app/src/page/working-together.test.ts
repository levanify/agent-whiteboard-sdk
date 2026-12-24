import type { RawEdit, Role } from '@agent-whiteboard/engine'
import { LiveBoard } from '@agent-whiteboard/react'
import { createWhiteboard } from '@agent-whiteboard/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const origin = 'http://localhost:4400'
const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds))
async function until<T>(look: () => T | undefined | false): Promise<T> {
  for (let tries = 0; tries < 600; tries++) {
    const found = look()
    if (found !== undefined && found !== false) return found
    await pause(10)
  }
  throw new Error(`Never happened: ${look}`)
}

let site: ReturnType<typeof createWhiteboard>
const closing: (() => void)[] = []
/** The cookie of each person. Their pages reach the server under an address with their name. */
const cookies = new Map<string, string>()
/** People whose requests wait, as over a slow line, and people without a line. */
const slow = new Map<string, Promise<void>>(),
  offline = new Set<string>()

async function reach(address: string, given: RequestInit = {}): Promise<Response> {
  const { hostname, pathname, search } = new URL(address)
  await slow.get(hostname)
  if (offline.has(hostname)) throw new TypeError('Failed to fetch')
  return site.app.request(pathname + search, {
    ...given,
    headers: { ...(given.headers as object), Origin: origin, Cookie: cookies.get(hostname) ?? '' },
  })
}
/** The line of a page, as far as the page uses it. */
class Line {
  static readonly CLOSED = 2
  readyState = 0
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onerror?: () => void
  readonly #stop = new AbortController()
  constructor(address: string) {
    void this.#read(address)
  }
  close(): void {
    this.readyState = Line.CLOSED
    this.#stop.abort()
  }
  async #read(address: string): Promise<void> {
    const reader = (await reach(address, { signal: this.#stop.signal })).body?.getReader()
    this.onopen?.()
    const text = new TextDecoder()
    for (let rest = ''; reader !== undefined && this.readyState !== Line.CLOSED; ) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }))
      if (done) return
      const blocks = (rest + text.decode(value, { stream: true })).split('\n\n')
      rest = blocks.pop() ?? ''
      for (const block of blocks) {
        const data = /^data: (.*)$/m.exec(block)?.[1]
        if (data !== undefined && this.readyState !== Line.CLOSED) this.onmessage?.({ data })
      }
    }
  }
}
beforeEach(() => {
  site = createWhiteboard({ database: ':memory:', origin })
  vi.stubGlobal('fetch', reach)
  vi.stubGlobal('EventSource', Line)
})
afterEach(() => {
  for (const close of closing.splice(0)) close()
  site.close()
  vi.unstubAllGlobals()
  for (const one of [cookies, slow, offline]) one.clear()
})
// biome-ignore lint/suspicious/noExplicitAny: each caller looks at the part it asked for
async function ask(who: string, method: string, path: string, body?: object): Promise<any> {
  const reply = await reach(`http://${who}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const cookie = reply.headers.get('Set-Cookie')?.split(';')[0]
  if (cookie !== undefined) cookies.set(who, cookie)
  return reply.json()
}
async function room(others: Readonly<Record<string, Role>>) {
  await ask('ann', 'POST', '/api/sign-up', { name: 'Ann', email: 'ann@example.com', password: 'long enough 1' })
  const { id } = await ask('ann', 'POST', '/api/boards', { title: 'Plan' }),
    path = `/api/boards/${id}`
  for (const [name, role] of Object.entries(others)) {
    const email = `${name}@example.com`,
      { invite } = await ask('ann', 'POST', `${path}/members`, { email, role })
    const known = { name, email, password: 'long enough 1', invite: new URL(invite).searchParams.get('invite') }
    await ask(name, 'POST', '/api/sign-up', known)
  }
  const open = async (who: string): Promise<LiveBoard> => {
    const board = await LiveBoard.open(id, `http://${who}`)
    closing.push(board.close)
    await until(() => board.together.connection)
    return board
  }
  return { path, open }
}
const box = (id: string): RawEdit => ({
  edit: 'addFrame',
  id,
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  label: id,
  clip: true,
})
const write = (id: string, label: string): RawEdit => ({ edit: 'renameFrame', id, label })
const labels = (board: LiveBoard): readonly string[] =>
  Array.from(board.view().reader.frames.values(), ({ label }) => label)
const says = (board: LiveBoard) => board.view().notices.map(({ message }) => message)
const isStill = (board: LiveBoard) => board.view().waiting === 0
/** What a round holds for this person. */
const notesOf = (board: LiveBoard) => board.together.view().meeting.round?.notes

test('two people write on the same note at once: one of them wins, the other is told, and both see the same', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  ann.edit([box('b_1')], 'Add')
  await until(() => labels(ben).length === 1)
  let go = (): void => undefined
  slow.set('ben', new Promise<void>((done) => (go = done)))
  ben.edit([write('b_1', 'Of Ben')], 'Write')
  ann.edit([write('b_1', 'Of Ann')], 'Write')
  await until(() => isStill(ann))
  go()
  await until(() => isStill(ben) && labels(ben)[0] === 'Of Ann')
  expect([labels(ann), says(ann)]).toEqual([['Of Ann'], []])
  expect(says(ben).join()).toBe(
    '“Write” was taken back, because Ann changed the same thing in the meantime. You wrote: “Of Ben”',
  )
  // Different notes never get in each other's way.
  ann.edit([box('b_2')], 'Add')
  ben.edit([box('b_3')], 'Add')
  await until(() => [ann, ben].every((one) => isStill(one) && labels(one).length === 3))
})
test('of two people on one mind map nobody loses a word silently, whoever deletes the branch of the other', async () => {
  const { open } = await room({ bob: 'editor' }),
    [ann, bob] = [await open('ann'), await open('bob')]
  const branch = (id: string, parent: string | null, position: number, label: string) =>
    ({ edit: 'addBranch', id: 'b_1', branch: id, parent, position, label }) as RawEdit
  ann.edit(
    [box('b_1'), branch('n_1', null, 0, 'Plans'), branch('n_2', 'n_1', 0, 'Paint'), branch('n_3', null, 1, 'Costs')],
    'Mind map',
  )
  const branches = (board: LiveBoard) =>
    [...board.view().reader.frames.values()][0]?.branches?.map(({ label, parent }) => `${parent ?? 'map'}: ${label}`)
  const isSame = () => isStill(ann) && isStill(bob) && String(branches(ann)) === String(branches(bob))
  await until(() => branches(bob)?.length === 3)
  // Both change it at once. The later change is taken back, and whoever wrote words reads them again.
  bob.edit([{ edit: 'moveBranch', id: 'b_1', branch: 'n_2', parent: 'n_3', position: 0 }], 'Move a branch')
  await until(() => isSame() && branches(ann)?.includes('n_3: Paint'))
  slow.set(
    'ann',
    pause(300).then(() => undefined),
  )
  ann.edit([{ edit: 'renameBranch', id: 'b_1', branch: 'n_2', label: 'Paint the hall green' }], 'Rename a branch')
  bob.edit([{ edit: 'deleteBranch', id: 'b_1', branch: 'n_3' }], 'Delete a branch')
  await until(() => isSame() && branches(ann)?.length === 1)
  expect(says(ann).join()).toContain('You wrote: “Paint the hall green”')
  expect(says(bob)).toEqual([])
  // Whoever deleted it brings it back whole, and the words can go in again.
  await bob.undo()
  await until(() => isSame() && branches(ann)?.length === 3)
  ann.edit([{ edit: 'renameBranch', id: 'b_1', branch: 'n_2', label: 'Paint the hall green' }], 'Rename a branch')
  await until(() => isSame() && branches(bob)?.includes('n_3: Paint the hall green'))
})

test('each person undoes their own changes, and not what somebody has built on since', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  ann.edit([box('b_1')], 'Add')
  ann.edit([write('b_1', 'Of Ann')], 'Write')
  await until(() => labels(ben)[0] === 'Of Ann')
  ben.edit([write('b_1', 'Of Ben')], 'Write')
  await until(() => labels(ann)[0] === 'Of Ben')
  await ann.undo()
  expect([labels(ann), says(ann)]).toEqual([['Of Ben'], [expect.stringContaining('can no longer be undone')]])
  await ben.undo()
  await until(() => labels(ann)[0] === 'Of Ann')
  await ben.redo()
  await until(() => labels(ann)[0] === 'Of Ben')
  // Ben has nothing else of his own.
  await ben.undo()
  await ben.undo()
  await until(() => labels(ann)[0] === 'Of Ann')
  expect(ben.view().canUndo).toBe(false)
  // What Ben did and took back again is in nobody's way.
  ann.edit([write('b_1', 'Of Ann again')], 'Write')
  await until(() => labels(ben)[0] === 'Of Ann again')
  ben.edit([write('b_1', 'Of Ben')], 'Write')
  await until(() => isStill(ben))
  await ben.undo()
  await until(() => ann.view().revision === ben.view().revision)
  await ann.undo()
  await until(() => labels(ben)[0] === 'Of Ann')
  expect(says(ann)).toHaveLength(1)
})
test('whoever loses the board while it is open keeps nothing of it, and is told why their last change is gone', async () => {
  const { open, path } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  const { person } = await ask('ben', 'GET', '/api/me')
  await ask('ann', 'POST', `${path}/members`, { email: 'ben@example.com', role: 'viewer' })
  await until(() => ben.view().role === 'viewer')
  ben.edit([box('b_1')], 'Add')
  await until(() => isStill(ben))
  expect(says(ben).join()).toContain('You are viewer of this board')
  expect(labels(ben)).toEqual([])
  await ask('ann', 'DELETE', `${path}/members/${person.id}`)
  await until(() => ben.view().closed === 'no_access')
  expect(ben.together.view().peers).toEqual([])
  expect(ben.edit([box('b_2')], 'Add')).toBeDefined()
  expect(labels(ann)).toEqual([])
})

test('a private note shows at once, is saved while it is written, and is there after a reload', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  await ann.together.startRound()
  await until(() => notesOf(ben))
  for (const words of ['P', 'Pl', 'Plu', 'Plum']) ben.together.privately.write({ id: 'b_ben', x: 40, y: 0, words })
  expect(notesOf(ben)).toEqual([{ whose: 'mine', id: 'b_ben', byName: '', x: 40, y: 0, words: 'Plum' }])
  const [seen] = (await until(() => notesOf(ann)?.length === 1 && notesOf(ann))) ?? []
  expect(seen).toEqual({ whose: 'theirs', id: 'b_ben', byName: 'ben', x: 40, y: 0 })
  await until(() => ben.together.privately.isSaved)
  ben.close()
  const again = await open('ben')
  expect(await until(() => notesOf(again)?.[0])).toMatchObject({ whose: 'mine', words: 'Plum' })
  again.together.privately.remove('b_ben')
  await until(() => notesOf(ann)?.length === 0)
  expect(notesOf(again)).toEqual([])
})
test('whoever reveals can undo it, and what somebody still writes then becomes a change of their own', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  await ann.together.startRound()
  await until(() => notesOf(ben))
  ann.together.privately.write({ id: 'b_ann', x: 300, y: 0, words: 'Pear' })
  ben.together.privately.write({ id: 'b_ben', x: 0, y: 0, words: 'Plum' })
  const round = await until(() => {
    const { round } = ann.together.view().meeting
    return round?.notes.length === 2 ? round : undefined
  })
  // Ben's last words are on their way when Ann presses the button.
  let go = (): void => undefined
  slow.set('ben', new Promise<void>((done) => (go = done)))
  ben.together.privately.write({ id: 'b_ben', x: 0, y: 0, words: 'Plum tree' })
  await ann.together.reveal(round.id)
  go()
  await until(() => labels(ann).includes('Plum tree') && labels(ben).includes('Plum tree'))
  expect(labels(ann).toSorted()).toEqual(['Pear', 'Plum tree'])
  expect([says(ann), says(ben), notesOf(ben)]).toEqual([[], [], undefined])
  // Ben takes back only his own end of it, and Ann then the reveal.
  await ben.undo()
  await until(() => labels(ann).includes('Plum'))
  await ann.undo()
  await until(() => labels(ben).length === 0)
  await ann.redo()
  await until(() => labels(ben).length === 2)
  // What was open at the reveal and is finished after it, too.
  ben.together.privately.write({ id: 'b_ben', x: 0, y: 0, words: 'Plums' })
  await until(() => labels(ann).includes('Plums'))
  ben.together.privately.remove('b_ben')
  await until(() => labels(ann).length === 1)
})
test('a private note that never reached the server is not lost: it comes to the board once all is revealed', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  await ann.together.startRound()
  const round = await until(() => ben.together.view().meeting.round ?? undefined)
  offline.add('ben')
  ben.together.privately.write({ id: 'b_ben', x: 0, y: 0, words: 'Plum' })
  await until(() => ben.together.view().unsaved.get('b_ben'))
  expect(notesOf(ben)).toHaveLength(1)
  expect(notesOf(ann)).toEqual([])
  offline.delete('ben')
  // Anything new from the server is a reason to try again.
  ann.together.privately.write({ id: 'b_ann', x: 300, y: 0, words: 'Pear' })
  await until(() => notesOf(ann)?.length === 2)
  expect(ben.together.view().unsaved.size).toBe(0)

  offline.add('ben')
  ben.together.privately.write({ id: 'b_more', x: 0, y: 300, words: 'Fig' })
  await until(() => ben.together.view().unsaved.size === 1)
  await ann.together.reveal(round.id)
  await until(() => labels(ben).length === 2)
  offline.delete('ben')
  await until(() => labels(ann).length === 3)
  expect(labels(ann).toSorted()).toEqual(['Fig', 'Pear', 'Plum'])
})
test('what is written before the server has turned private notes on is private too', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  let go = (): void => undefined
  slow.set('ann', new Promise<void>((done) => (go = done)))
  const started = ann.together.startRound()
  // The editor puts every new note here as soon as there is a round.
  expect(notesOf(ann)).toEqual([])
  ann.together.privately.write({ id: 'b_ann', x: 0, y: 0, words: 'Pear' })
  expect(notesOf(ann)).toHaveLength(1)
  expect(await ann.together.reveal('')).toContain('still')
  go()
  expect(await started).toBeUndefined()
  expect(await until(() => notesOf(ben)?.[0])).toEqual({ whose: 'theirs', id: 'b_ann', byName: 'Ann', x: 0, y: 0 })
  await until(() => ann.together.privately.isSaved)
  expect([labels(ann), labels(ben)]).toEqual([[], []])
  await ann.together.reveal((await until(() => ann.together.view().meeting.round ?? undefined)).id)
  await until(() => labels(ben).includes('Pear'))
})
test('when private notes cannot be turned on, what was written meanwhile waits until its writer shows it', async () => {
  const { open } = await room({ ben: 'editor' }),
    [ann, ben] = [await open('ann'), await open('ben')]
  offline.add('ann')
  expect(await ann.together.startRound()).toBeDefined()
  expect(notesOf(ann)).toBeUndefined()
  const started = ann.together.startRound()
  ann.together.privately.write({ id: 'b_ann', x: 0, y: 0, words: 'Pear' })
  await started
  expect(notesOf(ann)).toHaveLength(1)
  expect(ann.together.view().unsaved.get('b_ann')).toBeDefined()
  offline.delete('ann')
  expect(labels(ben)).toEqual([])
  expect(await ann.together.reveal('')).toBeUndefined()
  await until(() => labels(ben).includes('Pear'))
  expect(notesOf(ann)).toBeUndefined()
})
