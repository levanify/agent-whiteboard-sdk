/** What people do together on an open board. None of it is a change of the board. */
import {
  Ballot,
  SentGather,
  SentHere,
  SentPrivateNote,
  SentReaction,
  TimerStep,
  VoteAsked,
} from '@agent-whiteboard/engine'
import { Effect, type Schema, Stream } from 'effect'
import type { Actor } from '../../rules/people.ts'
import { Meetings } from '../../services/meetings.ts'
import { PrivateNotes } from '../../services/private-notes.ts'
import { Rooms, type Who } from '../../services/rooms.ts'
import { type From, type PageAct, sending } from './ask.ts'

const short = <S extends Schema.ConstraintDecoder<unknown>, R>(sends: S, run: PageAct<S, R>['run']) =>
  sending(sends, run, 32 * 1024)

/** Where somebody is. It comes many times a second, so it does not ask the database, and nor does the next one. */
export const here = short(SentHere, ({ actor, id }, { connection, here }) =>
  Effect.flatMap(Rooms, (rooms) => rooms.here(actor, id, connection, here)),
)
export const react = short(SentReaction, ({ actor, id }, asked) =>
  Effect.flatMap(Rooms, (rooms) => rooms.react(actor, id, asked)),
)

// Each of these asks for access again.
export const gather = short(SentGather, ({ actor, id }, { connection }) =>
  Effect.flatMap(Rooms, (rooms) => rooms.gather(actor, id, connection)),
)
export const timer = short(TimerStep, ({ actor, id }, step) =>
  Effect.flatMap(Meetings, (meetings) => meetings.timer(actor, id, step)),
)
export const startVote = short(VoteAsked, ({ actor, id }, asked) =>
  Effect.flatMap(Meetings, (meetings) => meetings.startVote(actor, id, asked)),
)
export const cast = short(Ballot, ({ actor, id }, ballot) =>
  Effect.flatMap(Meetings, (meetings) => meetings.cast(actor, id, ballot)),
)
export const closeVote = ({ actor, id, part }: From) =>
  Effect.flatMap(Meetings, (meetings) => meetings.closeVote(actor, id, part('vote')))
export const clearVote = ({ actor, id, part }: From) =>
  Effect.flatMap(Meetings, (meetings) => meetings.clearVote(actor, id, part('vote')))
export const startNotes = ({ actor, id }: From) => Effect.flatMap(PrivateNotes, (notes) => notes.start(actor, id))
export const revealNotes = ({ actor, id, part }: From) =>
  Effect.flatMap(PrivateNotes, (notes) => notes.reveal(actor, id, part('round')))
export const writeNote = short(SentPrivateNote, ({ actor, id }, note) =>
  Effect.flatMap(PrivateNotes, (notes) => notes.write(actor, id, note)),
)
export const removeNote = ({ actor, id, part }: From) =>
  Effect.flatMap(PrivateNotes, (notes) => notes.remove(actor, id, part('note')))

/** What an open window hears, and the revision that it has after it. Only a change is one. */
export const line = (who: Who, actor: Actor, board: string, after: number) =>
  Stream.unwrap(Effect.map(Rooms, (rooms) => rooms.join(who, actor, board, after))).pipe(
    Stream.map((said) => ({ said, revision: said.kind === 'changed' ? said.change.revision : undefined })),
  )
/** Ends the lines of a browser whose person has signed out. */
export const signedOut = (session: string) => Effect.flatMap(Rooms, (rooms) => rooms.signedOut(session))
