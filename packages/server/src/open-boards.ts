import type { Database, Sql } from '@agent-kit/database'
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
  refuse,
} from '@agent-whiteboard/engine'
import { stepsBetween } from './changes.ts'
import { type Weight, weightOf } from './rules/weight.ts'
import type { Snapshots } from './snapshots.ts'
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

/** Changes between two saved snapshots. Opening a board plays about this many again. */
const snapshotEvery = 50
const openAtOnce = 100
const openWeight = 500_000_000
export const notThere = () => refuse('not_there', 'There is no such board, or you have no access to it')

/**
 * The boards that are in use, in the memory of this one process. What changes a board or loads it takes a turn, so a
 * board is never loaded while a change of it is on its way to the database.
 */
export class OpenBoards {
  readonly #db: Database
  readonly #snapshots: Snapshots
  readonly #open = new Map<string, Held>()
  readonly #turns = new Turns()
  /** Boards whose snapshot waits. One is made at a time, however slow the storage is. */
  readonly #waiting = new Set<string>()
  readonly #saving = new Turns()
  constructor(db: Database, snapshots: Snapshots) {
    this.#db = db
    this.#snapshots = snapshots
  }
  readonly turn = <T>(board: string, work: () => Promise<T>): Promise<T> => this.#turns.take(board, work)
  /** Resolves when all that was begun is saved. */
  async settled(): Promise<void> {
    await this.#turns.over()
    await this.#saving.over()
  }

  has(board: string): boolean {
    return this.#open.has(board)
  }
  drop(board: string): void {
    this.#open.delete(board)
  }
  /** Callers have checked access. Those who have a turn of this board already use `load`. */
  async get(board: string): Promise<Held> {
    return this.#known(board) ?? this.turn(board, () => this.load(board))
  }
  #known(board: string): Held | undefined {
    const known = this.#open.get(board)
    if (known === undefined) return undefined
    this.#open.delete(board)
    this.#open.set(board, known)
    return known
  }
  /** Only in a turn of the board. */
  async load(board: string): Promise<Held> {
    const known = this.#known(board)
    if (known !== undefined) return known
    const read = await this.#read(board)
    if (isRefusal(read)) throw new Error(read.message)
    const { file, revision, savedAt } = read,
      held: Held = { file, revision, savedAt, weight: weightOf(file.reader) }
    this.#open.set(board, held)
    let weight = [...this.#open.values()].reduce((sum, one) => sum + one.weight.letters, 0)
    for (const [oldest, one] of this.#open) {
      if (one === held || (this.#open.size <= openAtOnce && weight <= openWeight)) break
      this.#open.delete(oldest)
      weight -= one.weight.letters
    }
    return held
  }
  /** A copy of the board as it was after that change. Callers have checked access. */
  async at(board: string, revision: number): Promise<File | Refusal> {
    const read = await this.#read(board, revision)
    return isRefusal(read) ? read : read.file
  }
  async #read(board: string, asked?: number) {
    const saved = await this.#snapshots.read(board)
    if (saved === undefined) return notThere()
    const { latest, bytes, revision: savedAt } = saved,
      revision = asked ?? latest
    if (revision > latest) return refuse('deleted', 'This board has no such version')
    const file: File = new OpenArtifact(boardType, bytes)
    for await (const step of stepsBetween(this.#db, board, savedAt, revision))
      if ('forward' in step) file.replay(step.forward)
      else file.takeBack(step.backward)
    return { file, revision, savedAt }
  }
  /** Plays what another server has saved since. There should be none, but one that stops can overlap with the next. */
  async catchUp(sql: Sql, board: string, held: Held, revision: number): Promise<void> {
    if (held.revision === revision) return
    for await (const step of stepsBetween(sql, board, held.revision, revision)) {
      if (!('forward' in step)) throw new Error(`Board ${board} is behind its copy in memory`)
      held.file.replay(step.forward)
      held.revision = step.at
    }
    held.weight = weightOf(held.file.reader)
  }

  /** Works out a change, and leaves the board as it is until the change is saved. */
  try(
    { file }: Held,
    make: (file: File) => Recorded | Attempt | Refusal,
    check: (after: BoardReader) => Refusal | undefined,
  ): Recorded | Refusal {
    const made = make(file)
    if (isRefusal(made)) return made
    if ('refusal' in made) return made.refusal
    const no = check(file.reader)
    file.takeBack(made)
    return no ?? made
  }
  /** Makes a change that is saved. */
  take(board: string, held: Held, { recorded, revision }: Change): void {
    held.file.replay(recorded)
    held.revision = revision
    held.weight = weightOf(held.file.reader)
    if (revision - held.savedAt < snapshotEvery || this.#waiting.has(board)) return
    this.#waiting.add(board)
    this.#saving
      .take('snapshots', () => this.#saveSnapshot(board))
      // Nothing is lost: all changes are in the database, and the next one tries again.
      .catch((error: unknown) => console.error(`Saving a snapshot of board ${board} failed:`, error))
  }
  /** Nobody waits for it. It is of the board as it is when its turn comes. */
  async #saveSnapshot(board: string): Promise<void> {
    this.#waiting.delete(board)
    const held = this.#open.get(board)
    if (held === undefined) return
    const { revision } = held,
      snapshot = await this.#snapshots.upload(held.file.save())
    await this.#db.transaction((sql) => snapshot.save(sql, board, revision))
    held.savedAt = revision
  }
}
