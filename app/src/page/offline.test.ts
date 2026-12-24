import {
  boardCopies,
  forgetWaitingChanges,
  Keep,
  keptInBrowser,
  type LateChanges,
  LiveBoard,
  lateInWords,
  sendLateChanges,
  waitingChanges,
} from '@agent-whiteboard/react'
import { createWhiteboard } from '@agent-whiteboard/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { myBoards } from './my-boards.ts'

const origin = 'http://localhost:4400'
let whiteboard: ReturnType<typeof createWhiteboard>
let cookie = '',
  isOnline = true,
  /** The server gets what is sent, and what it says never arrives. */
  losesAnswers: boolean | 'answers' = false,
  /** What a newer server would say instead. */
  fromServer = (text: string) => text

const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
  if (!isOnline) throw new TypeError('Failed to fetch')
  const answer = await whiteboard.app.request(path, {
    ...init,
    headers: { ...init.headers, Cookie: cookie, Origin: origin },
  })
  if (losesAnswers && init.method === 'POST') throw new TypeError('Failed to fetch')
  return answer
}
/** As much of the browser's own as LiveBoard needs. */
class Line {
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = 0
  onopen: (() => void) | undefined
  onmessage: ((event: { readonly data: string }) => void) | undefined
  onerror: (() => void) | undefined
  constructor(address: string) {
    void request(address).then(
      async (response) => {
        const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
        this.readyState = Line.OPEN
        this.onopen?.()
        for (let rest = ''; reader !== undefined && this.readyState !== Line.CLOSED; ) {
          const { value, done } = await reader.read()
          if (done) return
          const events = `${rest}${value}`.split('\n\n')
          rest = events.pop() ?? ''
          for (const event of events) {
            const data = /^data: (.*)$/m.exec(event)?.[1]
            if (data !== undefined && isOnline && losesAnswers !== true && this.readyState !== Line.CLOSED)
              this.onmessage?.({ data: fromServer(data) })
          }
        }
      },
      () => {
        this.readyState = Line.CLOSED
        this.onerror?.()
      },
    )
  }
  close(): void {
    this.readyState = Line.CLOSED
  }
}
/** What the browser would hold on disk: it outlives every page. */
function disk(isFull: (kept: ReadonlyMap<string, unknown>) => boolean = () => false): Keep {
  let kept = new Map<string, unknown>(),
    last: Promise<unknown> = Promise.resolve()
  return new Keep((work) => {
    const mine = last.then(async () => {
      const next = new Map(kept),
        list = (start: string) => [...next.keys()].filter((key) => key.startsWith(start)).sort()
      const result = await work({
        get: async (key) => next.get(key),
        list: async (start) => list(start).map((key) => next.get(key)),
        put: (key, value) => void next.set(key, structuredClone(value)),
        remove: (key) => void next.delete(key),
        removeAll: (start) => {
          for (const key of list(start)) next.delete(key)
        },
      })
      if (isFull(next)) throw new DOMException('Full', 'QuotaExceededError')
      kept = next
      return result
    })
    last = mine.catch(() => undefined)
    return mine
  })
}
const waitsIn = (kept: Keep) => kept.list('wait#')
const send = async (method: string, path: string, body?: unknown) =>
  (
    await request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  ).json() as Promise<any>
async function signUp(name: string, invite?: string): Promise<void> {
  cookie = ''
  const response = await request('/api/sign-up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email: `${name}@example.com`, password: 'long enough 1', invite }),
  })
  cookie = response.headers.get('Set-Cookie')?.split(';')[0] ?? ''
}
const box = (label: string, x = 0) => ({
  edit: 'addFrame',
  id: `b_${label}`,
  x,
  y: 0,
  width: 200,
  height: 100,
  label,
  clip: true,
})
const open: LiveBoard[] = []
async function visit(board: string, kept: Keep): Promise<LiveBoard> {
  const live = await LiveBoard.open(board, '', kept)
  open.push(live)
  return live
}
const labels = (live: LiveBoard) => [...live.view().reader.frames.values()].map((frame) => String(frame.label))
const settled = (live: LiveBoard) => vi.waitFor(() => expect(live.view().waiting).toBe(0), 5_000)

