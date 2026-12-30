import {
  atLeast,
  isRefusal,
  meetingNeeds,
  mostPrivateNotes,
  type PrivateNote,
  type PrivateRound,
  type Refusal,
  refuse,
  revealNotes,
  type SentPrivateNote,
} from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import { writerIn } from './crowd.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'

/** Tells everybody who has the board open, or one person in all their windows. */
type Tell = (board: string, only?: string) => undefined
const isOver = () => refuse('changed_since', 'These private notes are revealed already')

/**
 * Notes that each person writes for themselves until all are revealed. The words never leave here for anybody else:
 * they are in no version, change or file of the board, and others are told only where a note is and whose.
 *
 * A note counts while its writer may put notes on the board. Whoever loses that takes their words along: nobody sees
 * the note any more, and the reveal leaves it out. It stays here for its writer: if they are let in again, it is back
 * while private notes are on. Nothing is revealed while Agent Access cannot say whether a writer has lost it.
 */
export class PrivateNotes {
  readonly #store: Store
  readonly #boards: Boards
  readonly #tell: Tell
  constructor(store: Store, boards: Boards, tell: Tell) {
    this.#store = store
    this.#boards = boards
    this.#tell = tell
  }
  #round(board: string) {
    const row = this.#store.one('SELECT id, by_name FROM rounds WHERE board = ? AND is_over = 0', board)
    return row === undefined ? undefined : { id: String(row['id']), byName: String(row['by_name']) }
  }
  #drafts(board: string, members = this.#boards.members(board)) {
    const writers = new Set(members.flatMap(({ id, role }) => (atLeast(role, meetingNeeds.write) ? [id] : [])))
    return this.#store
      .all('SELECT id, person, by_name, words, x, y FROM drafts WHERE board = ? ORDER BY rowid', board)
      .map((row) => ({
        id: String(row['id']),
        owner: String(row['person']),
        byName: String(row['by_name']),
        words: String(row['words']),
        x: Number(row['x']),
        y: Number(row['y']),
      }))
      .filter(({ owner }) => writers.has(owner))
  }
  /** What this person may know, and without a person what everybody may. */
  read(board: string, person?: string): PrivateRound | null {
    const round = this.#round(board)
    if (round === undefined) return null
    const notes = this.#drafts(board).map(
      ({ owner, words, ...note }): PrivateNote =>
        owner === person ? { whose: 'mine', ...note, words } : { whose: 'theirs', ...note },
    )
    return { ...round, notes }
  }

  /** The round that is on, for somebody who does not know its ID. */
  idOf(actor: Actor, board: string): string | Refusal {
    const may = this.#boards.access(actor, board, meetingNeeds.write)
    if (isRefusal(may)) return may
    return this.#round(board)?.id ?? refuse('deleted', 'Private notes are not on. Start them first')
  }

  start(actor: Actor, board: string): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    // Two people may press it at once. Both get what they asked for.
    if (this.#round(board) !== undefined) return undefined
    this.#store.run(
      `INSERT INTO rounds (board, id, by_name) VALUES (?, ?, ?)
       ON CONFLICT (board) DO UPDATE SET id = excluded.id, by_name = excluded.by_name, is_over = 0`,
      board,
      newId('r_'),
      actor.shownAs,
    )
    return this.#tell(board)
  }

  /** The note is always that of the actor. An agent cannot read what its person wrote, so it cannot change it either. */
  write(actor: Actor, board: string, note: SentPrivateNote): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.write)
    if (isRefusal(may)) return may
    if (this.#round(board)?.id !== note.round) return isOver()
    const { id } = actor.person,
      before = this.#store.one('SELECT board, person, by_name, x, y FROM drafts WHERE id = ?', note.id)
    if (before !== undefined && (before['board'] !== board || !this.#mayChange(actor, before)))
      return refuse('invalid', 'Use an ID that is not taken yet')
    if (before === undefined) {
      if (this.#isOnBoard(board, note.id)) return refuse('invalid', 'Use an ID that is not on the board yet')
      const all = this.#store.all('SELECT person FROM drafts WHERE board = ?', board),
        { ofOne, inAll } = mostPrivateNotes
      if (all.filter((one) => one['person'] === id).length >= ofOne)
        return refuse('too_many', `One person can have ${ofOne} private notes. Reveal them before you write more`)
      if (all.length >= inAll)
        return refuse('too_many', `A board can have ${inAll} private notes. Reveal them before you write more`)
    }
    this.#store.run(
      `INSERT INTO drafts (id, board, person, by_name, words, x, y, writer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET words = excluded.words, x = excluded.x, y = excluded.y, writer = excluded.writer`,
      note.id,
      board,
      id,
      actor.shownAs,
      note.words,
      note.x,
      note.y,
      JSON.stringify(writerIn(actor.identity)),
    )
    const isSeen = before === undefined || before['x'] !== note.x || before['y'] !== note.y
    return this.#tell(board, isSeen ? undefined : id)
  }
  remove(actor: Actor, board: string, note: string): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.write)
    if (isRefusal(may)) return may
    const before = this.#store.one('SELECT person, by_name FROM drafts WHERE board = ? AND id = ?', board, note)
    // It is what was asked for if it is gone already. That it is somebody else's is no secret.
    if (before === undefined) return this.#round(board) === undefined ? isOver() : undefined
    if (!this.#mayChange(actor, before))
      return refuse('not_allowed', 'Only the person who wrote this note can delete it')
    this.#store.run('DELETE FROM drafts WHERE id = ?', note)
    return this.#tell(board)
  }
  #isOnBoard(board: string, id: string): boolean {
    const frames: ReadonlyMap<string, unknown> = this.#boards.read(board).reader.frames
    return frames.has(id)
  }
  #mayChange(actor: Actor, note: Readonly<Record<string, unknown>>): boolean {
    return note['person'] === actor.person.id && (actor.via === 'web' || note['by_name'] === actor.shownAs)
  }

  /** Puts all notes on the board as one change of the actor, and ends the round. Either both happen or neither. */
  reveal(actor: Actor, board: string, round: string): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    if (this.#round(board)?.id !== round) return isOver()
    const members = this.#boards.members(board)
    if (this.#boards.crowd.isUnsure(board, members))
      return refuse(
        'upstream',
        'Agent Access cannot say who may still write here. Try again soon. The private notes are still private',
      )
    const drafts = this.#drafts(board, members)
    const notes = drafts.map((note) => ({
      ...note,
      // Somebody may have used the ID on the board since. That must not hold up the reveal.
      id: this.#isOnBoard(board, note.id) ? newId('b_') : note.id,
    }))
    const end = () => {
      for (const { id } of drafts) this.#store.run('DELETE FROM drafts WHERE id = ?', id)
      const leavesOut = this.#store.one('SELECT 1 FROM drafts WHERE board = ?', board) !== undefined
      this.#store.run(
        leavesOut ? 'UPDATE rounds SET is_over = 1 WHERE board = ?' : 'DELETE FROM rounds WHERE board = ?',
        board,
      )
    }
    if (notes.length === 0) end()
    else {
      const says = `Reveal ${notes.length} private ${notes.length === 1 ? 'note' : 'notes'}`
      const change = this.#boards.put(
        actor,
        board,
        { changeId: `reveal-${round}`, says, edits: [revealNotes(notes, this.#boards.read(board).reader.theme)] },
        end,
      )
      if (isRefusal(change)) return refuse(change.refused, `${change.message}. The private notes are still private`)
    }
    return this.#tell(board)
  }
}
