import {
  atLeast,
  meetingNeeds,
  type PrivateNote,
  type PrivateRound,
  type Timer,
  tally,
  timerLingers,
  type Vote,
} from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import type { OneOfThem } from './members.ts'
import { saved } from './saved.ts'

export interface TimerRow {
  readonly by_name: string
  readonly length: number
  /** When it is over, or null while it is paused. */
  readonly ends: number | null
  readonly remains: number
}
export interface VoteRow {
  readonly id: string
  readonly by_name: string
  readonly frames: string
  readonly votes_each: number
  readonly closed: boolean
}
export interface BallotRow {
  readonly person: string
  readonly votes: string
}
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
/** The names of frames, as they are saved. */
const names = Schema.Array(Schema.String)
export const namesIn = (text: string): readonly string[] => saved(names, text)

/** Those that count now, the oldest first. */
export function counted(drafts: readonly Draft[], members: readonly OneOfThem[]): readonly Draft[] {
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

export function timerIn(row: TimerRow | null, now: number): Timer | null {
  if (row === null) return null
  const running = row.ends !== null,
    left = row.ends === null ? row.remains : row.ends - now
  if (left < -timerLingers) return null
  return { byName: row.by_name, length: row.length, left: Math.max(0, left), running }
}
export function voteFor(
  row: VoteRow | null,
  ballots: readonly BallotRow[],
): (person: string | undefined) => Vote | null {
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
