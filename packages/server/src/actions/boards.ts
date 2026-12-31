/** What an agent reads and changes on a board. */
import { reply } from '@agent-kit/product/effect'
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
  isUpTo,
  jsonSchema,
  loosely,
  mermaidLeftOut,
  trimmed,
  withoutResult,
} from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { orRefuse, refused } from '../data/refusals.ts'
import { said } from '../rules/changes.ts'
import { madeBy, touchedBy } from '../rules/made.ts'
import { Boards } from '../services/boards.ts'
import { Changes } from '../services/changes.ts'
import { Crowd } from '../services/crowd.ts'
import { NewId } from '../services/ids.ts'
import { Previews } from '../services/previews.ts'
import { Shelf } from '../services/shelf.ts'
import { act } from './action.ts'
import { after, board, changeId, earlier, framesAtOnce, page, region, revision, title } from './inputs.ts'
import {
  change as asChange,
  changed,
  count,
  made,
  more,
  newBoard,
  optional,
  role,
  saved,
  texts,
  thing,
  things,
} from './shapes.ts'
import { Site } from './site.ts'

const listed = Schema.Struct({
  ...{ id: Schema.String, title: Schema.String, created: Schema.String, updated: Schema.String },
  ...{ revision: count, role, starred: Schema.Boolean, folder: Schema.NullOr(Schema.String) },
  /** Where the text is that was looked for. */
  found: optional(Schema.String),
  address: Schema.String,
})
const named = Schema.Struct({ id: Schema.String, name: Schema.String })
/** Kit shows at most so many. */
const mostAtHome = 30

