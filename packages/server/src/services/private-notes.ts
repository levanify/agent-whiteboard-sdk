import { Database } from '@agent-kit/database/effect'
import { meetingNeeds, mostPrivateNotes, refuse, revealNotes, type SentPrivateNote } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Fails, isRefused, orRefuse, refused } from '../data/refusals.ts'
import { counted, type Draft, type Round } from '../rules/meetings.ts'
import { writerIn } from '../rules/members.ts'
import type { Actor } from '../rules/people.ts'
import { Boards, type OpenTurn } from './boards.ts'
import { Changes } from './changes.ts'
import { Crowd } from './crowd.ts'
import { NewId } from './ids.ts'
import { MeetingNews } from './meeting-news.ts'

const isOver = refused('changed_since', 'These private notes are revealed already')
const taken = refused('invalid', 'Use an ID that is not taken yet')
const isOnBoard = ({ held }: OpenTurn, id: string): boolean => {
  const frames: ReadonlyMap<string, unknown> = held.file.reader.frames
  return frames.has(id)
}
const mayChange = (actor: Actor, note: Pick<Draft, 'person' | 'by_name'>): boolean =>
  note.person === actor.person.id && (actor.via === 'web' || note.by_name === actor.shownAs)

/**
 * Notes that each person writes for themselves until all are revealed. The words never leave here for anybody else:
 * they are in no version, change or file of the board, and others are told only where a note is and whose.
 *
 * A note counts while its writer may put notes on the board. Whoever loses that takes their words along: nobody sees
 * the note any more, and the reveal leaves it out. It stays here for its writer: if they are let in again, it is back
 * while private notes are on. Nothing is revealed while Agent Access cannot say whether a writer has lost it.
 */
export class PrivateNotes extends Context.Service<
  PrivateNotes,
  {
    /** The round that is on, for somebody who does not know its ID. */
    readonly idOf: (actor: Actor, board: string) => Effect.Effect<string, Fails>
    readonly start: (actor: Actor, board: string) => Effect.Effect<void, Fails>
    /** The note is always that of the actor. An agent cannot read what its person wrote, so it cannot change it either. */
    readonly write: (actor: Actor, board: string, note: SentPrivateNote) => Effect.Effect<void, Fails>
    readonly remove: (actor: Actor, board: string, note: string) => Effect.Effect<void, Fails>
    /** Puts all notes on the board as one change of the actor, and ends the round. Either both happen or neither. */
    readonly reveal: (actor: Actor, board: string, round: string) => Effect.Effect<void, Fails>
  }