beforeEach(async () => {
  isOnline = true
  losesAnswers = false
  fromServer = (text) => text
  whiteboard = createWhiteboard({ database: ':memory:', origin })
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('EventSource', Line)
  await signUp('ann')
})
afterEach(() => {
  for (const live of open.splice(0)) live.close()
  whiteboard.close()
  vi.unstubAllGlobals()
})

test('changes made without a connection survive a reload and are saved once', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const before = await visit(id, kept)
  before.edit([box('one')], 'Add one')
  await settled(before)
  expect(await waitsIn(kept)).toEqual([])
  isOnline = false
  before.edit([box('two', 300)], 'Add two')
  before.edit([{ edit: 'renameFrame', id: 'b_two', label: 'Second' }], 'Write')
  expect(before.view().waiting).toBe(2)
  await vi.waitFor(() => expect(before.isSafe).toBe(true))
  before.close()

  isOnline = true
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

test('what the server refuses after a reload is named, with the reason, and the rest is saved', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = cookie
  const { invite } = await send('POST', `/api/boards/${id}/members`, { email: 'bob@example.com', role: 'editor' })
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  isOnline = false
  mine.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Ann' }], 'Rename one')
  mine.edit([box('two', 300)], 'Add two')
  mine.close()
  isOnline = true

  await signUp('bob', new URL(invite).searchParams.get('invite') ?? '')
  // Somebody else on the same computer does not send them.
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 0, refused: [], left: 0 })
  const theirs = await visit(id, disk())
  theirs.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Bob' }], 'Rename')
  await settled(theirs)

  cookie = ann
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
  isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  expect(await sendLateChanges(undefined, '', kept)).toMatchObject({ saved: 0 })
  expect(await waitsIn(kept)).toHaveLength(1)
  isOnline = true
  expect(await sendLateChanges(undefined, '', kept)).toMatchObject({ saved: 1, left: 0 })
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 0, refused: [], left: 0 })
})

const saysOf = async (id: string) =>
  (await send('GET', `/api/boards/${id}/history`)).changes.map((one: { says: string }) => one.says)
const invitedTo = async (id: string): Promise<string> => {
  const { invite } = await send('POST', `/api/boards/${id}/members`, { email: 'bob@example.com', role: 'editor' })
  return new URL(invite).searchParams.get('invite') ?? ''
}

test('a page left open does not send its changes as the next person who signs in to this browser', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = cookie,
    annId = (await send('GET', '/api/me')).person.id
  const invite = await invitedTo(id)
  const left = await visit(id, kept)
  isOnline = false
  left.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(left.isSafe).toBe(true))
  isOnline = true
  await signUp('bob', invite)

  await vi.waitFor(() => expect(left.view().closed).toBe('signed_out'), 5_000)
  expect(await saysOf(id)).toEqual([])
  const bobId = (await send('GET', '/api/me')).person.id
  expect(await waitingChanges(bobId, '', kept)).toMatchObject({ count: 0, boards: [] })
  const theirs = await visit(id, kept)
  expect(labels(theirs)).toEqual([])
  expect(theirs.view().notices).toEqual([])
  expect(await waitingChanges(annId, '', kept)).toEqual({ count: 1, boards: [id] })

  cookie = ann
  expect(await sendLateChanges(undefined, '', kept)).toEqual({ saved: 1, refused: [], left: 0 })
  expect((await send('GET', `/api/boards/${id}/history`)).changes[0]).toMatchObject({ says: 'Add one', byName: 'ann' })
})

test('waiting changes of one person can be thrown away without touching those of another', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = (await send('GET', '/api/me')).person.id
  const invite = await invitedTo(id)
  const mine = await visit(id, kept)
  isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  isOnline = true
  await signUp('bob', invite)
  const bob = (await send('GET', '/api/me')).person.id
  const theirs = await visit(id, kept)
  isOnline = false
  theirs.edit([box('two')], 'Add two')
  theirs.close()

  await forgetWaitingChanges(ann, '', kept)
  expect((await waitingChanges(ann, '', kept)).count).toBe(0)
  expect((await waitingChanges(bob, '', kept)).count).toBe(1)
})

