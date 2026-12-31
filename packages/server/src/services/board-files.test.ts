import { layerFrom } from '@agent-access/client/effect'
import { Database, Files } from '@agent-kit/database/effect'
import { testDatabase } from '@agent-kit/database/testing'
import { Effect, Layer, ManagedRuntime } from 'effect'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { agentFor, crew } from '../crew.ts'
import { toErrors } from '../logs.ts'
import type { FileAsked } from '../rules/looks.ts'
import { type Actor, personOf } from '../rules/people.ts'
import { openStore } from '../store.ts'
import { aroundLayer } from './around.ts'
import { BoardFiles } from './board-files.ts'
import { Boards } from './boards.ts'
import { coreLayer } from './core.ts'
import { Looks } from './looks.ts'
import { PrivateNotes } from './private-notes.ts'

const staff = crew('http://localhost:4400')
async function opened() {
  const { url, remove } = await testDatabase(),
    db = await openStore({ database: url }),
    runtime = ManagedRuntime.make(
      BoardFiles.layer.pipe(
        Layer.provideMerge(Looks.layer),
        Layer.provideMerge(aroundLayer),
        Layer.provideMerge(coreLayer(Files.layer())),
        Layer.provideMerge(Layer.mergeAll(Database.layerFrom(db), layerFrom(staff.people), toErrors)),
      ),
    )
  return {
    run: runtime.runPromise,
    close: async () => {
      await runtime.dispose()
      await db.close()
      await remove()
    },
  }
}
let server: Awaited<ReturnType<typeof opened>>
const actors: Record<string, Actor> = {}
const who = (name: string): Actor => {
  const actor = actors[name]
  if (actor === undefined) throw new Error(`Nobody is called ${name}`)
  return actor
}
beforeAll(async () => {
  server = await opened()
  for (const name of ['ann', 'bob', 'eve']) {
    const known = await staff.people.identity(staff.join(name).id)
    if (known !== null) actors[name] = personOf(known)
  }
}, 60_000)
afterAll(() => server.close())
/** A board of ann that bob may look at. */
const boardFor = (title: string) =>
  Effect.gen(function* () {
    const boards = yield* Boards,
      board = yield* boards.create(who('ann'), title),
      share = { principal: `member:${staff.home}:${who('bob').person.id}`, role: 'viewer' } as const
    yield* boards.share(board, share, () => Effect.void)
    return board
  })
const table = { kind: 'table', source: 'City,People\nEast,12', label: 'Cities' } as const

test('a table comes in once, however often the same request is sent, and only from somebody who may edit', () =>
  server.run(
    Effect.gen(function* () {
      const files = yield* BoardFiles,
        boards = yield* Boards,
        board = yield* boardFor('Plan'),
        sent = { ...table, changeId: 'import-1' }
      const made = yield* files.into(who('ann'), board, sent)
      expect(made).toEqual({ revision: 1, change: expect.any(String), made: [expect.any(String)], leftOut: [] })
      expect(yield* files.into(who('ann'), board, sent)).toEqual(made)
      expect(yield* Effect.flip(files.into(who('ann'), board, { ...sent, source: 'City\nWest' }))).toMatchObject({
        message: expect.stringContaining('used for something else'),
      })
      expect(yield* Effect.flip(files.into(who('bob'), board, table))).toMatchObject({ code: 'not_allowed' })
      expect(yield* Effect.flip(files.into(who('eve'), board, table))).toMatchObject({ code: 'not_there' })
      const { reader, revision } = yield* boards.read(board)
      expect([revision, [...reader.frames.keys()]]).toEqual([1, made.made])
    }),
  ))

