import {
  board as boardType,
  byDefault,
  commentedOn,
  commentedPlace,
  describeBoard,
  discussionsOn,
  type Frame,
  formulaHint,
  framesOf,
  isRefusal,
  isUpTo,
  jsonSchema,
  loosely,
  mermaidLeftOut,
  refuse,
  trimmed,
  withoutResult,
} from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { action, after, board, changeId, earlier, framesAtOnce, page, region, revision, title } from './action.ts'
import { madeBy, touchedBy } from './made.ts'
import { newId } from './rules/tokens.ts'

/** What an agent reads and changes on a board. */
export const boardActions = [
  action(
    {
      name: 'list_boards',
      kit: { home: { search: 'text' } },
      says: 'The boards this person can open, newest change first, with their stars and the folders they are in. With a text, only those that have all its words in their title or somewhere on them; "found" shows where. 200 at a time.',
      reads: true,
      method: 'GET',
      path: '/boards',
    },
    {
      text: Schema.optional(trimmed.check(Schema.isMinCodePoints(1), isUpTo(200))),
      folder: Schema.optional(
        Schema.String.check(isUpTo(60)).annotate({ description: 'Only boards in this folder, f_...' }),
      ),
      starred: Schema.optional(Schema.Literal(true).annotate({ description: 'Only boards with a star' })),
      after,
    },
    async ({ boards, previews, shelf, origin }, actor, { text, folder, starred, after }) => {
      const hits =
        text === undefined ? undefined : new Map((await previews.search(actor, text)).map((hit) => [hit.id, hit]))
      const kept = (await boards.list(actor)).filter(
        (one) =>
          hits?.has(one.id) !== false &&
          (folder === undefined || one.folder === folder) &&
          (starred === undefined || one.starred),
      )
      const { shown, more } = page(kept, after)
      return {
        boards: shown.map((one) => ({ ...one, ...hits?.get(one.id), address: `${origin}/#${one.id}` })),
        ...more,
        folders: await shelf.folders(actor),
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
    async ({ boards, origin }, actor, { title }) => {
      const made = await boards.create(actor, title)
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'read_object',
      kit: { reference: ['board', 'object'] },
      says: 'Read a shared board frame or connector by stable ID. Private drafts are unavailable.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/objects/:object',
    },
    { board, object: Schema.String.check(Schema.isMinCodePoints(1), isUpTo(128)) },
    async ({ boards }, actor, { board, object }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const seen = await boards.version(board, undefined)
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
      opensPanel: true,
      says: 'What is on a board, as data: frames, connectors and comments with their IDs and places on the board. A table cell with a formula has the formula and its value, or its fault. Read a large board in parts: by region, by ID or by a text to look for. Pass the revision on to edit_board. To see it as a picture use look_at_board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board',
    },
    {
      board,
      region: Schema.optional(region),
      ids: Schema.optional(
        Schema.Array(Schema.String).check(Schema.isMaxLength(500)).annotate({
          description: 'Only these frames and connectors. A pen stroke asked for by its ID comes with its points',
        }),
      ),
      text: Schema.optional(Schema.String.check(Schema.isMinCodePoints(1), isUpTo(200))),
      tag: Schema.optional(
        Schema.String.check(Schema.isMinCodePoints(1), isUpTo(40)).annotate({
          description: 'Only frames with this tag',
        }),
      ),
      after: after.annotate({ description: 'How many frames to skip: "next" of the reply before' }),
      version: earlier,
    },
    async ({ boards }, actor, { board, after, region, ids, text, tag, version }) => {
      const about = await boards.about(board),
        role = boards.roleIn(about, actor, board)
      if (isRefusal(role)) return role
      const seen = await boards.version(board, version)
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
        title: about?.title ?? '',
        yourRole: role,
        mayEdit: actor.mayEdit && (role === 'editor' || role === 'owner'),
        revision,
        people: boards.crowd.known(board, about?.shares ?? []).map(({ id, name }) => ({ id, name })),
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
    { board, which: byDefault(Schema.Literals(['open', 'resolved', 'all']), 'open') },
    async ({ boards }, actor, { board, which }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = await boards.read(board)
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
    { names: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(40))) },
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
            ...(names === undefined ? {} : { input: jsonSchema(edit.input, 'input') }),
          })),
        ...(unknown.length === 0 ? {} : { unknown }),
      }
    },
  ),
  action(
    {
      name: 'edit_board',
      kit: { retry: 'key' },
      says: 'Change a board with a batch of edits, which happens completely or not at all. Each edit is an object with its name in edit and its input beside it, as list_edits shows: {"edit": "moveFrame", "id": "b_1", "x": 80, "y": 40}. They run in order, so a later one can use what an earlier one made. The reply has the new revision and the IDs that were made. If a table you changed has formulas without a result, noResult names them. If a Mermaid text had something a board has no place for, leftOut says what: tell the person.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/edits',
    },
    {
      board,
      revision: revision.annotate({ description: 'From read_board, create_board or your last edit_board' }),
      edits: Schema.Array(loosely({ edit: Schema.String.check(isUpTo(60)) })).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1_000),
      ),
      says: trimmed
        .check(Schema.isMinCodePoints(1), isUpTo(300))
        .annotate({ description: 'What you did, in a few words. People see it in the history' }),
      changeId,
    },
    async ({ boards }, actor, { board, revision, edits, says, changeId }) => {
      const may = await boards.access(actor, board, 'commenter')
      if (isRefusal(may)) return may
      const change = await boards.edit(actor, board, {
        changeId: changeId ?? newId(''),
        says,
        edits,
        baseRevision: revision,
      })
      if (isRefusal(change)) return change
      const { reader } = await boards.read(board),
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
    { board, change: Schema.String.annotate({ description: 'The ID of a change, h_...' }), changeId },
    async ({ boards }, actor, { board, change, changeId }) => {
      const undone = await boards.undo(actor, board, {
        undoes: change,
        connection: 'agent',
        changeId: changeId ?? newId(''),
      })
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
      before: Schema.optional(revision.annotate({ description: 'Only changes before this revision' })),
      author: Schema.optional(
        Schema.Struct({ by: Schema.String.check(isUpTo(60)), byName: Schema.String.check(isUpTo(400)) }).annotate({
          description:
            'Only changes of one author: "by" and "byName" of a change. An agent is another author than its person',
        }),
      ),
    },
    async ({ boards }, actor, { board, before, author }) => {
      const role = await boards.access(actor, board)
      return isRefusal(role) ? role : { changes: await boards.history(board, { before, author }) }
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
    async ({ boards }, actor, { board, title }) => (await boards.rename(actor, board, title)) ?? { board, title },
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
      version: Schema.optional(
        revision.annotate({ description: 'The revision to copy. Leave it out for the board as it is' }),
      ),
    },
    async ({ boards, origin }, actor, { board, title, version }) => {
      const made = await boards.duplicate(actor, board, title, version)
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
] as const
