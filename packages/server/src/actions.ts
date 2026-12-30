import {
  board as boardType,
  commentedOn,
  commentedPlace,
  describeBoard,
  discussionsOn,
  drawnExtent,
  type Frame,
  formulaHint,
  framesOf,
  freshIds,
  groupExtent,
  isRefusal,
  layoutInput,
  mermaidLeftOut,
  mondayOf,
  planLayout,
  templates as ready,
  refuse,
  routes,
  SentPrivateNote,
  scene,
  withoutResult,
} from '@agent-whiteboard/engine'
import { z } from 'zod'
import { type Action, action, after, board, Drawn, page, region } from './action.ts'
import { formats, pages } from './exports.ts'
import type { Parts } from './http.ts'
import { importInto, importKinds, openBoardFile } from './imports.ts'
import { madeBy, touchedBy } from './made.ts'
import { shelfActions } from './shelf-actions.ts'
import { takeFile } from './take-file.ts'
import { togetherActions } from './together-actions.ts'
import { newId } from './tokens.ts'

const revision = z.int().nonnegative()
const frameIds = z.array(z.string()).min(1).max(500)
const title = z.string().trim().min(1).max(200)
const changeId = z
  .string()
  .min(1)
  .max(100)
  .optional()
  .describe(
    'An ID of your own. To try again after a lost reply, send the same request with the same one: it happens once, and you hear what it made. Take a new one for anything else',
  )
const earlier = revision
  .optional()
  .describe('An earlier revision, from board_history or list_versions. Leave it out for the board as it is')
const chosen = z
  .array(z.string())
  .min(1)
  .max(5_000)
  .optional()
  .describe('Only these frames, with all that is in them. Add the IDs of loose lines')
const framesAtOnce = 200
const privateNote = SentPrivateNote.unwrap().shape