export const boardActions = [
  act({
    name: 'list_boards',
    kit: { home: { search: 'text' } },
    description:
      'The boards this person can open, newest change first, with their stars and the folders they are in. With a text, only those that have all its words in their title or somewhere on them; "found" shows where. 200 at a time.',
    scope: 'read',
    method: 'GET',
    path: '/boards',
    input: {
      text: Schema.optional(trimmed.check(Schema.isMinCodePoints(1), isUpTo(200))),
      folder: Schema.optional(
        Schema.String.check(isUpTo(60)).annotate({ description: 'Only boards in this folder, f_...' }),
      ),
      starred: Schema.optional(Schema.Literal(true).annotate({ description: 'Only boards with a star' })),
      after,
    },
    answer: Schema.Struct({ boards: Schema.Array(listed), ...more, folders: Schema.Array(named) }),
    run: Effect.fnUntraced(function* ({ text, folder, starred, after }, actor) {
      const { origin } = yield* Site,
        found = text === undefined ? undefined : yield* (yield* Previews).search(actor, text),
        hits = found && new Map(found.map((hit) => [hit.id, hit]))
      const kept = (yield* (yield* Boards).list(actor)).filter(
        (one) =>
          hits?.has(one.id) !== false &&
          (folder === undefined || one.folder === folder) &&
          (starred === undefined || one.starred),
      )
      const { shown, more } = page(kept, after)
      const answer = {
        boards: shown.map((one) => ({ ...one, ...hits?.get(one.id), address: `${origin}/#${one.id}` })),
        ...more,
        folders: yield* (yield* Shelf).folders(actor),
      }
      return reply(answer, {
        items: shown.slice(0, mostAtHome).map(({ id, title, updated }) => ({
          ...{ id, title, type: 'board', at: updated },
          open: { tool: 'read_board', arguments: { board: id } },
        })),
      })
    }),
  }),
  act({
    name: 'create_board',
    kit: {},
    description: 'Make an empty board. Only this person can open it until they share it.',
    scope: 'write',
    method: 'POST',
    path: '/boards',
    input: { title },
    answer: newBoard,
    run: Effect.fnUntraced(function* ({ title }, actor) {
      return yield* made(yield* (yield* Boards).create(actor, title))
    }),
  }),
  act({
    name: 'read_object',
    kit: { reference: ['board', 'object'] },
    description: 'Read a shared board frame or connector by stable ID. Private drafts are unavailable.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/objects/:object',
    input: { board, object: Schema.String.check(Schema.isMinCodePoints(1), isUpTo(128)) },
    answer: Schema.Struct({ board: Schema.String, revision: count, item: thing }),
    run: Effect.fnUntraced(function* ({ board, object }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const { reader, revision } = yield* boards.version(board),
        { frames, connectors } = describeBoard(reader, { ids: [object] }),
        item = [...frames, ...connectors].find((one) => one.id === object)
      return item ? { board, revision, item } : yield* refused('not_there', 'No shared object at this ID')
    }),
  }),
  act({
    name: 'read_board',
    kit: {},
    opensPanel: true,
    description:
      'What is on a board, as data: frames, connectors and comments with their IDs and places on the board. A table cell with a formula has the formula and its value, or its fault. Read a large board in parts: by region, by ID or by a text to look for. Pass the revision on to edit_board. To see it as a picture use look_at_board.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board',
    input: {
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
    answer: Schema.Struct({
      ...{ title: Schema.String, yourRole: role, mayEdit: Schema.Boolean, revision: count },
      ...{ people: Schema.Array(named), frames: things, tags: optional(things) },
      ...{ theme: optional(thing), background: optional(thing), connectors: things, comments: things },
      ...{ next: optional(count), frameCount: optional(count) },
    }),
    run: Effect.fnUntraced(function* ({ board, after, region, ids, text, tag, version }, actor) {
      const boards = yield* Boards,
        crowd = yield* Crowd
      const about = yield* boards.about(board),
        role = yield* orRefuse(boards.roleIn(about, actor, board)),
        { reader, revision } = yield* boards.version(board, version)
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
        people: crowd.known(board, about?.shares ?? []).map(({ id, name }) => ({ id, name })),
        frames,
        ...(found.tags === undefined ? {} : { tags: found.tags }),
        ...(found.theme === undefined ? {} : { theme: { ...found.theme } }),
        ...(found.background === undefined ? {} : { background: { ...found.background } }),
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
    }),
  }),
  act({
    name: 'list_comments',
    kit: {},
    description:
      'The comments on a board with their replies and reactions, the oldest first: only the open ones, unless you ask for others. "on" says in words what each is on, "at" is that place for addComment, and x and y are where it is on the board now. Answer with replyToComment, reactToComment or resolveComment in edit_board.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/comments',
    input: { board, which: byDefault(Schema.Literals(['open', 'resolved', 'all']), 'open') },
    answer: Schema.Struct({ revision: count, comments: things }),
    run: Effect.fnUntraced(function* ({ board, which }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const { reader, revision } = yield* boards.read(board)
      return {
        revision,
        comments: discussionsOn(reader)
          .filter(({ comment }) => which === 'all' || comment.open === (which === 'open'))
          .toSorted((a, b) => (a.comment.when < b.comment.when ? -1 : a.comment.when > b.comment.when ? 1 : 0))
          .map(({ comment, x, y }) => ({ ...comment, on: commentedPlace(reader, comment), x, y })),
      }
    }),
  }),
  act({
    name: 'list_edits',
    kit: {},
    description:
      'Every edit that edit_board takes, with what it does and an example. Give names, such as ["addFrame", "connectFrames"], to get their exact input as JSON Schema.',
    scope: 'read',
    method: 'GET',
    path: '/edits',
    input: { names: Schema.optional(Schema.Array(Schema.String).check(Schema.isMaxLength(40))) },
    answer: Schema.Struct({
      edits: Schema.Array(
        Schema.Struct({ edit: Schema.String, says: Schema.String, example: thing, input: optional(thing) }),
      ),
      unknown: optional(texts),
    }),
    run: ({ names }) => {
      const unknown = (names ?? []).filter((name) => boardType.edits.every((edit) => edit.name !== name))
      if (unknown.length > 0 && unknown.length === names?.length)
        return refused('not_there', `There is no edit ${unknown.join(' or ')}. Call this without names to see them all`)
      return Effect.succeed({
        edits: boardType.edits
          .filter((edit) => names === undefined || names.includes(edit.name))
          .map((edit) => ({
            edit: edit.name,
            says: edit.says,
            example: { edit: edit.name, ...(edit.example as object) },
            ...(names === undefined ? {} : { input: { ...jsonSchema(edit.input, 'input') } }),
          })),
        ...(unknown.length === 0 ? {} : { unknown }),
      })
    },
  }),
  act({
    name: 'edit_board',
    kit: { retry: 'key' },
    description:
      'Change a board with a batch of edits, which happens completely or not at all. Each edit is an object with its name in edit and its input beside it, as list_edits shows: {"edit": "moveFrame", "id": "b_1", "x": 80, "y": 40}. They run in order, so a later one can use what an earlier one made. The reply has the new revision and the IDs that were made. If a table you changed has formulas without a result, noResult names them. If a Mermaid text had something a board has no place for, leftOut says what: tell the person.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/edits',
    input: {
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
    answer: Schema.Struct({
      ...saved,
      ...{ noResult: optional(texts), hint: optional(Schema.String), leftOut: optional(texts) },
    }),
    run: Effect.fnUntraced(function* ({ board, revision, edits, says, changeId }, actor) {
      const boards = yield* Boards,
        newId = yield* NewId
      yield* boards.access(actor, board, 'commenter')
      const change = yield* (yield* Changes).edit(actor, board, {
        changeId: changeId ?? newId(''),
        says,
        edits,
        baseRevision: revision,
      })
      const { reader } = yield* boards.read(board),
        noResult = withoutResult([...touchedBy(change)].flatMap((id) => reader.frames.get(id as Frame['id']) ?? [])),
        leftOut = edits.flatMap(({ edit, source }) =>
          (edit === 'importDiagram' || edit === 'importFlow') && typeof source === 'string'
            ? (mermaidLeftOut(source) ?? [])
            : [],
        )
      return {
        ...asChange(change),
        made: madeBy(change, reader),
        ...(noResult.length === 0 ? {} : { noResult: noResult.slice(0, 20), hint: formulaHint }),
        ...(leftOut.length === 0 ? {} : { leftOut }),
      }
    }),
  }),
  act({
    name: 'undo_change',
    kit: {},
    description:
      'Take back one change that this person or their agents made. Give the change ID from edit_board or board_history. It is refused if somebody has built on it since.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/undo',
    input: { board, change: Schema.String.annotate({ description: 'The ID of a change, h_...' }), changeId },
    answer: Schema.Struct(changed),
    run: Effect.fnUntraced(function* ({ board, change, changeId }, actor) {
      const newId = yield* NewId,
        sent = { undoes: change, connection: 'agent', changeId: changeId ?? newId('') }
      return asChange(yield* (yield* Changes).undo(actor, board, sent))
    }),
  }),
  act({
    name: 'board_history',
    kit: {},
    description: 'Who changed what, newest first.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/history',
    input: {
      board,
      before: Schema.optional(revision.annotate({ description: 'Only changes before this revision' })),
      author: Schema.optional(
        Schema.Struct({ by: Schema.String.check(isUpTo(60)), byName: Schema.String.check(isUpTo(400)) }).annotate({
          description:
            'Only changes of one author: "by" and "byName" of a change. An agent is another author than its person',
        }),
      ),
    },
    answer: Schema.Struct({ changes: Schema.Array(said) }),
    run: Effect.fnUntraced(function* ({ board, before, author }, actor) {
      yield* (yield* Boards).access(actor, board)
      return { changes: yield* (yield* Changes).history(board, { before, author }) }
    }),
  }),
  act({
    name: 'rename_board',
    description: 'Give the board another name.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/title',
    input: { board, title },
    answer: Schema.Struct({ board: Schema.String, title: Schema.String }),
    run: Effect.fnUntraced(function* ({ board, title }, actor) {
      yield* (yield* Boards).rename(actor, board, title)
      return { board, title }
    }),
  }),
  act({
    name: 'duplicate_board',
    description:
      'Make a new board from this one, or from an earlier version of it. Only this person can open the new board until they share it. Comments are not copied.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/duplicate',
    input: {
      board,
      title,
      version: Schema.optional(
        revision.annotate({ description: 'The revision to copy. Leave it out for the board as it is' }),
      ),
    },
    answer: newBoard,
    run: Effect.fnUntraced(function* ({ board, title, version }, actor) {
      return yield* made(yield* (yield* Boards).duplicate(actor, board, title, version))
    }),
  }),
] as const