test('somebody who lost access is told what was not saved, also when the board does not open', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk(),
    ann = cookie
  await signUp('bob', await invitedTo(id))
  const bob = cookie,
    bobId = (await send('GET', '/api/me')).person.id
  const theirs = await visit(id, kept)
  isOnline = false
  theirs.edit([box('two')], 'Add two')
  theirs.close()
  isOnline = true
  cookie = ann
  await send('DELETE', `/api/boards/${id}/members/${bobId}`)

  cookie = bob
  await expect(LiveBoard.open(id, '', kept)).rejects.toThrow(/“Add two”, made without a connection, was not saved/)
  expect(await waitsIn(kept)).toEqual([])
  cookie = ann
  expect(await saysOf(id)).toEqual([])
})

test('when the browser refuses storage, changes last as long as the page and the person is asked before it closes', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    ann = (await send('GET', '/api/me')).person.id
  // Node has no IndexedDB, as in a browser that refuses it.
  const mine = await visit(id, keptInBrowser)
  isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.edit([box('two')], 'Add two')
  await new Promise((done) => setTimeout(done, 20))
  expect(mine.isSafe).toBe(false)
  expect(keptInBrowser.atRisk()).toBe(2)
  expect(await waitingChanges(ann)).toEqual({ count: 2, boards: [id] })
  // Back to the list of boards, in the same page.
  mine.close()
  isOnline = true
  expect(await sendLateChanges()).toEqual({ saved: 2, refused: [], left: 0 })
  expect(keptInBrowser.atRisk()).toBe(0)
  expect(await saysOf(id)).toEqual(['Add two', 'Add one'])
})

const allOf = (kept: Keep) => kept.list('')
const says = (live: LiveBoard) => live.view().notices.map(({ message }) => message)
/** Waits until the browser has written down what it was given. */
const written = () => new Promise((done) => setTimeout(done, 30))
async function shared() {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    ann = cookie
  await signUp('bob', await invitedTo(id))
  const bob = cookie
  cookie = ann
  return { id, ann, bob, bobId: (await as(bob, () => send('GET', '/api/me'))).person.id as string }
}
async function as<T>(who: string, work: () => Promise<T>): Promise<T> {
  const before = cookie
  cookie = who
  try {
    return await work()
  } finally {
    cookie = before
  }
}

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
  isOnline = false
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
  isOnline = true
  await as(bob, async () => {
    theirs.edit([box('four', 900)], 'Add four')
    await settled(theirs)
  })
  isOnline = false
  const last = await visit(id, kept)
  expect(labels(last)).toEqual(['one', 'two', 'Third'])
  isOnline = true
  await vi.waitFor(() => expect(labels(last)).toEqual(['one', 'two', 'four', 'Third']), 10_000)
  await settled(last)
  await vi.waitFor(() => expect(last.view()).toMatchObject({ connected: true, asOf: undefined }), 10_000)
  expect(says(last)).toEqual([])
  expect(await waitsIn(kept)).toEqual([])
  expect(await saysOf(id)).toEqual(['Write', 'Add three', 'Add four', 'Add two', 'Add one'])
}, 30_000)

test('a board that this browser never opened says that it has no copy', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  isOnline = false
  await expect(LiveBoard.open(id, '', disk())).rejects.toThrow(
    /no connection to the server, and this browser has no copy/,
  )
})

