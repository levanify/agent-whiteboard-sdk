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
import type { Boards, OpenTurn, Turn } from './boards.ts'
import { type OneOfThem, writerIn } from './crowd.ts'
import type { Actor } from './rules/people.ts'
import { newId } from './rules/tokens.ts'

/** Tells everybody who has the board open, or one person in all their windows. */
type Tell = (board: string, only?: string) => void
export interface Round {
  readonly id: string
  readonly by_name: string
}
export interface Draft {
  readonly id: string
  readonly person: string
  readonly by_name: string
  readonly words: string
  readonly x: number
  readonly y: number
}
const isOver = () => refuse('changed_since', 'These private notes are revealed already')
/** Those that count now, the oldest first. */
function counted(drafts: readonly Draft[], members: readonly OneOfThem[]): readonly Draft[] {
  const writers = new Set(members.flatMap(({ id, role }) => (atLeast(role, meetingNeeds.write) ? [id] : [])))
  return drafts.filter(({ person }) => writers.has(person))
}
/** What each person may know, and without a person what everybody may. */
export function roundFor(
  round: Round | null,
  drafts: readonly Draft[],
  members: readonly OneOfThem[],
): (person: string | undefined) => PrivateRound | null {
  if (round === null) return () => null
  const there = counted(drafts, members)
  return (reader) => ({
    id: round.id,
    byName: round.by_name,
    notes: there.map(({ id, person, by_name: byName, words, x, y }): PrivateNote => {
      const note = { id, byName, x, y }
      return person === reader ? { whose: 'mine', ...note, words } : { whose: 'theirs', ...note }
    }),
  })
}

/**
 * Notes that each person writes for themselves until all are revealed. The words never leave here for anybody else:
 * they are in no version, change or file of the board, and others are told only where a note is and whose.
 *
 * A note counts while its writer may put notes on the board. Whoever loses that takes their words along: nobody sees
 * the note any more, and the reveal leaves it out. It stays here for its writer: if they are let in again, it is back
 * while private notes are on. Nothing is revealed while Agent Access cannot say whether a writer has lost it.
 */
