import { pretendPeople } from '@agent-access/client/testing'
import { Keep, LiveBoard } from '@agent-whiteboard/react'
import { peopleOf } from '@agent-whiteboard/server'
import { afterEach, beforeEach, expect, onTestFinished, vi } from 'vitest'
import { lastingDatabase, opened } from '../../../packages/server/src/opened.testing.ts'

export const origin = 'http://localhost:4400'
export let whiteboard: Awaited<ReturnType<typeof opened>>
export const people = pretendPeople(peopleOf(origin)),
  studio = people.organization('Studio')
/** How things are in this browser and on the way to the server. Each test sets what it needs. */
export const now = {
  cookie: '',
  isOnline: true,
  /** The server gets what is sent, and what it says never arrives. */
  losesAnswers: false as boolean | 'answers',
  /** What a newer server would say instead. */
  fromServer: (text: string) => text,
}

export const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
  if (!now.isOnline) throw new TypeError('Failed to fetch')
  const answer = await whiteboard.app.request(path, {
    ...init,
    headers: { ...init.headers, Cookie: now.cookie, Origin: origin },
  })
  if (now.losesAnswers && init.method === 'POST') throw new TypeError('Failed to fetch')
  return answer
}
/** A server that can stop and start again on the same data. What it was still asked for is done, and nobody hears it. */
export async function lasting() {
  await whiteboard.close()
  const { url: database, remove } = await lastingDatabase()
  onTestFinished(remove)
  whiteboard = await opened({ database, origin, people })
  return {
    stop: async () => {
      now.losesAnswers = true
      now.isOnline = false
      for (const line of Line.all) line.drop()
      await whiteboard.close()
    },
    startAgain: async () => {
      whiteboard = await opened({ database, origin, people })
      now.losesAnswers = false
      now.isOnline = true
      for (const line of Line.all) line.connect()
    },
  }
}
/** As much of the browser's own as LiveBoard needs. */
export class Line {
  static readonly all: Line[] = []
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = 0
  onopen: (() => void) | undefined
  onmessage: ((event: { readonly data: string }) => void) | undefined
  onerror: (() => void) | undefined
  readonly #address: string
  /** Of the last event that had one. A browser says it when it connects again. */
  #last: string | undefined
  #reader: ReadableStreamDefaultReader<string> | undefined
  constructor(address: string) {
    this.#address = address
    Line.all.push(this)
    this.connect()
  }
  connect(): void {
    if (this.readyState !== 0) return
    void request(this.#address, this.#last === undefined ? {} : { headers: { 'Last-Event-ID': this.#last } }).then(
      async (response) => {
        const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
        this.#reader = reader
        this.readyState = Line.OPEN
        this.onopen?.()
        for (let rest = ''; reader !== undefined && this.#reader === reader && this.readyState !== Line.CLOSED; ) {
          const { value, done } = await reader.read()
          if (done) return
          const events = `${rest}${value}`.split('\n\n')
          rest = events.pop() ?? ''
          for (const event of events) {
            const data = /^data: (.*)$/m.exec(event)?.[1]
            if (data === undefined || !now.isOnline || now.losesAnswers === true) continue
            if (this.#reader !== reader || this.readyState === Line.CLOSED) continue
            this.#last = /^id: (.*)$/m.exec(event)?.[1] ?? this.#last
            this.onmessage?.({ data: now.fromServer(data) })
          }
        }
      },
      () => {
        this.readyState = Line.CLOSED
        this.onerror?.()
      },
    )
  }
  /** The connection is gone. A browser then waits and connects again by itself: here `connect` does it. */
  drop(): void {
    if (this.readyState !== Line.OPEN) return
    this.readyState = 0
    void this.#reader?.cancel().catch(() => undefined)
    this.#reader = undefined
    this.onerror?.()
  }
  close(): void {
    this.readyState = Line.CLOSED
  }
}
/** What the browser would hold on disk: it outlives every page. */
export function disk(isFull: (kept: ReadonlyMap<string, unknown>) => boolean = () => false): Keep {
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
export const waitsIn = (kept: Keep) => kept.list('wait#')
export const send = async (method: string, path: string, body?: unknown) =>
  (
    await request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  ).json()
export function signIn(name: string) {
  const who = people.person(name, studio)
  now.cookie = who.cookie
  return who
}
/** Bob, who may edit this board. The browser stays with whoever has it. */
export async function withBob(id: string) {
  const bob = people.person('bob', studio)
  await send('POST', `/api/boards/${id}/sharing`, { principal: bob.in(studio), role: 'editor' })
  return bob
}
export const box = (label: string, x = 0) => ({
  edit: 'addFrame',
  id: `b_${label}`,
  x,
  y: 0,
  width: 200,
  height: 100,
  label,
  clip: true,
})
export const open: LiveBoard[] = []
export async function visit(board: string, kept: Keep): Promise<LiveBoard> {
  const live = await LiveBoard.open(board, '', kept)
  open.push(live)
  return live
}
export const labels = (live: LiveBoard) => [...live.view().reader.frames.values()].map((frame) => String(frame.label))
export const settled = (live: LiveBoard, within = 5_000) =>
  vi.waitFor(() => expect(live.view().waiting).toBe(0), within)

beforeEach(async () => {
  now.isOnline = true
  now.losesAnswers = false
  now.fromServer = (text) => text
  whiteboard = await opened({ origin, people })
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('EventSource', Line)
  signIn('ann')
}, 60_000)
afterEach(async () => {
  for (const live of open.splice(0)) live.close()
  Line.all.length = 0
  await whiteboard.close()
  vi.unstubAllGlobals()
})

export const saysOf = async (id: string) =>
  (await send('GET', `/api/boards/${id}/history`)).changes.map((one: { says: string }) => one.says)

export const allOf = (kept: Keep) => kept.list('')
export const says = (live: LiveBoard) => live.view().notices.map(({ message }) => message)
/** Waits until the browser has written down what it was given. */
export const written = () => new Promise((done) => setTimeout(done, 30))
export async function shared() {
  const { id } = await send('POST', '/api/boards', { title: 'Plan' }),
    ann = now.cookie
  const { cookie: bob, id: bobId } = await withBob(id)
  return { id, ann, bob, bobId }
}
export async function as<T>(who: string, work: () => Promise<T>): Promise<T> {
  const before = now.cookie
  now.cookie = who
  try {
    return await work()
  } finally {
    now.cookie = before
  }
}

export const notesOf = (live: LiveBoard) =>
  live.together.view().meeting.round?.notes.map((note) => (note.whose === 'mine' ? note.words : 'theirs'))
export const plum = { id: 'b_plum', x: 0, y: 0, words: 'Plum' }
