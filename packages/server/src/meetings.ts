import type { Share } from '@agent-access/client'
import type { Sql } from '@agent-kit/database'
import {
  type Ballot,
  type Meeting,
  meetingNeeds,
  type Refusal,
  refuse,
  type Timer,
  type TimerStep,
  tally,
  timerLingers,
  type Vote,
  type VoteAsked,
  wrongBallot,
} from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import { type Draft, PrivateNotes, type Round, roundFor } from './private-notes.ts'
import type { Actor } from './rules/people.ts'
import { newId } from './rules/tokens.ts'

interface TimerRow {
  readonly by_name: string
  readonly length: number
  /** When it is over, or null while it is paused. */
  readonly ends: number | null
  readonly remains: number
}
interface VoteRow {
  readonly id: string
  readonly by_name: string
  readonly frames: string
  readonly votes_each: number
  readonly closed: boolean
}
interface BallotRow {
  readonly person: string
  readonly votes: string
}
const namesIn = (saved: string): readonly string[] => JSON.parse(saved)
type Tell = (board: string, only?: string) => void

/** The timer, the vote and the private notes of each board. They are not part of the board, so they are in no version of it. */
export class Meetings {
  readonly #db: Sql
  readonly #boards: Boards
  readonly #listeners = new Set<Tell>()
  readonly notes: PrivateNotes
  constructor(db: Sql, boards: Boards) {
    this.#db = db
    this.#boards = boards
    this.notes = new PrivateNotes(boards, this.#tell)
  }
  readonly listen = (listener: Tell): void => {
    this.#listeners.add(listener)
  }
  readonly #tell: Tell = (board, only) => {
    for (const listener of this.#listeners) listener(board, only)
  }

  /** What this person may know now, and without a person what anybody on the board may. Callers have checked access. */
  async read(board: string, person?: string): Promise<Meeting> {
    return (await this.readForAll(board))(person)
  }
  /** All of it as it was at one moment, and what each person may know of that. */
  async readForAll(board: string): Promise<(person?: string) => Meeting> {
    const row = await this.#db.one<{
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
    const timer = timerIn(row?.timer ?? null),
      vote = voteFor(row?.vote ?? null, row?.ballots ?? []),
      members = this.#boards.crowd.known(board, row?.shares ?? []),
      round = roundFor(row?.round ?? null, row?.drafts ?? [], members)
    return (person) => ({ timer, vote: vote(person), round: round(person) })
  }
  timer(actor: Actor, board: string, step: TimerStep): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, meetingNeeds.run, async ({ sql, after }) => {
      if (step.do === 'start') {
        const length = step.seconds * 1000
        await sql.run(
          `INSERT INTO timers (board, by_name, length, ends, remains) VALUES ($1, $2, $3, $4, $3)
           ON CONFLICT (board) DO UPDATE SET by_name = excluded.by_name, length = excluded.length,
             ends = excluded.ends, remains = excluded.remains`,
          [board, actor.shownAs, length, Date.now() + length],
        )
      } else if (step.do === 'stop') await sql.run('DELETE FROM timers WHERE board = $1', [board])
      else {
        const row = await sql.one<TimerRow>('SELECT * FROM timers WHERE board = $1', [board]),
          now = timerIn(row ?? null)
        if (now === null || now.left === 0) return refuse('deleted', 'There is no timer to change. Start one')
        // Two people may press pause at once. The second changes nothing.
        if (now.running === (step.do === 'resume')) return undefined
        const ends = step.do === 'resume' ? Date.now() + now.left : null
        await sql.run('UPDATE timers SET ends = $1, remains = $2 WHERE board = $3', [ends, now.left, board])
      }
      after(() => this.#tell(board))
      return undefined
    })
  }

