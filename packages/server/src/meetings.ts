import {
  type Ballot,
  isRefusal,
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
import { z } from 'zod'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import { PrivateNotes } from './private-notes.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'

const names = z.array(z.string())
const namesIn = (value: unknown): readonly string[] => names.parse(JSON.parse(String(value)))

/** The timer, the vote and the private notes of each board. They are not part of the board, so they are in no version of it. */
export class Meetings {
  readonly #store: Store
  readonly #boards: Boards
  readonly #listeners = new Set<(board: string, only?: string) => void>()
  readonly notes: PrivateNotes
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
    this.notes = new PrivateNotes(store, boards, (board, only) => this.#tell(board, only))
  }
  readonly listen = (listener: (board: string, only?: string) => void): void => {
    this.#listeners.add(listener)
  }
  #tell(board: string, only?: string): undefined {
    for (const listener of this.#listeners) listener(board, only)
  }

  /** What this person may know now, and without a person what anybody on the board may. Callers have checked access. */
  read(board: string, person?: string): Meeting {
    return { timer: this.#timer(board), vote: this.#vote(board, person), round: this.notes.read(board, person) }
  }
  #timer(board: string): Timer | null {
    const row = this.#store.one('SELECT * FROM timers WHERE board = ?', board)
    if (row === undefined) return null
    const running = row['ends'] !== null,
      left = running ? Number(row['ends']) - Date.now() : Number(row['remains'])
    if (left < -timerLingers) return null
    return { byName: String(row['by_name']), length: Number(row['length']), left: Math.max(0, left), running }
  }
  timer(actor: Actor, board: string, step: TimerStep): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    const now = this.#timer(board)
    if (step.do === 'start') {
      const length = step.seconds * 1000
      this.#store.run(
        'INSERT OR REPLACE INTO timers VALUES (?, ?, ?, ?, ?)',
        board,
        actor.shownAs,
        length,
        Date.now() + length,
        length,
      )
      return this.#tell(board)
    }
    if (step.do === 'stop') {
      this.#store.run('DELETE FROM timers WHERE board = ?', board)
      return this.#tell(board)
    }
    if (now === null || now.left === 0) return refuse('deleted', 'There is no timer to change. Start one')
    // Two people may press pause at once. The second changes nothing.
    if (now.running === (step.do === 'resume')) return undefined
    const ends = step.do === 'resume' ? Date.now() + now.left : null
    this.#store.run('UPDATE timers SET ends = ?, remains = ? WHERE board = ?', ends, now.left, board)
    return this.#tell(board)
  }

  #vote(board: string, person: string | undefined): Vote | null {
    const row = this.#store.one('SELECT * FROM votes WHERE board = ?', board)
    if (row === undefined) return null
    const ballots = this.#store.all('SELECT person, votes FROM ballots WHERE vote = ?', String(row['id']))
    const frames = namesIn(row['frames'])
    const asked = {
      id: String(row['id']),
      byName: String(row['by_name']),
      frames,
      each: Number(row['votes_each']),
      voted: ballots.length,
    }
    if (row['closed'] === 1)
      return {
        state: 'closed',
        ...asked,
        totals: tally(
          frames,
          ballots.map((one) => namesIn(one['votes'])),
        ),
      }
    const mine = ballots.find((one) => one['person'] === person)
    return { state: 'open', ...asked, mine: mine === undefined ? [] : namesIn(mine['votes']) }
  }
  startVote(actor: Actor, board: string, { frames, each }: VoteAsked): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    const { reader } = this.#boards.read(board),
      there = new Set<string>(reader.frames.keys())
    const missing = frames.find((frame) => !there.has(frame))
    if (missing !== undefined) return refuse('deleted', `There is no frame ${missing} on this board`)
    return this.#store.together(() => {
      if (this.#store.one('SELECT 1 FROM votes WHERE board = ? AND closed = 0', board) !== undefined)
        return refuse('changed_since', 'A vote is open already. Close it first')
      this.#store.run('DELETE FROM votes WHERE board = ?', board)
      this.#store.run(
        'INSERT INTO votes VALUES (?, ?, ?, ?, ?, 0)',
        newId('v_'),
        board,
        actor.shownAs,
        JSON.stringify([...new Set(frames)]),
        each,
      )
      return this.#tell(board)
    })
  }
  closeVote(actor: Actor, board: string, vote: string): Refusal | undefined {
    return this.#changeVote(actor, board, 'UPDATE votes SET closed = 1 WHERE board = ? AND id = ?', vote)
  }
  /** Takes a vote away with all its ballots. */
  clearVote(actor: Actor, board: string, vote: string): Refusal | undefined {
    return this.#changeVote(actor, board, 'DELETE FROM votes WHERE board = ? AND id = ?', vote)
  }
  #changeVote(actor: Actor, board: string, change: string, vote: string): Refusal | undefined {
    const may = this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    return this.#store.run(change, board, vote) === 0 ? refuse('deleted', 'This vote is gone') : this.#tell(board)
  }
  /** The ballot is that of the actor: there is no way to name somebody else. What was cast counts, even if they leave. */
  cast(actor: Actor, board: string, { vote, votes }: Ballot): Refusal | undefined {
    if (actor.via !== 'web') return refuse('not_allowed', 'Only people vote. Ask your person to do it on the board')
    const may = this.#boards.access(actor, board, meetingNeeds.vote)
    if (isRefusal(may)) return may
    return this.#store.together(() => {
      const row = this.#store.one(
        'SELECT frames, votes_each, closed FROM votes WHERE board = ? AND id = ?',
        board,
        vote,
      )
      if (row === undefined) return refuse('deleted', 'This vote is gone')
      if (row['closed'] === 1) return refuse('changed_since', 'This vote is closed')
      const wrong = wrongBallot(namesIn(row['frames']), Number(row['votes_each']), votes)
      if (wrong !== undefined) return wrong
      if (votes.length === 0)
        this.#store.run('DELETE FROM ballots WHERE vote = ? AND person = ?', vote, actor.person.id)
      else
        this.#store.run('INSERT OR REPLACE INTO ballots VALUES (?, ?, ?)', vote, actor.person.id, JSON.stringify(votes))
      return this.#tell(board)
    })
  }
}
