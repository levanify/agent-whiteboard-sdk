import type { Share } from '@agent-access/client'
import { Database, type DatabaseError } from '@agent-kit/database/effect'
import {
  type Ballot,
  type Meeting,
  meetingNeeds,
  type TimerStep,
  type VoteAsked,
  wrongBallot,
} from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Fails, orRefuse, refused } from '../data/refusals.ts'
import {
  type BallotRow,
  type Draft,
  namesIn,
  type Round,
  roundFor,
  type TimerRow,
  timerIn,
  type VoteRow,
  voteFor,
} from '../rules/meetings.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'
import { Crowd } from './crowd.ts'
import { NewId } from './ids.ts'
import { MeetingNews } from './meeting-news.ts'
import { clock } from './time.ts'

/** The timer and the vote of each board. They are not part of the board, so they are in no version of it. */
export class Meetings extends Context.Service<
  Meetings,
  {
    /**
     * All of it as it was at one moment, and what each person may know of that. Without a person, what anybody on the
     * board may. Callers have checked access.
     */
    readonly readForAll: (board: string) => Effect.Effect<(person?: string) => Meeting, DatabaseError>
    readonly timer: (actor: Actor, board: string, step: TimerStep) => Effect.Effect<void, Fails>
    readonly startVote: (actor: Actor, board: string, asked: VoteAsked) => Effect.Effect<void, Fails>
    readonly closeVote: (actor: Actor, board: string, vote: string) => Effect.Effect<void, Fails>
    /** Takes a vote away with all its ballots. */
    readonly clearVote: (actor: Actor, board: string, vote: string) => Effect.Effect<void, Fails>
    /** The ballot is that of the actor: there is no way to name somebody else. What was cast counts, even if they leave. */
    readonly cast: (actor: Actor, board: string, ballot: Ballot) => Effect.Effect<void, Fails>
  }
