import { Database, type DatabaseError, type StorageUnavailable } from '@agent-kit/database/effect'
import {
  type Attempt,
  type Board,
  type BoardReader,
  board as boardType,
  type Change,
  isRefusal,
  OpenArtifact,
  type Recorded,
  type Refusal,
} from '@agent-whiteboard/engine'
import { Context, Effect, FiberSet, Layer, Semaphore } from 'effect'
import { type Deleted, type NotThere, refused } from '../data/refusals.ts'
import { type Weight, weightOf } from '../rules/weight.ts'
import { ChangeLog } from './change-log.ts'
import { Snapshots } from './snapshots.ts'
import { Turns } from './turns.ts'

export type File = OpenArtifact<BoardReader, Board>
/** A board in memory. It is always as it was saved: a change is made here after it is in the database. */
export interface Held {
  readonly file: File
  revision: number
  weight: Weight
  /** The revision of its snapshot. */
  savedAt: number
}
/** Works on the board, and gives what it did there. */
export type Make = (file: File) => Recorded | Attempt | Refusal

/** Changes between two saved snapshots. Opening a board plays about this many again. */
const snapshotEvery = 50
const openAtOnce = 100
const openWeight = 500_000_000
export const notThere = refused('not_there', 'There is no such board, or you have no access to it')
type Unread = DatabaseError | StorageUnavailable

/** Works out a change, and leaves the board as it is until the change is saved. */
export function attempt(
  { file }: Held,
  make: Make,
  check: (after: BoardReader) => Refusal | undefined,
): Recorded | Refusal {
  const made = make(file)
  if (isRefusal(made)) return made
  if ('refusal' in made) return made.refusal
  const no = check(file.reader)
  file.takeBack(made)
  return no ?? made
}

/**
 * The boards that are in use, in the memory of this one process. What changes a board or loads it takes a turn, so a
 * board is never loaded while a change of it is on its way to the database.
 */
export class OpenBoards extends Context.Service<
  OpenBoards,
  {
    readonly has: (board: string) => boolean
    readonly drop: (board: string) => void
    /** Callers have checked access. Those who have a turn of this board already use `load`. */
    readonly get: (board: string) => Effect.Effect<Held, NotThere | Unread>
    /** Only in a turn of the board. */
    readonly load: (board: string) => Effect.Effect<Held, NotThere | Unread>
    /** A copy of the board as it was after that change. Callers have checked access. */
    readonly at: (board: string, revision: number) => Effect.Effect<File, NotThere | Deleted | Unread>
    /** Plays what another server has saved since. There should be none, but one that stops can overlap with the next. */
    readonly catchUp: (board: string, held: Held, revision: number) => Effect.Effect<void, DatabaseError>
    /** Makes a change that is saved. */
    readonly take: (board: string, held: Held, change: Change) => void
    /** Ends when all that was begun is saved. */
    readonly settled: Effect.Effect<void>
  }
>()('whiteboard/OpenBoards') {
  static readonly layer = Layer.effect(
    OpenBoards,
    Effect.gen(function* () {
      const db = yield* Database,
        log = yield* ChangeLog,
        snapshots = yield* Snapshots,
        turns = yield* Turns,
        open = new Map<string, Held>(),
        // Boards whose snapshot waits. One is made at a time, however slow the storage is.
        waiting = new Set<string>(),
        oneAtATime = Semaphore.makeUnsafe(1),
        saving = yield* FiberSet.make<void>(),
        begin = yield* FiberSet.runtime(saving)()

      const known = (board: string): Held | undefined => {
        const held = open.get(board)
        if (held === undefined) return undefined
        open.delete(board)
        open.set(board, held)
        return held
      }
      const read = Effect.fnUntraced(function* (board: string, asked?: number) {
        const saved = yield* snapshots.read(board)
        if (saved === undefined) return yield* notThere
        const { latest, bytes, revision: savedAt } = saved,
          revision = asked ?? latest
        if (revision > latest) return yield* refused('deleted', 'This board has no such version')
        const file: File = new OpenArtifact(boardType, bytes)
        yield* log.play(board, savedAt, revision, (step) => {
          if ('forward' in step) file.replay(step.forward)
          else file.takeBack(step.backward)
        })
        return { file, revision, savedAt }
      })
      const load = Effect.fn('OpenBoards.load')(function* (board: string) {
        const before = known(board)
        if (before !== undefined) return before
        // What is read without a revision has one.
        const { file, revision, savedAt } = yield* Effect.catchTag(read(board), 'Deleted', Effect.die),
          held: Held = { file, revision, savedAt, weight: weightOf(file.reader) }
        open.set(board, held)
        let weight = [...open.values()].reduce((sum, one) => sum + one.weight.letters, 0)
        for (const [oldest, one] of open) {
          if (one === held || (open.size <= openAtOnce && weight <= openWeight)) break
          open.delete(oldest)
          weight -= one.weight.letters
        }
        return held
      })
      /** Nobody waits for it. It is of the board as it is when its turn comes. */
      const saveSnapshot = Effect.fnUntraced(function* (board: string) {
        waiting.delete(board)
        const held = open.get(board)
        if (held === undefined) return
        const { revision } = held,
          snapshot = yield* snapshots.upload(held.file.save())
        yield* db.transaction(snapshot.save(board, revision))
        held.savedAt = revision
      })
      const settled = Effect.andThen(turns.over, FiberSet.awaitEmpty(saving))
      // Before the database closes, which this one needs.
      yield* Effect.addFinalizer(() => settled)
      return OpenBoards.of({
        has: (board) => open.has(board),
        drop: (board) => void open.delete(board),
        get: (board) =>
          Effect.suspend(() => {
            const held = known(board)
            return held === undefined ? turns.take(board, load(board)) : Effect.succeed(held)
          }),
        load,
        at: (board, revision) => Effect.map(read(board, revision), ({ file }) => file),
        catchUp: Effect.fnUntraced(function* (board, held, revision) {
          if (held.revision === revision) return
          if (revision < held.revision)
            return yield* Effect.die(new Error(`Board ${board} is behind its copy in memory`))
          yield* log.play(board, held.revision, revision, (step) => {
            if ('forward' in step) held.file.replay(step.forward)
            held.revision = step.at
          })
          held.weight = weightOf(held.file.reader)
        }),
        take: (board, held, { recorded, revision }) => {
          held.file.replay(recorded)
          held.revision = revision
          held.weight = weightOf(held.file.reader)
          if (revision - held.savedAt < snapshotEvery || waiting.has(board)) return
          waiting.add(board)
          begin(
            oneAtATime.withPermit(saveSnapshot(board)).pipe(
              // Nothing is lost: all changes are in the database, and the next one tries again.
              Effect.ignoreCause({ log: 'Error', message: `Saving a snapshot of board ${board} failed:` }),
            ),
          )
        },
        settled,
      })
    }),
  )
}