export class PrivateNotes {
  readonly #boards: Boards
  readonly #tell: Tell
  constructor(boards: Boards, tell: Tell) {
    this.#boards = boards
    this.#tell = tell
  }
  async #round({ sql, board }: Turn): Promise<string | undefined> {
    return (await sql.one<Round>('SELECT id, by_name FROM rounds WHERE board = $1 AND NOT is_over', [board]))?.id
  }

  /** The round that is on, for somebody who does not know its ID. */
  idOf(actor: Actor, board: string): Promise<string | Refusal> {
    return this.#boards.alone(
      actor,
      board,
      meetingNeeds.write,
      async (turn) => (await this.#round(turn)) ?? refuse('deleted', 'Private notes are not on. Start them first'),
    )
  }

  start(actor: Actor, board: string): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, meetingNeeds.run, async (turn) => {
      // Two people may press it at once. Both get what they asked for.
      if ((await this.#round(turn)) !== undefined) return undefined
      await turn.sql.run(
        `INSERT INTO rounds (board, id, by_name) VALUES ($1, $2, $3)
         ON CONFLICT (board) DO UPDATE SET id = excluded.id, by_name = excluded.by_name, is_over = false`,
        [board, newId('r_'), actor.shownAs],
      )
      turn.after(() => this.#tell(board))
      return undefined
    })
  }

  /** The note is always that of the actor. An agent cannot read what its person wrote, so it cannot change it either. */
  write(actor: Actor, board: string, note: SentPrivateNote): Promise<Refusal | undefined> {
    return this.#boards.open(actor, board, meetingNeeds.write, async (turn) => {
      const { sql } = turn
      if ((await this.#round(turn)) !== note.round) return isOver()
      const { id } = actor.person,
        taken = () => refuse('invalid', 'Use an ID that is not taken yet'),
        before = await sql.one<Draft & { board: string }>(
          'SELECT board, person, by_name, x, y FROM drafts WHERE id = $1',
          [note.id],
        )
      if (before !== undefined && (before.board !== board || !mayChange(actor, before))) return taken()
      if (before === undefined) {
        if (isOnBoard(turn, note.id)) return refuse('invalid', 'Use an ID that is not on the board yet')
        const has = await sql.one<{ all: number; own: number }>(
            'SELECT count(*) AS all, count(*) FILTER (WHERE person = $2) AS own FROM drafts WHERE board = $1',
            [board, id],
          ),
          { ofOne, inAll } = mostPrivateNotes
        if ((has?.own ?? 0) >= ofOne)
          return refuse('too_many', `One person can have ${ofOne} private notes. Reveal them before you write more`)
        if ((has?.all ?? 0) >= inAll)
          return refuse('too_many', `A board can have ${inAll} private notes. Reveal them before you write more`)
      }
      const saved = await sql.run(
        `INSERT INTO drafts (id, board, person, by_name, words, x, y, writer) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET words = excluded.words, x = excluded.x, y = excluded.y, writer = excluded.writer
         WHERE drafts.board = excluded.board AND drafts.person = excluded.person`,
        [note.id, board, id, actor.shownAs, note.words, note.x, note.y, JSON.stringify(writerIn(actor.identity))],
      )
      // Somebody took this ID on another board at the same moment.
      if (saved === 0) return taken()
      const isSeen = before === undefined || before.x !== note.x || before.y !== note.y
      turn.after(() => this.#tell(board, isSeen ? undefined : id))
      return undefined
    })
  }
  remove(actor: Actor, board: string, note: string): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, meetingNeeds.write, async (turn) => {
      const before = await turn.sql.one<Draft>('SELECT person, by_name FROM drafts WHERE board = $1 AND id = $2', [
        ...[board, note],
      ])
      // It is what was asked for if it is gone already. That it is somebody else's is no secret.
      if (before === undefined) return (await this.#round(turn)) === undefined ? isOver() : undefined
      if (!mayChange(actor, before)) return refuse('not_allowed', 'Only the person who wrote this note can delete it')
      await turn.sql.run('DELETE FROM drafts WHERE id = $1', [note])
      turn.after(() => this.#tell(board))
      return undefined
    })
  }

  /** Puts all notes on the board as one change of the actor, and ends the round. Either both happen or neither. */
  reveal(actor: Actor, board: string, round: string): Promise<Refusal | undefined> {
    return this.#boards.open(actor, board, meetingNeeds.run, async (turn) => {
      const { sql, about } = turn
      if ((await this.#round(turn)) !== round) return isOver()
      const { crowd } = this.#boards,
        members = crowd.known(board, about.shares)
      if (await crowd.isUnsure(sql, board, members))
        return refuse(
          'upstream',
          'Agent Access cannot say who may still write here. Try again soon. The private notes are still private',
        )
      const all = await sql.all<Draft>('SELECT * FROM drafts WHERE board = $1 ORDER BY number', [board]),
        drafts = counted(all, members)
      if (drafts.length > 0) {
        const notes = drafts.map(({ id, person, by_name, words, x, y }) => ({
          ...{ owner: person, byName: by_name, words, x, y },
          // Somebody may have used the ID on the board since. That must not hold up the reveal.
          id: isOnBoard(turn, id) ? newId('b_') : id,
        }))
        const change = await this.#boards.put(turn, {
          changeId: `reveal-${round}`,
          says: `Reveal ${notes.length} private ${notes.length === 1 ? 'note' : 'notes'}`,
          edits: [revealNotes(notes, turn.held.file.reader.theme)],
        })
        if (isRefusal(change)) return refuse(change.refused, `${change.message}. The private notes are still private`)
      }
      await sql.run('DELETE FROM drafts WHERE id = ANY($1)', [drafts.map(({ id }) => id)])
      await sql.run(
        drafts.length < all.length
          ? 'UPDATE rounds SET is_over = true WHERE board = $1'
          : 'DELETE FROM rounds WHERE board = $1',
        [board],
      )
      turn.after(() => this.#tell(board))
      return undefined
    })
  }
}
const isOnBoard = ({ held }: OpenTurn, id: string): boolean => {
  const frames: ReadonlyMap<string, unknown> = held.file.reader.frames
  return frames.has(id)
}
const mayChange = (actor: Actor, note: Draft): boolean =>
  note.person === actor.person.id && (actor.via === 'web' || note.by_name === actor.shownAs)
