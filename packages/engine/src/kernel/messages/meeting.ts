import { Schema } from 'effect'
import { isUpTo } from '../define/formats.ts'
import { listOf, record, told } from '../define/ids.ts'
import { oneBy } from '../define/one-by.ts'
import { type Refusal, refuse } from '../define/refusal.ts'
import type { Role } from '../define/role.ts'

/**
 * Who may do what in a meeting. Editors run the timer and the votes, and ask others to look.
 * Commenters and up vote. A viewer watches. An agent never votes: a vote is what a person thinks.
 * Editors turn private notes on, write them and reveal them, as they are the ones who may put notes on the board.
 */
export const meetingNeeds = { run: 'editor', vote: 'commenter', write: 'editor' } as const satisfies Readonly<
  Record<string, Role>
>

/** `left` is what is left when this is sent, so the clock of the reader does not matter. */
export const Timer = told({
  byName: Schema.String,
  length: Schema.Finite,
  left: Schema.Finite,
  running: Schema.Boolean,
})
export type Timer = typeof Timer.Type
/** How long "Time is up" stays before the timer goes away by itself. */
export const timerLingers = 60_000

const asked = {
  id: Schema.String,
  byName: Schema.String,
  frames: listOf(Schema.String),
  /** Votes for each person. */
  each: Schema.Int.check(Schema.isGreaterThan(0)),
  /** How many people have voted. */
  voted: Schema.Natural,
}
/** An open vote has no field for totals, so it cannot give them away. `mine` is the ballot of the reader alone. */
export const Vote = oneBy('state', [
  told({ state: Schema.Literal('open'), ...asked, mine: listOf(Schema.String) }),
  told({
    state: Schema.Literal('closed'),
    ...asked,
    totals: listOf(told({ frame: Schema.String, votes: Schema.Natural })),
  }),
])
export type Vote = typeof Vote.Type

/** Only the notes of the reader have words here. For all others there is no field that could give them away. */
export const PrivateNote = oneBy('whose', [
  told({
    whose: Schema.Literal('mine'),
    id: Schema.String,
    byName: Schema.String,
    x: Schema.Finite,
    y: Schema.Finite,
    words: Schema.String,
  }),
  told({
    whose: Schema.Literal('theirs'),
    id: Schema.String,
    byName: Schema.String,
    x: Schema.Finite,
    y: Schema.Finite,
  }),
])
export type PrivateNote = typeof PrivateNote.Type
/** From when private notes are turned on until they are revealed. The notes are not on the board before that. */
export const PrivateRound = told({ id: Schema.String, byName: Schema.String, notes: listOf(PrivateNote) })
export type PrivateRound = typeof PrivateRound.Type
/** All notes of a round go on the board as one change, and this is as many as one change can hold. */
export const mostPrivateNotes = { ofOne: 100, inAll: 1_000, letters: 2_000 } as const

export const Meeting = told({
  timer: Schema.NullOr(Timer),
  vote: Schema.NullOr(Vote),
  round: Schema.NullOr(PrivateRound),
})
export type Meeting = typeof Meeting.Type

export const TimerStep = oneBy('do', [
  record({
    do: Schema.Literal('start'),
    seconds: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(24 * 60 * 60)),
  }),
  record({ do: Schema.Literal('pause') }),
  record({ do: Schema.Literal('resume') }),
  record({ do: Schema.Literal('stop') }),
])
export type TimerStep = typeof TimerStep.Type
export const VoteAsked = record({
  frames: Schema.Array(Schema.String.check(isUpTo(60)))
    .check(Schema.isMinLength(1), Schema.isMaxLength(200))
    .annotate({ readOnly: true }),
  each: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)),
})
export type VoteAsked = typeof VoteAsked.Type
/** The whole ballot each time: a frame that is there twice has two votes. */
export const Ballot = record({
  vote: Schema.String.check(isUpTo(60)),
  votes: Schema.Array(Schema.String.check(isUpTo(60)))
    .check(Schema.isMaxLength(20))
    .annotate({ readOnly: true }),
})
export type Ballot = typeof Ballot.Type

/** The whole note each time, so the last one sent is right. The ID stays the ID of the note once it is on the board. */
export const SentPrivateNote = record({
  round: Schema.String.check(isUpTo(60)),
  id: Schema.String.check(Schema.isPattern(/^b_[A-Za-z0-9]{1,60}$/)),
  x: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(-1e9), Schema.isLessThanOrEqualTo(1e9)),
  y: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(-1e9), Schema.isLessThanOrEqualTo(1e9)),
  words: Schema.String.check(
    isUpTo(mostPrivateNotes.letters, {
      message: `A private note holds at most ${mostPrivateNotes.letters} letters`,
    }),
  ),
})
export type SentPrivateNote = typeof SentPrivateNote.Type

export function wrongBallot(frames: readonly string[], each: number, votes: readonly string[]): Refusal | undefined {
  if (votes.length > each) return refuse('invalid', `You have ${each} ${each === 1 ? 'vote' : 'votes'}`)
  if (votes.some((frame) => !frames.includes(frame))) return refuse('invalid', 'This frame is not part of the vote')
  return undefined
}
/** Most votes first. */
export const tally = (frames: readonly string[], ballots: readonly (readonly string[])[]) =>
  frames
    .map((frame) => ({ frame, votes: ballots.flat().filter((one) => one === frame).length }))
    .sort((a, b) => b.votes - a.votes)