test('a change that was saved while its answer was lost is there once, also when opened without a connection', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  isOnline = false
  mine.edit([box('one')], 'Add one')
  mine.close()
  const [row] = (await waitsIn(kept)) as [{ sent: object }]
  isOnline = true
  // It arrived, and another window of the same person has the newer board.
  await send('POST', `/api/boards/${id}/changes`, row.sent)
  const other = disk()
  await (await visit(id, other)).view()
  await written()
  await other.put(row as never)

  isOnline = false
  const later = await visit(id, other)
  isOnline = true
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
  cookie = bob
  const own = (await send('POST', '/api/boards', { title: 'Of Bob' })).id
  for (const one of [id, own]) (await visit(one, kept)).close()
  await written()
  expect((await boardCopies(kept)).map(({ title }) => title).toSorted()).toEqual(['Of Bob', 'Plan'])
  isOnline = false
  const theirs = await visit(id, kept)
  isOnline = true
  await as(ann, () => send('DELETE', `/api/boards/${id}/members/${bobId}`))
  await vi.waitFor(() => expect(theirs.view().closed).toBe('no_access'), 10_000)
  await vi.waitFor(async () => expect((await boardCopies(kept)).map(({ title }) => title)).toEqual(['Of Bob']))

  // Also one that is not open now, when the list of boards arrives.
  await as(ann, () => send('POST', `/api/boards/${id}/members`, { email: 'bob@example.com', role: 'viewer' }))
  ;(await visit(id, kept)).close()
  await written()
  expect(await boardCopies(kept)).toHaveLength(2)
  await as(ann, () => send('DELETE', `/api/boards/${id}/members/${bobId}`))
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
  await send('POST', '/api/sign-out', {})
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

const notesOf = (live: LiveBoard) =>
  live.together.view().meeting.round?.notes.map((note) => (note.whose === 'mine' ? note.words : 'theirs'))
const plum = { id: 'b_plum', x: 0, y: 0, words: 'Plum' }
test('a private note written without a connection survives a reload and stays private', async () => {
  const { id, ann, bob } = await shared(),
    kept = disk()
  const theirs = await as(bob, () => visit(id, disk()))
  const mine = await visit(id, kept)
  await vi.waitFor(() => expect(mine.together.connection).toBeDefined())
  await mine.together.startRound()
  await vi.waitFor(() => expect(notesOf(theirs)).toEqual([]))
  await written()
  isOnline = false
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
  isOnline = true
  cookie = ann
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
  isOnline = false
  mine.together.privately.write(plum)
  await written()
  mine.close()
  isOnline = true
  expect(await as(bob, () => theirs.together.reveal(round))).toBeUndefined()
  cookie = ann
  const later = await visit(id, kept)
  await vi.waitFor(() => expect(labels(later)).toEqual(['Plum']), 10_000)
  await settled(later)
  expect(await waitsIn(kept)).toEqual([])
}, 30_000)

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
  isOnline = false
  privately.remove(plum.id)
  privately.settle()
  await mine.undo()
  expect(notesOf(mine)).toEqual(['Plum'])
  isOnline = true
  await vi.waitFor(() => expect(privately.isSaved).toBe(true), 10_000)
  await mine.together.reveal(mine.together.view().meeting.round?.id ?? '')
  await vi.waitFor(() => expect(labels(mine)).toEqual(['one', 'Plum']))
  // Now the reveal is what was done last.
  await mine.undo()
  expect(labels(mine)).toEqual(['one'])
}, 30_000)

test('what a closed window could not send is sent by another window of the board when the connection is back', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const one = await visit(id, kept),
    two = await visit(id, kept)
  await vi.waitFor(() => expect(one.together.connection).toBeDefined())
  await one.together.startRound()
  await vi.waitFor(() => expect(notesOf(two)).toEqual([]))
  isOnline = false
  one.edit([box('one')], 'Add one')
  two.edit([box('two', 300)], 'Add two')
  two.together.privately.write(plum)
  await written()
  two.close()
  await vi.waitFor(() => expect(one.view().connected).toBe(false))
  isOnline = true
  await vi.waitFor(() => expect(labels(one).toSorted()).toEqual(['one', 'two']), 10_000)
  await vi.waitFor(() => expect(notesOf(one)).toEqual(['Plum']), 10_000)
  await settled(one)
  await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]))
}, 20_000)

test('signing out also removes what an older release kept and this one cannot read, but nothing of others', async () => {
  const kept = disk(),
    of = (key: string, person: string) => ({ key, person, kind: 'change', address: '/api/boards/b', sent: 'old' })
  await kept.put(of('wait#1', 'ann'))
  await kept.put(of('wait#2', 'bob'))
  await kept.put({ key: 'wait#3' })
  await forgetWaitingChanges('ann', '', kept)
  expect(await waitsIn(kept)).toEqual([of('wait#2', 'bob')])
})