test('slides go out and come in again, and what is no file for it changes nothing', { timeout: 60_000 }, () =>
  server.run(
    Effect.gen(function* () {
      const files = yield* BoardFiles,
        boards = yield* Boards,
        board = yield* boardFor('Slides'),
        ann = who('ann')
      yield* files.into(ann, board, table)
      const slides = yield* files.take(who('bob'), board, { format: 'pptx' })
      expect(slides).toMatchObject({ name: 'Slides.pptx', type: expect.stringContaining('presentationml') })
      const source = Buffer.from(slides.bytes).toString('base64'),
        bring = (more: object) => files.into(ann, board, { kind: 'office', source, ...more })
      expect(yield* bring({})).toMatchObject({ revision: 2 })
      const refusedWith = Effect.fnUntraced(function* (more: object) {
        return (yield* Effect.flip(bring(more))).message
      })
      expect(yield* refusedWith({ slides: [9] })).toBe('This presentation has the slides 1 to 1')
      expect(yield* refusedWith({ sheet: 'Sales' })).toContain('Only a workbook has a sheet')
      expect(yield* refusedWith({ formulas: true })).toContain('Only a table takes formulas')
      expect(yield* refusedWith({ kind: 'table' })).toContain('Send it with the kind office')
      expect(yield* refusedWith({ source: Buffer.from('%PDF-1.7').toString('base64') })).toContain('upload_picture')
      expect((yield* boards.read(board)).revision).toBe(2)
    }),
  ),
)

test('a file says what it leaves out, and nothing of it goes to somebody who may not see the board', () =>
  server.run(
    Effect.gen(function* () {
      const files = yield* BoardFiles,
        notes = yield* PrivateNotes,
        board = yield* boardFor('Secret: 1'),
        ann = who('ann'),
        says = 'Private notes. They are in a file once they are revealed',
        leftOut = (asked: FileAsked) => Effect.map(files.take(ann, board, asked), (file) => file.leftOut)
      const { made } = yield* files.into(ann, board, table)
      yield* notes.start(ann, board)
      const before = yield* leftOut({ format: 'board' })
      yield* notes.write(ann, board, { round: yield* notes.idOf(ann, board), id: 'b_1', x: 0, y: 0, words: 'PLUM' })
      expect(yield* leftOut({ format: 'board' })).toEqual([says, ...before])
      expect(yield* leftOut({ format: 'board', ids: made })).toEqual(before)
      expect(yield* leftOut({ format: 'csv' })).toEqual([])
      const file = yield* files.take(who('bob'), board, { format: 'texts' })
      expect(file).toMatchObject({ name: 'Secret  1.csv', type: 'text/csv; charset=utf-8', leftOut: [says] })
      expect(new TextDecoder().decode(file.bytes)).not.toContain('PLUM')
      expect(yield* Effect.flip(files.take(who('eve'), board, { format: 'texts' }))).toMatchObject({
        code: 'not_there',
      })
    }),
  ))

test('a board file makes a new board that nobody else can open', () =>
  server.run(
    Effect.gen(function* () {
      const files = yield* BoardFiles,
        boards = yield* Boards,
        board = yield* boardFor('First'),
        [ann, bob] = [who('ann'), who('bob')]
      yield* files.into(ann, board, table)
      const text = new TextDecoder().decode((yield* files.take(bob, board, { format: 'board' })).bytes),
        own = yield* files.open(bob, text),
        named = yield* files.open(bob, text, { title: 'Mine' })
      expect((yield* boards.list(bob)).filter(({ id }) => [own, named].includes(id))).toMatchObject([
        { title: expect.stringMatching(/First|Mine/), role: 'owner' },
        { title: expect.stringMatching(/First|Mine/), role: 'owner' },
      ])
      const before = [...(yield* boards.read(board)).reader.frames.keys()],
        after = [...(yield* boards.read(own)).reader.frames.keys()]
      expect(after).toHaveLength(before.length)
      expect(after).not.toEqual(before)
      expect(yield* Effect.flip(boards.access(ann, own))).toMatchObject({ code: 'not_there' })
      expect(yield* Effect.flip(files.open(bob, '{}'))).toMatchObject({ code: 'invalid' })
      const reads = agentFor(bob, 'Claude', ['read'])
      expect(yield* Effect.flip(files.open(reads, text))).toMatchObject({ code: 'not_allowed' })
    }),
  ))