/** Without what is for the person alone: their ballot until the vote is closed, and the words of any private note. */
function meetingFor(boards: Parts['boards'], meetings: Parts['meetings'], board: string) {
  const { timer, vote, round } = meetings.read(board),
    { frames } = boards.read(board).reader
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

export const actions: readonly Action[] = [
  action(
    {
      name: 'list_boards',
      kit: { home: 'text' },
      says: 'The boards this person can open, newest change first, with their stars and the folders they are in. With a text, only those that have all its words in their title or somewhere on them; "found" shows where. 200 at a time.',
      reads: true,
      method: 'GET',
      path: '/boards',
    },
    {
      text: z.string().trim().min(1).max(200).optional(),
      folder: z.string().max(60).optional().describe('Only boards in this folder, f_...'),
      starred: z.literal(true).optional().describe('Only boards with a star'),
      after,
    },
    async ({ boards, previews, shelf, origin }, actor, { text, folder, starred, after }) => {
      const hits =
        text === undefined ? undefined : new Map((await previews.search(actor, text)).map((hit) => [hit.id, hit]))
      const kept = boards
        .list(actor)
        .filter(
          (one) =>
            hits?.has(one.id) !== false &&
            (folder === undefined || one.folder === folder) &&
            (starred === undefined || one.starred),
        )
      const { shown, more } = page(kept, after)
      return {
        boards: shown.map((one) => ({ ...one, ...hits?.get(one.id), address: `${origin}/#${one.id}` })),
        ...more,
        folders: shelf.folders(actor),
      }
    },
  ),
  action(
    {
      name: 'create_board',
      kit: {},
      says: 'Make an empty board. Only this person can open it until they share it.',
      reads: false,
      method: 'POST',
      path: '/boards',
    },
    { title },
    ({ boards, origin }, actor, { title }) => {
      const made = boards.create(actor, title)
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'read_object',
      kit: {},
      says: 'Read a shared board frame or connector by stable ID. Private drafts are unavailable.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/objects/:object',
    },
    { board, object: z.string().min(1).max(128) },
    ({ boards }, actor, { board, object }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const seen = boards.version(board, undefined)
      if (isRefusal(seen)) return seen
      const { frames, connectors } = describeBoard(seen.reader, { ids: [object] })
      const item = [...frames, ...connectors].find((one) => one.id === object)
      return item ? { board, revision: seen.revision, item } : refuse('not_there', 'No shared object at this ID')
    },
  ),
  action(
    {
      name: 'read_board',
      kit: {},
      says: 'What is on a board, as data: frames, connectors and comments with their IDs and places on the board. A table cell with a formula has the formula and its value, or its fault. Read a large board in parts: by region, by ID or by a text to look for. Pass the revision on to edit_board. To see it as a picture use look_at_board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board',
    },
    {
      board,
      region: region.optional(),
      ids: z
        .array(z.string())
        .max(500)
        .optional()
        .describe('Only these frames and connectors. A pen stroke asked for by its ID comes with its points'),
      text: z.string().min(1).max(200).optional(),
      tag: z.string().min(1).max(40).optional().describe('Only frames with this tag'),
      after: after.describe('How many frames to skip: "next" of the reply before'),
      version: earlier,
    },
    ({ boards }, actor, { board, after, region, ids, text, tag, version }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const seen = boards.version(board, version)
      if (isRefusal(seen)) return seen
      const { reader, revision } = seen
      const found = describeBoard(reader, {
        ...(region === undefined ? {} : { region }),
        ...(ids === undefined ? {} : { ids }),
        ...(text === undefined ? {} : { text }),
        ...(tag === undefined ? {} : { tag }),
      })
      const frames = found.frames.slice(after, after + framesAtOnce),
        shown = new Set<string>(frames.map((frame) => frame.id)),
        isWhole = frames.length === found.frames.length,
        connectors = isWhole
          ? found.connectors
          : found.connectors.filter((edge) => {
              const ends = framesOf(edge)
              return ends.length === 0 ? after === 0 : ends.some((id) => shown.has(id))
            })
      for (const { id } of connectors) shown.add(id)
      return {
        title: boards.about(board).title,
        yourRole: role,
        mayEdit: actor.mayEdit && (role === 'editor' || role === 'owner'),
        revision,
        people: boards.members(board).map(({ id, name }) => ({ id, name })),
        frames,
        ...(found.tags === undefined ? {} : { tags: found.tags }),
        ...(found.theme === undefined ? {} : { theme: found.theme }),
        ...(found.background === undefined ? {} : { background: found.background }),
        connectors,
        comments: isWhole
          ? found.comments
          : found.comments.filter((comment) => {
              const on = commentedOn(comment)
              return on === undefined ? after === 0 : shown.has(on)
            }),
        ...(after + framesAtOnce < found.frames.length
          ? { next: after + framesAtOnce, frameCount: found.frames.length }
          : {}),
      }
    },
  ),
  action(
    {
      name: 'list_comments',
      kit: {},
      says: 'The comments on a board with their replies and reactions, the oldest first: only the open ones, unless you ask for others. "on" says in words what each is on, "at" is that place for addComment, and x and y are where it is on the board now. Answer with replyToComment, reactToComment or resolveComment in edit_board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/comments',
    },
    { board, which: z.enum(['open', 'resolved', 'all']).default('open') },
    ({ boards }, actor, { board, which }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = boards.read(board)
      return {
        revision,
        comments: discussionsOn(reader)
          .filter(({ comment }) => which === 'all' || comment.open === (which === 'open'))
          .toSorted((a, b) => (a.comment.when < b.comment.when ? -1 : a.comment.when > b.comment.when ? 1 : 0))
          .map(({ comment, x, y }) => ({ ...comment, on: commentedPlace(reader, comment), x, y })),
      }
    },
  ),
  action(
    {
      name: 'list_edits',
      kit: {},
      says: 'Every edit that edit_board takes, with what it does and an example. Give names, such as ["addFrame", "connectFrames"], to get their exact input as JSON Schema.',
      reads: true,
      method: 'GET',
      path: '/edits',
    },
    { names: z.array(z.string()).max(40).optional() },
    (_parts, _actor, { names }) => {
      const unknown = (names ?? []).filter((name) => boardType.edits.every((edit) => edit.name !== name))
      if (unknown.length > 0 && unknown.length === names?.length)
        return refuse('not_there', `There is no edit ${unknown.join(' or ')}. Call this without names to see them all`)
      return {
        edits: boardType.edits
          .filter((edit) => names === undefined || names.includes(edit.name))
          .map((edit) => ({
            edit: edit.name,
            says: edit.says,
            example: { edit: edit.name, ...(edit.example as object) },
            ...(names === undefined
              ? {}
              : { input: z.toJSONSchema(edit.input, { io: 'input', unrepresentable: 'any' }) }),
          })),
        ...(unknown.length === 0 ? {} : { unknown }),
      }
    },
  ),
  action(
    {
      name: 'edit_board',
      kit: {},
      says: 'Change a board with a batch of edits, which happens completely or not at all. Each edit is an object with its name in edit and its input beside it, as list_edits shows: {"edit": "moveFrame", "id": "b_1", "x": 80, "y": 40}. They run in order, so a later one can use what an earlier one made. The reply has the new revision and the IDs that were made. If a table you changed has formulas without a result, noResult names them. If a Mermaid text had something a board has no place for, leftOut says what: tell the person.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/edits',
    },
    {
      board,
      revision: revision.describe('From read_board, create_board or your last edit_board'),
      edits: z
        .array(z.looseObject({ edit: z.string().max(60) }))
        .min(1)
        .max(1_000),
      says: z.string().trim().min(1).max(300).describe('What you did, in a few words. People see it in the history'),
      changeId,
    },
    ({ boards }, actor, { board, revision, edits, says, changeId }) => {
      const may = boards.access(actor, board, 'commenter')
      if (isRefusal(may)) return may
      const change = boards.edit(actor, board, { changeId: changeId ?? newId(''), says, edits, baseRevision: revision })
      if (isRefusal(change)) return change
      const { reader } = boards.read(board),
        noResult = withoutResult([...touchedBy(change)].flatMap((id) => reader.frames.get(id as Frame['id']) ?? [])),
        leftOut = edits.flatMap(({ edit, source }) =>
          (edit === 'importDiagram' || edit === 'importFlow') && typeof source === 'string'
            ? (mermaidLeftOut(source) ?? [])
            : [],
        )
      return {
        revision: change.revision,
        change: change.id,
        made: madeBy(change, reader),
        ...(noResult.length === 0 ? {} : { noResult: noResult.slice(0, 20), hint: formulaHint }),
        ...(leftOut.length === 0 ? {} : { leftOut }),
      }
    },
  ),
  action(
    {
      name: 'undo_change',
      kit: {},
      says: 'Take back one change that this person or their agents made. Give the change ID from edit_board or board_history. It is refused if somebody has built on it since.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/undo',
    },
    { board, change: z.string().describe('The ID of a change, h_...'), changeId },
    ({ boards }, actor, { board, change, changeId }) => {
      const undone = boards.undo(actor, board, { undoes: change, connection: 'agent', changeId: changeId ?? newId('') })
      return isRefusal(undone) ? undone : { revision: undone.revision, change: undone.id }
    },
  ),
  action(
    {
      name: 'board_history',
      kit: {},
      says: 'Who changed what, newest first.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/history',
    },
    {
      board,
      before: revision.optional().describe('Only changes before this revision'),
      author: z
        .object({ by: z.string().max(60), byName: z.string().max(400) })
        .optional()
        .describe(
          'Only changes of one author: "by" and "byName" of a change. An agent is another author than its person',
        ),
    },
    ({ boards }, actor, { board, before, author }) => {
      const role = boards.access(actor, board)
      return isRefusal(role) ? role : { changes: boards.history(board, { before, author }) }
    },
  ),
  action(
    {
      name: 'rename_board',
      says: 'Give the board another name.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/title',
    },
    { board, title },
    ({ boards }, actor, { board, title }) => boards.rename(actor, board, title) ?? { board, title },
  ),
  action(
    {
      name: 'duplicate_board',
      says: 'Make a new board from this one, or from an earlier version of it. Only this person can open the new board until they share it. Comments are not copied.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/duplicate',
    },
    {
      board,
      title,
      version: revision.optional().describe('The revision to copy. Leave it out for the board as it is'),
    },
    ({ boards, origin }, actor, { board, title, version }) => {
      const made = boards.duplicate(actor, board, title, version)
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'list_versions',
      kit: {},
      says: 'The named versions of a board, newest first, and the revision it is at now. Every other revision in board_history can be looked at and restored too.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/versions',
    },
    { board },
    ({ boards, versions }, actor, { board }) => {
      const role = boards.access(actor, board)
      return isRefusal(role) ? role : { revision: boards.read(board).revision, versions: versions.list(board) }
    },
  ),
  action(
    {
      name: 'name_version',
      says: 'Name a moment of the board so that people find it again, such as before a large change. An empty name takes the name away.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/versions',
    },
    {
      board,
      name: z.string().trim().max(120),
      version: revision.optional().describe('The revision to name. Leave it out for the board as it is'),
    },
    ({ boards, versions }, actor, { board, name, version }) => {
      const may = boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const at = version ?? boards.read(board).revision
      return versions.name(actor, board, at, name) ?? { version: at, name }
    },
  ),
  action(
    {
      name: 'compare_versions',
      kit: {},
      says: 'What changed between two revisions of a board, in plain words.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/differences',
    },
    { board, from: revision, to: revision.optional().describe('Leave it out to compare with the board as it is') },
    ({ boards, versions }, actor, { board, from, to }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const until = to ?? boards.read(board).revision,
        found = versions.differences(board, from, until)
      if (isRefusal(found)) return found
      const shown = found.slice(0, framesAtOnce)
      return {
        from,
        to: until,
        count: found.length,
        changes: shown.map(({ id, kind, says }) => ({ id, kind, says })),
      }
    },
  ),
  action(
    {
      name: 'restore_version',
      says: 'Put the frames and connectors back as they were at an earlier revision. It is one new change that undo_change takes back, and the history stays. It also takes away what others did since: compare_versions shows what.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/restore',
    },
    {
      board,
      version: revision.describe('The revision to go back to'),
      revision: revision.describe('The newest revision you have seen. The restore is refused if there is a newer one'),
      changeId,
    },
    ({ boards }, actor, { board, version, revision, changeId }) => {
      const change = boards.restore(actor, board, {
        revision: version,
        latest: revision,
        changeId: changeId ?? newId(''),
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id }
    },
  ),
  action(
    {
      name: 'read_meeting',
      says: 'The shared timer, the vote and the private notes on a board. The totals of a vote are here once it is closed, and not before. Of private notes you learn where they are and whose, never the words. Those are on the board once the notes are revealed.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/meeting',
    },
    { board },
    ({ boards, meetings }, actor, { board }) => {
      const role = boards.access(actor, board)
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
      do: z.enum(['start', 'pause', 'resume', 'stop']),
      seconds: z
        .int()
        .min(1)
        .max(24 * 60 * 60)
        .optional()
        .describe('How long, for start. Five minutes is 300'),
    },
    ({ boards, meetings }, actor, { board, seconds, do: what }) => {
      if (what === 'start' && seconds === undefined) return refuse('invalid', 'Say for how many seconds')
      const step = what === 'start' ? { do: what, seconds: seconds ?? 0 } : { do: what }
      return meetings.timer(actor, board, step) ?? meetingFor(boards, meetings, board)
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
      frames: z.array(z.string().max(60)).min(1).max(200).describe('The IDs of the frames to vote on, b_...'),
      each: z.int().min(1).max(20).default(3).describe('Votes for each person'),
    },
    ({ boards, meetings }, actor, { board, frames, each }) =>
      meetings.startVote(actor, board, { frames, each }) ?? meetingFor(boards, meetings, board),
  ),
  action(
    {
      name: 'close_vote',
      says: 'End the open vote and get the totals. Everybody on the board sees them too. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/vote/:vote/close',
    },
    { board, vote: z.string().max(60).describe('The ID of the vote, from read_meeting') },
    ({ boards, meetings }, actor, { board, vote }) =>
      meetings.closeVote(actor, board, vote) ?? meetingFor(boards, meetings, board),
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
    ({ boards, meetings }, actor, { board }) =>
      meetings.notes.start(actor, board) ?? meetingFor(boards, meetings, board),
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
      id: privateNote.id.optional().describe('Your own ID for it: b_ and then letters or digits'),
      x: privateNote.x.describe('The left edge. A note is 180 wide and 180 high'),
      y: privateNote.y,
      words: privateNote.words,
    },
    ({ meetings }, actor, { board, id = newId('b_'), ...note }) => {
      const round = meetings.notes.idOf(actor, board)
      if (isRefusal(round)) return round
      return meetings.notes.write(actor, board, { round, id, ...note }) ?? { id }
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
    { board, note: z.string().max(100).describe('The ID of the note') },
    ({ boards, meetings }, actor, { board, note }) =>
      meetings.notes.remove(actor, board, note) ?? meetingFor(boards, meetings, board),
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
    ({ boards, meetings }, actor, { board }) => {
      const round = meetings.notes.idOf(actor, board)
      if (isRefusal(round)) return round
      return meetings.notes.reveal(actor, board, round) ?? { revision: boards.read(board).revision }
    },
  ),
  action(
    {
      name: 'export_svg',
      says: 'The board, some of its frames or one region of it, as SVG text. Of a cropped picture it has only the part that shows. "leftOut" says what is not in it or looks different.',
      reads: true,
      isTool: false,
      method: 'GET',
      path: '/boards/:board/svg',
    },
    { board, region: region.optional(), ids: chosen },
    async (parts, actor, { board, region, ids }) => {
      const file = await takeFile(parts, actor, board, { format: 'svg', region, ids })
      return isRefusal(file) ? file : { svg: new TextDecoder().decode(file.bytes), leftOut: file.leftOut }
    },
  ),
  action(
    {
      name: 'look_at_board',
      kit: {},
      says: 'See the board as people see it: a PNG picture of all of it, of one region or of some frames with what is around them. Look before you change much, and again after. size is the most pixels on the longer side, 2400 at most. The text beside it has the region and the scale: a point in the picture is at region.x + x / scale, region.y + y / scale on the board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/picture',
      gives: 'image/png',
    },
    {
      board,
      region: region.optional(),
      ids: frameIds.optional().describe('Show these frames. Give ids or region, not both'),
      size: z
        .int()
        .min(100)
        .max(2400)
        .default(1400)
        .describe('The most pixels on the longer side. For small text ask for a smaller region instead'),
      version: earlier,
    },
    async ({ boards, looks }, actor, { board, region, ids, size, version }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      if (region !== undefined && ids !== undefined) return refuse('invalid', 'Give ids or a region, not both')
      const taken = boards.atItsTurn(actor, board, version)
      const picture = await looks.picture(actor.person.id, { board: taken.board, region, ids, size })
      return isRefusal(picture) ? picture : new Drawn(picture, { revision: taken.revision })
    },
  ),
  action(
    {
      name: 'check_board',
      kit: {},
      says: 'Find what is wrong with how a board looks: frames that overlap, stick out of their parent or lie far from the rest, labels that do not fit or are hard to read, connectors that run through frames or lie on each other, formulas without a result, and as a hint pictures and charts without a description and sections without a title, which only their maker can put right. A finding can have a fix: edits for edit_board. Send those of all findings in one batch.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/check',
    },
    {
      board,
      region: region.optional(),
      ids: frameIds.optional().describe('Only findings about these frames'),
    },
    async ({ boards, looks }, actor, { board, region, ids }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const taken = boards.atItsTurn(actor, board)
      const found = await looks.check(actor.person.id, { board: taken.board, region, ids })
      return isRefusal(found) ? found : { revision: taken.revision, ...found }
    },
  ),
  action(
    {
      name: 'plan_layout',
      kit: {},
      says: 'Where a layoutFrames edit would put frames, without changing the board: their new places on the board, the swimlanes that would get larger, the names that would come above groups and the connectors that would change. It takes what the edit takes. When you like it, send that edit with edit_board.',
      reads: true,
      method: 'POST',
      path: '/boards/:board/layout-plan',
    },
    { board, ...layoutInput.unwrap().shape },
    ({ boards }, actor, { board, ...asked }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = boards.read(board),
        plan = planLayout(reader, asked, boards.members(board))
      return isRefusal(plan) ? plan : { revision, ...plan }
    },
  ),
  action(
    {
      name: 'export_file',
      says: 'A file of the board for people: a PDF, a PowerPoint file (pptx) with shapes that can be edited, an SVG, a JPEG picture, one table as CSV with the results of its formulas, all texts as CSV (texts: a line for each, with its kind, section, tags and author), or a board file for open_board_file. SVG, CSV and board files come as "text", the others as base64 in "data". All of them can be long. "leftOut" says what is not in the file or looks different: tell the person. A board file also has the hidden parts of cropped pictures.',
      reads: true,
      method: 'POST',
      path: '/boards/:board/file',
    },
    {
      board,
      format: z.enum(formats),
      ids: chosen,
      region: region.optional(),
      pages: z
        .enum(pages)
        .default('one')
        .describe('One page or slide for all, or one for each frame that is not in another. For pdf and pptx'),
      clear: z.boolean().optional().describe('True leaves the background of the board out of an svg'),
    },
    async (parts, actor, { board, ...asked }) => {
      const file = await takeFile(parts, actor, board, asked)
      if (isRefusal(file)) return file
      const { name, type, bytes, leftOut } = file
      const isText = /^text\/|json$|svg/.test(type),
        content = Buffer.from(bytes)
      return {
        name,
        type,
        ...(isText ? { text: content.toString('utf8').replace(/^\ufeff/, '') } : { data: content.toString('base64') }),
        leftOut,
      }
    },
  ),
  action(
    {
      name: 'read_picture',
      kit: {},
      says: 'The original file of a picture on the board, in base64 as "data", with its size in dots, its description and the part that shows if it is cropped. It can have up to 2 MB, so ask for it only when you need the file itself. To see a picture use look_at_board with its ID, which is much shorter.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/frames/:frame/picture',
    },
    { board, frame: z.string().describe('The ID of the frame that has the picture') },
    ({ boards }, actor, { board, frame }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = boards.read(board),
        found = [...reader.frames.values()].find(({ id }) => id === frame)
      if (found === undefined) return refuse('deleted', `This board has no frame ${frame}`)
      if (found.artwork?.kind !== 'picture')
        return refuse('invalid', 'This frame has no picture. read_board shows which ones have')
      const { kind: _kind, corner: _corner, border: _border, ...picture } = found.artwork
      return { revision, ...picture }
    },
  ),
  action(
    {
      name: 'open_board_file',
      says: 'Make a new board from a board file. Only this person can open it until they share it.',
      reads: false,
      method: 'POST',
      path: '/board-files',
    },
    {
      file: z.string().min(1).describe('The "text" that export_file gave'),
      title: title.optional().describe('Its name. Without one, the new board has the name in the file'),
    },
    ({ boards, origin }, actor, { file, title }) => {
      const made = openBoardFile(boards, actor, file, { title })
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'import_file',
      says: 'Put an Excalidraw drawing, a table, or a Word, Excel or PowerPoint file on a board, as one change that people can undo. Slides become sections with shapes, text, pictures and lines that can be edited, a sheet becomes a table, and a document becomes texts, tables and pictures. "leftOut" says what could not be carried over: tell the person. Not for a PDF: draw its pages as pictures and use upload_picture.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/imports',
    },
    {
      board,
      kind: z
        .enum(importKinds)
        .describe(
          'table is CSV, or cells with tabs between them. Its first line has the headings. office is a .docx, .xlsx or .pptx file of at most 8 MB',
        ),
      source: z.string().min(1).describe('The text of the file. For office: the file as base64'),
      slides: z
        .array(z.int().positive())
        .min(1)
        .max(200)
        .optional()
        .describe('Of a presentation: which slides, from 1. Without it: all that are not hidden'),
      sheet: z.string().max(200).optional().describe('Of a workbook: the name of the sheet. Without it: the first'),
      range: z
        .string()
        .max(40)
        .optional()
        .describe('Of a sheet: cells such as A1:D20. Without it: all that have something in them'),
      label: z.string().max(200).optional().describe('What to call a table'),
      formulas: z
        .boolean()
        .optional()
        .describe('Of a table: true keeps cells such as =A2*2 as formulas. Without it they come in as text'),
      x: z.number().optional().describe('Where its left edge goes. Without x and y it goes to the right of everything'),
      y: z.number().optional(),
      changeId,
    },
    (parts, actor, { board, ...asked }) => importInto(parts, actor, board, asked),
  ),
  action(
    {
      name: 'upload_picture',
      kit: {},
      says: 'Keep a PNG, JPEG, GIF or BMP picture of at most 2 MB for 15 minutes. Use the upload ID in an insertPicture or replacePicture edit.',
      reads: false,
      method: 'POST',
      path: '/uploads',
    },
    { data: z.base64().max(2_900_000).describe('The picture as base64') },
    ({ uploads }, actor, { data }) => uploads.add(actor.person.id, new Uint8Array(Buffer.from(data, 'base64'))),
  ),
  action(
    {
      name: 'remove_hidden_part',
      says: 'Take the part that a crop hides off the board, as one change that can be undone. The picture looks the same, only a moving one stands still. The hidden part stays in the history of the board, and in copies, templates and board files made before. Tell the person.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/hidden-parts/remove',
    },
    {
      board,
      revision: revision.describe('From read_board, create_board or your last change'),
      frame: z.string().describe('The cropped picture, b_...'),
      changeId,
    },
    async ({ boards, looks, uploads }, actor, { board, revision, frame, changeId }) => {
      const may = boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const cut = await looks.cut(actor.person.id, { board: boards.atItsTurn(actor, board).board, frame })
      if (isRefusal(cut)) return cut
      const kept = uploads.add(actor.person.id, cut.bytes)
      if (isRefusal(kept)) return kept
      const change = boards.edit(actor, board, {
        changeId: changeId ?? newId(''),
        says: 'Remove the hidden part of a picture',
        edits: [{ edit: 'replacePicture', id: frame, upload: kept.upload, alt: cut.alt }],
        baseRevision: revision,
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id }
    },
  ),
  action(
    {
      name: 'list_templates',
      says: 'Layouts to start from, such as a kanban board or a flowchart, and the ones this person has kept. Put one on a board with insert_template.',
      reads: true,
      method: 'GET',
      path: '/templates',
    },
    {},
    ({ templates }, actor) => ({
      ready: ready.map(({ id, title, says }) => ({ template: id, title, says })),
      kept: templates.list(actor).map(({ id, title, created }) => ({ template: id, title, created })),
    }),
  ),
  action(
    {
      name: 'insert_template',
      says: 'Put a template on a board as one change. The reply has the new revision and the IDs that were made. Read them with read_board, then change the example texts.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/templates',
    },
    {
      board,
      revision: revision.describe('From read_board, create_board or your last change'),
      template: z.string().describe('From list_templates'),
      at: z
        .object({ x: z.number(), y: z.number() })
        .optional()
        .describe('Its top left corner, in board units. Left out, it goes to the right of all that is there'),
      changeId,
    },
    ({ boards, templates }, actor, { board, revision, template, at, changeId }) => {
      const may = boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const known = ready.find(({ id }) => id === template),
        content = known === undefined ? templates.content(actor, template) : known.content(mondayOf(new Date()))
      if (isRefusal(content)) return content
      const group = freshIds(content, () => newId(''))
      if (isRefusal(group)) return group
      const { reader } = boards.read(board),
        lines = routes(reader),
        taken = drawnExtent(scene(reader), isRefusal(lines) ? [] : lines),
        own = groupExtent(group),
        beside = (all: NonNullable<typeof taken>) => ({
          x: Math.ceil(all.x + all.width + 80 - (own?.x ?? 0)),
          y: all.y - (own?.y ?? 0),
        }),
        place = at ?? (taken === undefined ? { x: 0, y: 0 } : beside(taken))
      const change = boards.edit(actor, board, {
        changeId: changeId ?? newId(''),
        says: `Add ${known?.title ?? 'a template'}`,
        edits: [{ edit: 'insertFrames', ...group, ...place }],
        baseRevision: revision,
        asked: { template, at },
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id, made: madeBy(change, reader) }
    },
  ),
  action(
    {
      name: 'save_template',
      says: 'Keep frames of a board, with all that is in them and the connectors on them, to use again on any board. Only this person sees them.',
      reads: false,
      method: 'POST',
      path: '/templates',
    },
    {
      board,
      frames: z
        .array(z.string())
        .min(1)
        .max(1_000)
        .describe('IDs of frames, b_..., and of connectors attached to none, e_...'),
      title,
    },
    ({ templates }, actor, { board, frames, title }) => {
      const kept = templates.save(actor, board, frames, title)
      return isRefusal(kept) ? kept : { template: kept }
    },
  ),
  action(
    {
      name: 'delete_template',
      says: 'Delete a template that this person has kept. Boards made from it stay as they are.',
      reads: false,
      method: 'POST',
      path: '/templates/:template/delete',
      loses: true,
    },
    { template: z.string().describe('From list_templates, t_...') },
    ({ templates }, actor, { template }) => templates.delete(actor, template) ?? {},
  ),
  ...togetherActions,
  ...shelfActions,
]