  startVote(actor: Actor, board: string, { frames, each }: VoteAsked): Promise<Refusal | undefined> {
    return this.#boards.open(actor, board, meetingNeeds.run, async ({ sql, held, after }) => {
      const there = new Set<string>(held.file.reader.frames.keys()),
        missing = frames.find((frame) => !there.has(frame))
      if (missing !== undefined) return refuse('deleted', `There is no frame ${missing} on this board`)
      if ((await sql.one('SELECT 1 FROM votes WHERE board = $1 AND NOT closed', [board])) !== undefined)
        return refuse('changed_since', 'A vote is open already. Close it first')
      await sql.run('DELETE FROM votes WHERE board = $1', [board])
      await sql.run(
        'INSERT INTO votes (id, board, by_name, frames, votes_each, closed) VALUES ($1, $2, $3, $4, $5, false)',
        [newId('v_'), board, actor.shownAs, JSON.stringify([...new Set(frames)]), each],
      )
      after(() => this.#tell(board))
      return undefined
    })
  }
  closeVote(actor: Actor, board: string, vote: string): Promise<Refusal | undefined> {
    return this.#changeVote(actor, board, 'UPDATE votes SET closed = true WHERE board = $1 AND id = $2', vote)
  }
  /** Takes a vote away with all its ballots. */
  clearVote(actor: Actor, board: string, vote: string): Promise<Refusal | undefined> {
    return this.#changeVote(actor, board, 'DELETE FROM votes WHERE board = $1 AND id = $2', vote)
  }
  #changeVote(actor: Actor, board: string, change: string, vote: string): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, meetingNeeds.run, async ({ sql, after }) => {
      if ((await sql.run(change, [board, vote])) === 0) return refuse('deleted', 'This vote is gone')
      after(() => this.#tell(board))
      return undefined
    })
  }
  /** The ballot is that of the actor: there is no way to name somebody else. What was cast counts, even if they leave. */
  async cast(actor: Actor, board: string, { vote, votes }: Ballot): Promise<Refusal | undefined> {
    if (actor.via !== 'web') return refuse('not_allowed', 'Only people vote. Ask your person to do it on the board')
    return this.#boards.alone(actor, board, meetingNeeds.vote, async ({ sql, after }) => {
      const row = await sql.one<VoteRow>('SELECT * FROM votes WHERE board = $1 AND id = $2', [board, vote])
      if (row === undefined) return refuse('deleted', 'This vote is gone')
      if (row.closed) return refuse('changed_since', 'This vote is closed')
      const wrong = wrongBallot(namesIn(row.frames), row.votes_each, votes)
      if (wrong !== undefined) return wrong
      const { id } = actor.person
      if (votes.length === 0) await sql.run('DELETE FROM ballots WHERE vote = $1 AND person = $2', [vote, id])
      else
        await sql.run(
          `INSERT INTO ballots (vote, person, votes) VALUES ($1, $2, $3)
           ON CONFLICT (vote, person) DO UPDATE SET votes = excluded.votes`,
          [vote, id, JSON.stringify(votes)],
        )
      after(() => this.#tell(board))
      return undefined
    })
  }
}

function timerIn(row: TimerRow | null): Timer | null {
  if (row === null) return null
  const running = row.ends !== null,
    left = row.ends === null ? row.remains : row.ends - Date.now()
  if (left < -timerLingers) return null
  return { byName: row.by_name, length: row.length, left: Math.max(0, left), running }
}
function voteFor(row: VoteRow | null, ballots: readonly BallotRow[]): (person: string | undefined) => Vote | null {
  if (row === null) return () => null
  const frames = namesIn(row.frames),
    asked = { id: row.id, byName: row.by_name, frames, each: row.votes_each, voted: ballots.length }
  if (row.closed) {
    const totals = tally(
      frames,
      ballots.map(({ votes }) => namesIn(votes)),
    )
    return () => ({ state: 'closed', ...asked, totals })
  }
  return (person) => {
    const mine = ballots.find((one) => one.person === person)
    return { state: 'open', ...asked, mine: mine === undefined ? [] : namesIn(mine.votes) }
  }
}
