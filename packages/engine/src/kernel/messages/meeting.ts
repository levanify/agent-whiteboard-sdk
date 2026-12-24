import { z } from 'zod'
import { listOf, record, told } from '../define/ids.ts'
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
  byName: z.string(),
  length: z.number(),
  left: z.number(),
  running: z.boolean(),
})
export type Timer = z.infer<typeof Timer>
/** How long "Time is up" stays before the timer goes away by itself. */
export const timerLingers = 60_000

const asked = {
  id: z.string(),
  byName: z.string(),
  frames: listOf(z.string()),
  /** Votes for each person. */
  each: z.int().positive(),
  /** How many people have voted. */
  voted: z.int().nonnegative(),
}
/** An open vote has no field for totals, so it cannot give them away. `mine` is the ballot of the reader alone. */
export const Vote = z.discriminatedUnion('state', [
  told({ state: z.literal('open'), ...asked, mine: listOf(z.string()) }),
  told({
    state: z.literal('closed'),
    ...asked,
    totals: listOf(told({ frame: z.string(), votes: z.int().nonnegative() })),
  }),
])
export type Vote = z.infer<typeof Vote>

/** Only the notes of the reader have words here. For all others there is no field that could give them away. */
export const PrivateNote = z.discriminatedUnion('whose', [
  told({
    whose: z.literal('mine'),
    id: z.string(),
    byName: z.string(),
    x: z.number(),
    y: z.number(),
    words: z.string(),
  }),
  told({ whose: z.literal('theirs'), id: z.string(), byName: z.string(), x: z.number(), y: z.number() }),
])
export type PrivateNote = z.infer<typeof PrivateNote>
/** From when private notes are turned on until they are revealed. The notes are not on the board before that. */
export const PrivateRound = told({ id: z.string(), byName: z.string(), notes: listOf(PrivateNote) })
export type PrivateRound = z.infer<typeof PrivateRound>
/** All notes of a round go on the board as one change, and this is as many as one change can hold. */
export const mostPrivateNotes = { ofOne: 100, inAll: 1_000, letters: 2_000 } as const

export const Meeting = told({ timer: Timer.nullable(), vote: Vote.nullable(), round: PrivateRound.nullable() })
export type Meeting = z.infer<typeof Meeting>

export const TimerStep = z.discriminatedUnion('do', [
  record({
    do: z.literal('start'),
    seconds: z
      .int()
      .min(1)
      .max(24 * 60 * 60),
  }),
  record({ do: z.literal('pause') }),
  record({ do: z.literal('resume') }),
  record({ do: z.literal('stop') }),
])
export type TimerStep = z.infer<typeof TimerStep>
export const VoteAsked = record({
  frames: z.array(z.string().max(60)).min(1).max(200).readonly(),
  each: z.int().min(1).max(20),
})
export type VoteAsked = z.infer<typeof VoteAsked>
/** The whole ballot each time: a frame that is there twice has two votes. */
export const Ballot = record({ vote: z.string().max(60), votes: z.array(z.string().max(60)).max(20).readonly() })
export type Ballot = z.infer<typeof Ballot>

/** The whole note each time, so the last one sent is right. The ID stays the ID of the note once it is on the board. */
export const SentPrivateNote = record({
  round: z.string().max(60),
  id: z.string().regex(/^b_[A-Za-z0-9]{1,60}$/),
  x: z.number().min(-1e9).max(1e9),
  y: z.number().min(-1e9).max(1e9),
  words: z.string().max(mostPrivateNotes.letters, `A private note holds at most ${mostPrivateNotes.letters} letters`),
})
export type SentPrivateNote = z.infer<typeof SentPrivateNote>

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
