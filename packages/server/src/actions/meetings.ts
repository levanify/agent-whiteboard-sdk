/** The timer, votes and private notes of the people on a board. */
import { byDefault, isUpTo, SentPrivateNote } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { refused } from '../data/refusals.ts'
import { Boards } from '../services/boards.ts'
import { NewId } from '../services/ids.ts'
import { Meetings } from '../services/meetings.ts'
import { PrivateNotes } from '../services/private-notes.ts'
import { act } from './action.ts'
import { board } from './inputs.ts'
import { count, texts } from './shapes.ts'

const privateNote = SentPrivateNote.fields
const vote = { id: Schema.String, byName: Schema.String, frames: texts, each: count, voted: count }
const meeting = Schema.Struct({
  timer: Schema.NullOr(
    Schema.Struct({ byName: Schema.String, length: Schema.Finite, left: Schema.Finite, running: Schema.Boolean }),
  ),
  /** While it is open there is no field that could give away what somebody chose. */
  vote: Schema.NullOr(
    Schema.Union([
      Schema.Struct({ state: Schema.Literal('open'), ...vote }),
      Schema.Struct({
        state: Schema.Literal('closed'),
        ...vote,
        totals: Schema.Array(Schema.Struct({ frame: Schema.String, votes: count, label: Schema.String })),
      }),
    ]),
  ),
  privateNotes: Schema.NullOr(
    Schema.Struct({
      ...{ id: Schema.String, byName: Schema.String },
      notes: Schema.Array(
        Schema.Struct({ id: Schema.String, byName: Schema.String, x: Schema.Finite, y: Schema.Finite }),
      ),
    }),
  ),
})

/** Without what is for the person alone: their ballot until the vote is closed, and the words of any private note. */
const meetingOn = Effect.fnUntraced(function* (board: string) {
  const { timer, vote, round } = (yield* (yield* Meetings).readForAll(board))(),
    { frames } = (yield* (yield* Boards).read(board)).reader
  const labels = new Map<string, string>(Array.from(frames.values(), ({ id, label }) => [id, label])),
    privateNotes = round && { ...round, notes: round.notes.map(({ id, byName, x, y }) => ({ id, byName, x, y })) }
  if (vote === null) return { timer, vote, privateNotes }
  if (vote.state === 'closed') {
    const totals = vote.totals.map((one) => ({ ...one, label: labels.get(one.frame) ?? 'deleted' }))
    return { timer, vote: { ...vote, totals }, privateNotes }
  }
  const { mine: _theirs, ...open } = vote
  return { timer, vote: open, privateNotes }
})

export const meetingActions = [
  act({
    name: 'read_meeting',
    description:
      'The shared timer, the vote and the private notes on a board. The totals of a vote are here once it is closed, and not before. Of private notes you learn where they are and whose, never the words. Those are on the board once the notes are revealed.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/meeting',
    input: { board },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board }, actor) {
      yield* (yield* Boards).access(actor, board)
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'set_timer',
    description: 'Start, pause, resume or stop the timer that everybody on the board sees. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/timer',
    input: {
      board,
      do: Schema.Literals(['start', 'pause', 'resume', 'stop']),
      seconds: Schema.optional(
        Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(24 * 60 * 60)).annotate({
          description: 'How long, for start. Five minutes is 300',
        }),
      ),
    },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board, seconds, do: what }, actor) {
      if (what === 'start' && seconds === undefined) return yield* refused('invalid', 'Say for how many seconds')
      const step = what === 'start' ? { do: what, seconds: seconds ?? 0 } : { do: what }
      yield* (yield* Meetings).timer(actor, board, step)
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'start_vote',
    description:
      'Let people vote with dots on some frames. Only people vote. Nobody sees totals until close_vote. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/vote',
    input: {
      board,
      frames: Schema.Array(Schema.String.check(isUpTo(60)))
        .check(Schema.isMinLength(1), Schema.isMaxLength(200))
        .annotate({ description: 'The IDs of the frames to vote on, b_...' }),
      each: byDefault(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)), 3).annotate({
        description: 'Votes for each person',
      }),
    },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board, frames, each }, actor) {
      yield* (yield* Meetings).startVote(actor, board, { frames, each })
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'close_vote',
    description: 'End the open vote and get the totals. Everybody on the board sees them too. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/vote/:vote/close',
    input: {
      board,
      vote: Schema.String.check(isUpTo(60)).annotate({ description: 'The ID of the vote, from read_meeting' }),
    },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board, vote }, actor) {
      yield* (yield* Meetings).closeVote(actor, board, vote)
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'start_private_notes',
    description:
      'From now on each person writes new notes for themselves alone. Others see that a note is there and whose, but not the words, until reveal_private_notes. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/private-notes',
    input: { board },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board }, actor) {
      yield* (yield* PrivateNotes).start(actor, board)
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'write_private_note',
    description:
      'Write a note for your person that nobody else can read before the reveal, while private notes are on. Notes that edit_board adds are seen by everybody at once. To change a note you wrote, give its ID again with all of it; you cannot read or change what people wrote. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/private-notes/note',
    input: {
      board,
      id: Schema.optional(
        privateNote.id.annotate({ description: 'Your own ID for it: b_ and then letters or digits' }),
      ),
      x: privateNote.x.annotate({ description: 'The left edge. A note is 180 wide and 180 high' }),
      y: privateNote.y,
      words: privateNote.words,
    },
    answer: Schema.Struct({ id: Schema.String }),
    run: Effect.fnUntraced(function* ({ board, id: given, ...note }, actor) {
      const notes = yield* PrivateNotes,
        newId = yield* NewId,
        id = given ?? newId('b_'),
        round = yield* notes.idOf(actor, board)
      yield* notes.write(actor, board, { round, id, ...note })
      return { id }
    }),
  }),
  act({
    name: 'delete_private_note',
    description: 'Delete a private note that you wrote, before the reveal. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/private-notes/note/:note/delete',
    destructive: true,
    input: { board, note: Schema.String.check(isUpTo(100)).annotate({ description: 'The ID of the note' }) },
    answer: meeting,
    run: Effect.fnUntraced(function* ({ board, note }, actor) {
      yield* (yield* PrivateNotes).remove(actor, board, note)
      return yield* meetingOn(board)
    }),
  }),
  act({
    name: 'reveal_private_notes',
    description:
      'Put all private notes on the board, where everybody can read them, and end the private notes. It is one change that can be undone. Ask your person first: people may still be writing. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/private-notes/reveal',
    input: { board },
    answer: Schema.Struct({ revision: count }),
    run: Effect.fnUntraced(function* ({ board }, actor) {
      const notes = yield* PrivateNotes
      yield* notes.reveal(actor, board, yield* notes.idOf(actor, board))
      return { revision: (yield* (yield* Boards).read(board)).revision }
    }),
  }),
] as const
