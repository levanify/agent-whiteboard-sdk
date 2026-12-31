import { connect } from 'node:net'
import { join } from 'node:path'
import { testDatabase } from '@agent-kit/database/testing'
import { expect, onTestFinished, test, vi } from 'vitest'
import { gate, listenTo, startBucket } from '../../packages/server/src/stopped.testing.ts'
import { folder, start } from './start.testing.ts'

// Real servers are started here, several times.
vi.setConfig({ testTimeout: 60_000 })

/** A real server that is stopped or killed while people and agents work, and one that starts on the same data. */
const onServer = process.env['TEST_DATABASE_URL'] !== undefined,
  ownerKey = 'an-owner-key-for-tests'
async function place() {
  if (!onServer) return { DATABASE: join(folder(), 'boards.db'), OWNER_KEY: ownerKey }
  const { url, remove } = await testDatabase()
  onTestFinished(remove)
  return { DATABASE_URL: url, OWNER_KEY: ownerKey }
}
type Answer = Record<string, unknown>
/** The owner of a server in a browser, and an agent of theirs. */
async function ownerOf(origin: string) {
  const signedIn = await fetch(`${origin}/access/signin`, {
    ...{ method: 'POST', redirect: 'manual', headers: { Origin: origin } },
    body: new URLSearchParams({ key: ownerKey, return: '/' }),
  })
  const headers = { Cookie: signedIn.headers.get('Set-Cookie')?.split(';')[0] ?? '', Origin: origin }
  const ask = async (path: string, init: RequestInit): Promise<Answer> => {
    const reply = await fetch(`${origin}${path}`, init),
      answer = (await reply.json()) as Answer
    if (!reply.ok) throw new Error(`${path}: ${JSON.stringify(answer)}`)
    return answer
  }
  const { key } = await ask('/api/connecting', { headers })
  return {
    page: (method: string, path: string, body?: object) =>
      ask(`/api${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    agent: (path: string, body: object) =>
      ask(`/v1${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${String(key)}` },
        body: JSON.stringify(body),
      }),
    live: async (board: string, after = 0) =>
      listenTo(await fetch(`${origin}/api/boards/${board}/live?after=${after}`, { headers })),
  }
}
type Owner = Awaited<ReturnType<typeof ownerOf>>

/** Many edits at once, each with an ID of its own, until there is no answer any more. */
class Work {
  readonly #board: string
  #made = 0
  readonly answered = new Map<string, Answer>()
  readonly open = new Map<string, object>()
  constructor(board: string) {
    this.#board = board
  }
  get sent(): number {
    return this.#made
  }
  #next() {
    const at = ++this.#made,
      box = { edit: 'addFrame', id: `b_${at}`, x: at * 100, y: 0, width: 80, height: 60, label: `${at}` }
    return { changeId: `change-${at}`, revision: 0, says: `Add ${at}`, edits: [box] }
  }
  /** So many go on at the same time. It ends when each has had an error, which is when the server is gone. */
  async goOn({ agent }: Owner, atOnce = 8): Promise<void> {
    const one = async () => {
      for (;;) {
        const sent = this.#next()
        this.open.set(sent.changeId, sent)
        const answer = await agent(`/boards/${this.#board}/edits`, sent).catch(() => undefined)
        if (answer === undefined) return
        this.open.delete(sent.changeId)
        this.answered.set(sent.changeId, answer)
      }
    }
    await Promise.all(Array.from({ length: atOnce }, one))
  }
  readonly has = (count: number) => vi.waitFor(() => expect(this.answered.size).toBeGreaterThanOrEqual(count), 60_000)
  /** Sends again what had no answer, and some of what had one. Every edit is there once then. */
  async finish({ agent, page }: Owner): Promise<number> {
    const { revision: before } = await page('GET', `/boards/${this.#board}`)
    // Whatever was answered is saved. Some of the rest may be too.
    expect(before).toBeGreaterThanOrEqual(this.answered.size)
    expect(before).toBeLessThanOrEqual(this.#made)
    for (const [changeId, answer] of [...this.answered].slice(-5)) {
      const at = changeId.replace('change-', ''),
        box = { edit: 'addFrame', id: `b_${at}`, x: Number(at) * 100, y: 0, width: 80, height: 60, label: at },
        again = { changeId, revision: 0, says: `Add ${at}`, edits: [box] }
      expect(await agent(`/boards/${this.#board}/edits`, again)).toEqual(answer)
    }
    const late = await Promise.all(
      [...this.open].map(async ([changeId, sent]) => {
        // Twice at once, as whoever is in a hurry does it.
        const [one, two] = await Promise.all([1, 2].map(() => agent(`/boards/${this.#board}/edits`, sent)))
        expect(two).toEqual(one)
        return [changeId, one ?? {}] as const
      }),
    )
    for (const [changeId, answer] of late) this.answered.set(changeId, answer)
    this.open.clear()
    const revisions = [...this.answered.values()].map(({ revision }) => Number(revision)).toSorted((a, b) => a - b)
    expect(revisions).toEqual(Array.from({ length: this.#made }, (_, at) => at + 1))
    const { revision, snapshot } = await page('GET', `/boards/${this.#board}`),
      { frames } = JSON.parse(String(snapshot)) as { frames: { id: string }[] }
    expect(revision).toBe(this.#made)
    expect(frames.map(({ id }) => Number(id.slice(2))).toSorted((a, b) => a - b)).toEqual(revisions)
    return this.#made
  }
}

test('a server that is killed again and again while edits arrive has all that it answered, and nothing twice', async () => {
  const bucket = await startBucket()
  onTestFinished(bucket.close)
  const settings = { ...(await place()), ...bucket.env },
    first = await start(settings),
    owner = await ownerOf(first.origin),
    board = String((await owner.page('POST', '/boards', { title: 'Plan' }))['id']),
    path = `/boards/${board}`,
    work = new Work(board)

  // The first snapshot is on its way to the storage, and never gets there.
  const { wait, open } = gate()
  bucket.onUpload = () => wait
  const uploads = bucket.asked
  const working = work.goOn(owner)
  await Promise.all([work.has(55), vi.waitFor(() => expect(bucket.asked).toBe(uploads + 1), 60_000)])
  await first.kill()
  await working
  open()
  bucket.onUpload = async () => undefined

  const second = await start(settings),
    again = await ownerOf(second.origin)
  const before = await work.finish(again)
  // What is beside the board is there after the next time too.
  await again.page('POST', `${path}/round`)
  const { privateNotes } = (await again.agent(`${path}/private-notes`, {})) as { privateNotes: { id: string } }
  await again.page('POST', `${path}/private-note`, {
    round: privateNotes.id,
    id: 'b_note',
    x: 0,
    y: 900,
    words: 'Plum',
  })
  await again.page('POST', `${path}/vote`, { frames: ['b_1', 'b_2'], each: 2 })
  const hears = await again.live(board, before)
  let meeting: Answer = {}
  while (meeting['vote'] === undefined) {
    const one = await hears.next()
    if (one?.event.kind === 'meeting') meeting = { ...one.event.meeting }
  }
  const { id: vote } = meeting['vote'] as { id: string }
  await again.page('POST', `${path}/ballot`, { vote, votes: ['b_2', 'b_2'] })
  const more = work.goOn(again)
  // A window that was told of a change can believe it.
  const heard = await hears.until(before + 20)
  await second.kill()
  await more
  await hears.stop()

  const third = await start(settings),
    last = await ownerOf(third.origin)
  expect((await last.page('GET', path))['revision']).toBeGreaterThanOrEqual(heard.at(-1) ?? 0)
  const all = await work.finish(last)
  expect(all).toBeGreaterThan(before + 20)
  const line = await last.live(board, all)
  for (let one = await line.next(); one !== undefined; one = await line.next())
    if (one.event.kind === 'meeting') {
      expect(one.event.meeting).toMatchObject({
        vote: { id: vote, state: 'open', voted: 1, mine: ['b_2', 'b_2'] },
        round: { id: privateNotes.id, notes: [{ whose: 'mine', id: 'b_note', words: 'Plum' }] },
      })
      break
    }
  await line.stop()

  // What was done before and after each kill can still be taken back, letter by letter.
  const changes = [...work.answered.values()].toSorted((a, b) => Number(b['revision']) - Number(a['revision'])),
    back = all - before + 5,
    { snapshot: then } = await last.page('GET', `${path}/versions/${before - 5}`)
  for (const { change } of changes.slice(0, back))
    await last.page('POST', `${path}/undo`, { changeId: `undo-${String(change)}`, connection: 'c', undoes: change })
  expect(await last.page('GET', path)).toMatchObject({ revision: all + back, snapshot: then })
  expect(await third.stop()).toBe(0)
})

test('a server that is stopped while people work ends soon, and has all that it answered', async () => {
  const settings = await place(),
    first = await start(settings),
    owner = await ownerOf(first.origin),
    board = String((await owner.page('POST', '/boards', { title: 'Plan' }))['id']),
    lines = [await owner.live(board), await owner.live(board)]
  const work = new Work(board),
    working = work.goOn(owner)
  // One line has read what it was told, and the other has not.
  await lines[0]?.until(20)
  // On a server the next one starts before this one ends.
  const early = onServer ? await start(settings) : undefined
  const began = performance.now()
  expect(await first.stop()).toBe(0)
  // An open line does not hold it up, though it says something only every 20 seconds.
  expect(performance.now() - began).toBeLessThan(15_000)
  expect(first.said()).not.toMatch(/failed|Error/)
  await working
  let told = 20
  for (let one = await lines[0]?.next(); one !== undefined; one = await lines[0]?.next())
    if (one.event.kind === 'changed') told = one.event.change.revision

  const next = early ?? (await start(settings)),
    again = await ownerOf(next.origin)
  expect((await again.page('GET', `/boards/${board}`))['revision']).toBeGreaterThanOrEqual(told)
  const all = await work.finish(again)
  // A window goes on where it was.
  const line = await again.live(board, told)
  if (told < all) expect((await line.until(all)).length).toBe(all - told)
  await line.stop()
  expect(await next.stop()).toBe(0)
})

test('what still waits when the server is asked to stop is saved and answered before it ends', async () => {
  const bucket = await startBucket()
  onTestFinished(bucket.close)
  const settings = { ...(await place()), ...bucket.env },
    first = await start(settings),
    owner = await ownerOf(first.origin),
    { wait, open } = gate(),
    uploads = bucket.asked
  // A new board is saved once its contents are in the storage, which does not answer yet.
  bucket.onUpload = () => wait
  const sent = owner.page('POST', '/boards', { title: 'Late' })
  await vi.waitFor(() => expect(bucket.asked).toBe(uploads + 1), 10_000)
  const stopped = first.stop()
  // It takes nothing new any more, so the signal has arrived.
  await vi.waitFor(() => expect(fetch(`${first.origin}/healthz`)).rejects.toThrow(), 10_000)
  open()
  const { id } = await sent
  expect(await stopped).toBe(0)
  expect(first.said()).not.toMatch(/failed|Error/)

  const next = await start(settings)
  expect((await (await ownerOf(next.origin)).page('GET', `/boards/${String(id)}`))['title']).toBe('Late')
  expect(await next.stop()).toBe(0)
})

test('a request that never ends does not keep a server from stopping', async () => {
  const bucket = await startBucket()
  onTestFinished(bucket.close)
  const { wait, open } = gate()
  onTestFinished(open)
  const server = await start({ ...(await place()), ...bucket.env }),
    owner = await ownerOf(server.origin),
    uploads = bucket.asked
  bucket.onUpload = () => wait
  const { hostname, port } = new URL(server.origin),
    half = connect(Number(port), hostname),
    closed = new Promise((resolve) =>
      half
        .resume()
        .on('error', () => undefined)
        .on('close', resolve),
    )
  onTestFinished(() => void half.destroy())
  half.write('POST /v1/boards HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 99\r\n\r\n{"ti')
  const never = owner.page('POST', '/boards', { title: 'Never' }).catch((error: unknown) => String(error))
  await vi.waitFor(() => expect(bucket.asked).toBe(uploads + 1), 10_000)
  expect(await server.stop()).toBe(0)
  await closed
  // Whoever still listens hears that nobody knows.
  expect(await never).toContain('"refused":"stopped"')
})