test('undo without a connection takes back at once what the server never had, and it never hears of it', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  isOnline = false
  mine.edit([box('two', 300)], 'Add two')
  mine.edit([box('three', 600)], 'Add three')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  await mine.undo()
  expect(labels(mine)).toEqual(['one', 'two'])
  expect(mine.view().waiting).toBe(1)
  await mine.redo()
  expect(labels(mine)).toEqual(['one', 'two', 'three'])
  await mine.undo()
  isOnline = true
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
  losesAnswers = true
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  expect(await saysOf(id)).toEqual(['Add one'])
  isOnline = false
  losesAnswers = false
  await mine.undo()
  expect(labels(mine)).toEqual([])
  // The same frame again, which the server only takes once the first one is gone.
  await mine.redo()
  mine.edit([{ edit: 'renameFrame', id: 'b_one', label: 'uno' }], 'Rename')
  expect(labels(mine)).toEqual(['uno'])
  isOnline = true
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
  losesAnswers = true
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view().connected).toBe(false))
  isOnline = false
  losesAnswers = false
  await mine.undo()
  await vi.waitFor(() => expect(mine.isSafe).toBe(true))
  mine.close()
  // Signing out asks about it, or it would stay on the board.
  expect((await waitingChanges(me, '', kept)).count).toBe(1)
  // Opened again without a connection, by another page of this browser.
  const again = await visit(id, kept)
  expect(labels(again)).toEqual([])
  again.close()
  isOnline = true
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
  isOnline = false
  await mine.undo()
  expect(says(mine).at(-1)).toMatch(/saved already.*undone when the connection is back/)
  await mine.undo()
  await mine.undo()
  expect(says(mine)).toEqual([expect.stringMatching(/waits already/)])
  // Meanwhile what is only here can still be done and taken back.
  mine.edit([box('three', 600)], 'Add three')
  await mine.undo()
  expect(labels(mine)).toEqual(['one', 'two'])
  isOnline = true
  await vi.waitFor(() => expect(labels(mine)).toEqual(['one']), 5_000)
  await new Promise((done) => setTimeout(done, 200))
  expect(await saysOf(id)).toEqual(['Undo', 'Add two', 'Add one'])
  expect(says(mine)).toEqual(['The undo that waited is done'])
})

test('a change that others tell of before its own answer comes can be undone like any other', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' })
  const mine = await visit(id, disk())
  await vi.waitFor(() => expect(mine.view().members).toHaveLength(1))
  losesAnswers = 'answers'
  mine.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(mine.view()).toMatchObject({ connected: false, waiting: 0 }))
  await mine.undo()
  expect(says(mine).at(-1)).toMatch(/undone when the connection is back/)
  losesAnswers = false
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
      isOnline = random(3) > 0
      losesAnswers = [false, false, true, 'answers' as const][random(4)] ?? false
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
    isOnline = true
    losesAnswers = false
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
    losesAnswers = true
    mine.edit([box('one')], 'Add one')
    await vi.waitFor(() => expect(mine.view().connected).toBe(false))
    losesAnswers = false
    const theirs = await as(bob, () => visit(id, disk()))
    const ann = cookie
    cookie = bob
    theirs.edit([{ edit: 'renameFrame', id: 'b_one', label: 'By Bob' }], 'Rename')
    await settled(theirs)
    cookie = ann
    isOnline = false
    await mine.undo()
    expect(labels(mine)).toEqual([])
    if (when === 'the page is still open') {
      isOnline = true
      await vi.waitFor(() => expect(labels(mine)).toEqual(['By Bob']), 5_000)
      expect(says(mine)).toEqual([expect.stringMatching(/^“Add one” is still on the board\. /)])
    } else {
      await vi.waitFor(() => expect(mine.isSafe).toBe(true))
      mine.close()
      isOnline = true
      const after = await visit(id, kept)
      expect(labels(after)).toEqual(['By Bob'])
      expect(says(after)).toEqual([expect.stringMatching(/taken back without a connection, is still there\. /)])
    }
    expect(await waitsIn(kept)).toEqual([])
  },
)
test('a page that is older than the server says so, and its last changes are saved when it is loaded again', async () => {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    kept = disk()
  const live = await visit(id, kept),
    other = await visit(id, disk())
  await vi.waitFor(() => expect(live.view().members).toHaveLength(1))
  fromServer = (text) => text.replaceAll('"edit":"addFrame"', '"edit":"addHologram"')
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
  fromServer = (text) => text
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
  fromServer = (text) => text.replaceAll('"kind":"members"', '"kind":"smell"')
  other.edit([box('one')], 'Add one')
  await vi.waitFor(() => expect(labels(live)).toEqual(['one']))
  expect(live.view().closed).toBeUndefined()
})
