import { byDefault, isRefusal, isUpTo, refuse, SentPrivateNote } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { action, board } from './action.ts'
import type { Parts } from './http.ts'
import { newId } from './rules/tokens.ts'

const privateNote = SentPrivateNote.fields

/** Without what is for the person alone: their ballot until the vote is closed, and the words of any private note. */
async function meetingFor(boards: Parts['boards'], meetings: Parts['meetings'], board: string) {
  const { timer, vote, round } = await meetings.read(board),
    { frames } = (await boards.read(board)).reader
  const labels = new Map<string, string>(Array.from(frames.values(), ({ id, label }) => [id, label])),
    privateNotes = round && { ...round, notes: round.notes.map(({ id, byName, x, y }) => ({ id, byName, x, y })) }
  if (vote === null) return { timer, vote, privateNotes }
  if (vote.state === 'closed') {
    const totals = vote.totals.map((one) => ({ ...one, label: labels.get(one.frame) ?? 'deleted' }))
    return { timer, vote: { ...vote, totals }, privateNotes }
  }
  const { mine: _theirs, ...open } = vote
  return { timer, vote: open, privateNotes }
}

/** The timer, votes and private notes of the people on a board. */
export const meetingActions = [
  action(
    {
      name: 'read_meeting',
      says: 'The shared timer, the vote and the private notes on a board. The totals of a vote are here once it is closed, and not before. Of private notes you learn where they are and whose, never the words. Those are on the board once the notes are revealed.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/meeting',
    },
    { board },
    async ({ boards, meetings }, actor, { board }) => {
      const role = await boards.access(actor, board)
      return isRefusal(role) ? role : meetingFor(boards, meetings, board)
    },
  ),
  action(
    {
      name: 'set_timer',
      says: 'Start, pause, resume or stop the timer that everybody on the board sees. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/timer',
    },
    {
      board,
      do: Schema.Literals(['start', 'pause', 'resume', 'stop']),
      seconds: Schema.optional(
        Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(24 * 60 * 60)).annotate({
          description: 'How long, for start. Five minutes is 300',
        }),
      ),
    },
    async ({ boards, meetings }, actor, { board, seconds, do: what }) => {
      if (what === 'start' && seconds === undefined) return refuse('invalid', 'Say for how many seconds')
      const step = what === 'start' ? { do: what, seconds: seconds ?? 0 } : { do: what }
      return (await meetings.timer(actor, board, step)) ?? meetingFor(boards, meetings, board)
    },
  ),
  action(
    {
      name: 'start_vote',
      says: 'Let people vote with dots on some frames. Only people vote. Nobody sees totals until close_vote. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/vote',
    },
    {
      board,
      frames: Schema.Array(Schema.String.check(isUpTo(60)))
        .check(Schema.isMinLength(1), Schema.isMaxLength(200))
        .annotate({ description: 'The IDs of the frames to vote on, b_...' }),
      each: byDefault(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)), 3).annotate({
        description: 'Votes for each person',
      }),
    },
    async ({ boards, meetings }, actor, { board, frames, each }) =>
      (await meetings.startVote(actor, board, { frames, each })) ?? meetingFor(boards, meetings, board),
  ),
  action(
    {
      name: 'close_vote',
      says: 'End the open vote and get the totals. Everybody on the board sees them too. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/vote/:vote/close',
    },
    { board, vote: Schema.String.check(isUpTo(60)).annotate({ description: 'The ID of the vote, from read_meeting' }) },
    async ({ boards, meetings }, actor, { board, vote }) =>
      (await meetings.closeVote(actor, board, vote)) ?? meetingFor(boards, meetings, board),
  ),
  action(
    {
      name: 'start_private_notes',
      says: 'From now on each person writes new notes for themselves alone. Others see that a note is there and whose, but not the words, until reveal_private_notes. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/private-notes',
    },
    { board },
    async ({ boards, meetings }, actor, { board }) =>
      (await meetings.notes.start(actor, board)) ?? meetingFor(boards, meetings, board),
  ),
  action(
    {
      name: 'write_private_note',
      says: 'Write a note for your person that nobody else can read before the reveal, while private notes are on. Notes that edit_board adds are seen by everybody at once. To change a note you wrote, give its ID again with all of it; you cannot read or change what people wrote. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/private-notes/note',
    },
    {
      board,
      id: Schema.optional(
        privateNote.id.annotate({ description: 'Your own ID for it: b_ and then letters or digits' }),
      ),
      x: privateNote.x.annotate({ description: 'The left edge. A note is 180 wide and 180 high' }),
      y: privateNote.y,
      words: privateNote.words,
    },
    async ({ meetings }, actor, { board, id = newId('b_'), ...note }) => {
      const round = await meetings.notes.idOf(actor, board)
      if (isRefusal(round)) return round
      return (await meetings.notes.write(actor, board, { round, id, ...note })) ?? { id }
    },
  ),
  action(
    {
      name: 'delete_private_note',
      says: 'Delete a private note that you wrote, before the reveal. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/private-notes/note/:note/delete',
      loses: true,
    },
    { board, note: Schema.String.check(isUpTo(100)).annotate({ description: 'The ID of the note' }) },
    async ({ boards, meetings }, actor, { board, note }) =>
      (await meetings.notes.remove(actor, board, note)) ?? meetingFor(boards, meetings, board),
  ),
  action(
    {
      name: 'reveal_private_notes',
      says: 'Put all private notes on the board, where everybody can read them, and end the private notes. It is one change that can be undone. Ask your person first: people may still be writing. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/private-notes/reveal',
    },
    { board },
    async ({ boards, meetings }, actor, { board }) => {
      const round = await meetings.notes.idOf(actor, board)
      if (isRefusal(round)) return round
      return (await meetings.notes.reveal(actor, board, round)) ?? { revision: (await boards.read(board)).revision }
    },
  ),
] as const