>()('whiteboard/Meetings') {
  static readonly layer = Layer.effect(
    Meetings,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards,
        crowd = yield* Crowd,
        news = yield* MeetingNews,
        newId = yield* NewId,
        time = yield* clock
      const changeVote = (actor: Actor, board: string, change: string, vote: string) =>
        boards.alone(
          actor,
          board,
          meetingNeeds.run,
          Effect.fnUntraced(function* ({ after }) {
            if ((yield* db.run(change, [board, vote])) === 0) return yield* refused('deleted', 'This vote is gone')
            yield* after(() => news.tell(board))
          }),
        )
      return Meetings.of({
        readForAll: Effect.fn('Meetings.read')(function* (board) {
          const row = yield* db.one<{
            timer: TimerRow | null
            vote: VoteRow | null
            ballots: readonly BallotRow[] | null
            round: Round | null
            drafts: readonly Draft[] | null
            shares: readonly Share[] | null
          }>(
            `SELECT (SELECT row_to_json(t) FROM timers t WHERE t.board = $1) AS timer,
               (SELECT row_to_json(v) FROM votes v WHERE v.board = $1) AS vote,
               (SELECT json_agg(b) FROM ballots b JOIN votes v ON v.id = b.vote WHERE v.board = $1) AS ballots,
               (SELECT row_to_json(r) FROM rounds r WHERE r.board = $1 AND NOT r.is_over) AS round,
               (SELECT json_agg(d ORDER BY d.number) FROM drafts d WHERE d.board = $1) AS drafts,
               (SELECT json_agg(s) FROM shares s WHERE s.board = $1) AS shares`,
            [board],
          )
          const timer = timerIn(row?.timer ?? null, time()),
            vote = voteFor(row?.vote ?? null, row?.ballots ?? []),
            members = crowd.known(board, row?.shares ?? []),
            round = roundFor(row?.round ?? null, row?.drafts ?? [], members)
          return (person) => ({ timer, vote: vote(person), round: round(person) })
        }),
        timer: (actor, board, step) =>
          boards.alone(
            actor,
            board,
            meetingNeeds.run,
            Effect.fnUntraced(function* ({ after }) {
              if (step.do === 'start') {
                const length = step.seconds * 1000
                yield* db.run(
                  `INSERT INTO timers (board, by_name, length, ends, remains) VALUES ($1, $2, $3, $4, $3)
                   ON CONFLICT (board) DO UPDATE SET by_name = excluded.by_name, length = excluded.length,
                     ends = excluded.ends, remains = excluded.remains`,
                  [board, actor.shownAs, length, time() + length],
                )
              } else if (step.do === 'stop') yield* db.run('DELETE FROM timers WHERE board = $1', [board])
              else {
                const row = yield* db.one<TimerRow>('SELECT * FROM timers WHERE board = $1', [board]),
                  now = timerIn(row ?? null, time())
                if (now === null || now.left === 0)
                  return yield* refused('deleted', 'There is no timer to change. Start one')
                // Two people may press pause at once. The second changes nothing.
                if (now.running === (step.do === 'resume')) return
                const ends = step.do === 'resume' ? time() + now.left : null
                yield* db.run('UPDATE timers SET ends = $1, remains = $2 WHERE board = $3', [ends, now.left, board])
              }
              yield* after(() => news.tell(board))
            }),
          ),
        startVote: (actor, board, { frames, each }) =>
          boards.open(
            actor,
            board,
            meetingNeeds.run,
            Effect.fnUntraced(function* ({ held, after }) {
              const there = new Set<string>(held.file.reader.frames.keys()),
                missing = frames.find((frame) => !there.has(frame))
              if (missing !== undefined) return yield* refused('deleted', `There is no frame ${missing} on this board`)
              if ((yield* db.one('SELECT 1 FROM votes WHERE board = $1 AND NOT closed', [board])) !== undefined)
                return yield* refused('changed_since', 'A vote is open already. Close it first')
              yield* db.run('DELETE FROM votes WHERE board = $1', [board])
              yield* db.run(
                'INSERT INTO votes (id, board, by_name, frames, votes_each, closed) VALUES ($1, $2, $3, $4, $5, false)',
                [newId('v_'), board, actor.shownAs, JSON.stringify([...new Set(frames)]), each],
              )
              yield* after(() => news.tell(board))
            }),
          ),
        closeVote: (actor, board, vote) =>
          changeVote(actor, board, 'UPDATE votes SET closed = true WHERE board = $1 AND id = $2', vote),
        clearVote: (actor, board, vote) =>
          changeVote(actor, board, 'DELETE FROM votes WHERE board = $1 AND id = $2', vote),
        cast: Effect.fn('Meetings.cast')(function* (actor, board, { vote, votes }) {
          if (actor.via !== 'web')
            return yield* refused('not_allowed', 'Only people vote. Ask your person to do it on the board')
          yield* boards.alone(
            actor,
            board,
            meetingNeeds.vote,
            Effect.fnUntraced(function* ({ after }) {
              const row = yield* db.one<VoteRow>('SELECT * FROM votes WHERE board = $1 AND id = $2', [board, vote])
              if (row === undefined) return yield* refused('deleted', 'This vote is gone')
              if (row.closed) return yield* refused('changed_since', 'This vote is closed')
              yield* orRefuse(wrongBallot(namesIn(row.frames), row.votes_each, votes))
              const { id } = actor.person
              if (votes.length === 0) yield* db.run('DELETE FROM ballots WHERE vote = $1 AND person = $2', [vote, id])
              else
                yield* db.run(
                  `INSERT INTO ballots (vote, person, votes) VALUES ($1, $2, $3)
                   ON CONFLICT (vote, person) DO UPDATE SET votes = excluded.votes`,
                  [vote, id, JSON.stringify(votes)],
                )
              yield* after(() => news.tell(board))
            }),
          )
        }),
      })
    }),
  )
}