>()('whiteboard/PrivateNotes') {
  static readonly layer = Layer.effect(
    PrivateNotes,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards,
        changes = yield* Changes,
        crowd = yield* Crowd,
        news = yield* MeetingNews,
        newId = yield* NewId
      const roundOn = (board: string) =>
        Effect.map(
          db.one<Round>('SELECT id, by_name FROM rounds WHERE board = $1 AND NOT is_over', [board]),
          (row) => row?.id,
        )
      return PrivateNotes.of({
        idOf: (actor, board) =>
          boards.alone(actor, board, meetingNeeds.write, () =>
            Effect.flatMap(roundOn(board), (id) =>
              id === undefined ? refused('deleted', 'Private notes are not on. Start them first') : Effect.succeed(id),
            ),
          ),
        start: (actor, board) =>
          boards.alone(
            actor,
            board,
            meetingNeeds.run,
            Effect.fnUntraced(function* ({ after }) {
              // Two people may press it at once. Both get what they asked for.
              if ((yield* roundOn(board)) !== undefined) return
              yield* db.run(
                `INSERT INTO rounds (board, id, by_name) VALUES ($1, $2, $3)
                 ON CONFLICT (board) DO UPDATE SET id = excluded.id, by_name = excluded.by_name, is_over = false`,
                [board, newId('r_'), actor.shownAs],
              )
              yield* after(() => news.tell(board))
            }),
          ),
        write: (actor, board, note) =>
          boards.open(
            actor,
            board,
            meetingNeeds.write,
            Effect.fnUntraced(function* (turn) {
              if ((yield* roundOn(board)) !== note.round) return yield* isOver
              const { id } = actor.person,
                before = yield* db.one<Draft & { board: string }>(
                  'SELECT board, person, by_name, x, y FROM drafts WHERE id = $1',
                  [note.id],
                )
              if (before !== undefined && (before.board !== board || !mayChange(actor, before))) return yield* taken
              if (before === undefined) {
                if (isOnBoard(turn, note.id)) return yield* refused('invalid', 'Use an ID that is not on the board yet')
                const has = yield* db.one<{ all: number; own: number }>(
                    'SELECT count(*) AS all, count(*) FILTER (WHERE person = $2) AS own FROM drafts WHERE board = $1',
                    [board, id],
                  ),
                  { ofOne, inAll } = mostPrivateNotes
                if ((has?.own ?? 0) >= ofOne)
                  return yield* refused(
                    'too_many',
                    `One person can have ${ofOne} private notes. Reveal them before you write more`,
                  )
                if ((has?.all ?? 0) >= inAll)
                  return yield* refused(
                    'too_many',
                    `A board can have ${inAll} private notes. Reveal them before you write more`,
                  )
              }
              const writer = JSON.stringify(writerIn(actor.identity))
              const saved = yield* db.run(
                `INSERT INTO drafts (id, board, person, by_name, words, x, y, writer)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (id) DO UPDATE SET
                   words = excluded.words, x = excluded.x, y = excluded.y, writer = excluded.writer
                 WHERE drafts.board = excluded.board AND drafts.person = excluded.person`,
                [note.id, board, id, actor.shownAs, note.words, note.x, note.y, writer],
              )
              // Somebody took this ID on another board at the same moment.
              if (saved === 0) return yield* taken
              const isSeen = before === undefined || before.x !== note.x || before.y !== note.y
              yield* turn.after(() => news.tell(board, isSeen ? undefined : id))
            }),
          ),
        remove: (actor, board, note) =>
          boards.alone(
            actor,
            board,
            meetingNeeds.write,
            Effect.fnUntraced(function* ({ after }) {
              const before = yield* db.one<Draft>('SELECT person, by_name FROM drafts WHERE board = $1 AND id = $2', [
                ...[board, note],
              ])
              // It is what was asked for if it is gone already. That it is somebody else's is no secret.
              if (before === undefined) {
                if ((yield* roundOn(board)) === undefined) return yield* isOver
                return
              }
              if (!mayChange(actor, before))
                return yield* refused('not_allowed', 'Only the person who wrote this note can delete it')
              yield* db.run('DELETE FROM drafts WHERE id = $1', [note])
              yield* after(() => news.tell(board))
            }),
          ),
        reveal: (actor, board, round) =>
          boards.open(
            actor,
            board,
            meetingNeeds.run,
            Effect.fnUntraced(function* (turn) {
              if ((yield* roundOn(board)) !== round) return yield* isOver
              const members = crowd.known(board, turn.about.shares)
              if (yield* crowd.isUnsure(board, members))
                return yield* refused(
                  'upstream',
                  'Agent Access cannot say who may still write here. Try again soon. The private notes are still private',
                )
              const all = yield* db.all<Draft>('SELECT * FROM drafts WHERE board = $1 ORDER BY number', [board]),
                drafts = counted(all, members)
              if (drafts.length > 0) {
                const notes = drafts.map(({ id, person, by_name, words, x, y }) => ({
                  ...{ owner: person, byName: by_name, words, x, y },
                  // Somebody may have used the ID on the board since. That must not hold up the reveal.
                  id: isOnBoard(turn, id) ? newId('b_') : id,
                }))
                yield* changes
                  .put(turn, {
                    changeId: `reveal-${round}`,
                    says: `Reveal ${notes.length} private ${notes.length === 1 ? 'note' : 'notes'}`,
                    edits: [revealNotes(notes, turn.held.file.reader.theme)],
                  })
                  .pipe(
                    Effect.catchIf(isRefused, (no) =>
                      orRefuse(refuse(no.code, `${no.message}. The private notes are still private`)),
                    ),
                  )
              }
              yield* db.run('DELETE FROM drafts WHERE id = ANY($1)', [drafts.map(({ id }) => id)])
              yield* db.run(
                drafts.length < all.length
                  ? 'UPDATE rounds SET is_over = true WHERE board = $1'
                  : 'DELETE FROM rounds WHERE board = $1',
                [board],
              )
              yield* turn.after(() => news.tell(board))
            }),
          ),
      })
    }),
  )
}
