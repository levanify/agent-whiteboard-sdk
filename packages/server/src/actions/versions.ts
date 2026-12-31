/** The earlier versions of a board. */
import { isUpTo, trimmed } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { Boards } from '../services/boards.ts'
import { Changes } from '../services/changes.ts'
import { NewId } from '../services/ids.ts'
import { Versions } from '../services/versions.ts'
import { act } from './action.ts'
import { board, changeId, framesAtOnce, revision } from './inputs.ts'
import { change, changed, count, optional } from './shapes.ts'

const version = Schema.Struct({ revision: count, name: Schema.String, byName: Schema.String, at: Schema.String })
const difference = Schema.Struct({
  /** Left out for something about the whole board. */
  id: optional(Schema.String),
  kind: Schema.Literals(['added', 'removed', 'changed']),
  says: Schema.String,
})

export const versionActions = [
  act({
    name: 'list_versions',
    kit: {},
    description:
      'The named versions of a board, newest first, and the revision it is at now. Every other revision in board_history can be looked at and restored too.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/versions',
    input: { board },
    answer: Schema.Struct({ revision: count, versions: Schema.Array(version) }),
    run: Effect.fnUntraced(function* ({ board }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const { revision } = yield* boards.read(board)
      return { revision, versions: yield* (yield* Versions).list(board) }
    }),
  }),
  act({
    name: 'name_version',
    description:
      'Name a moment of the board so that people find it again, such as before a large change. An empty name takes the name away.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/versions',
    input: {
      board,
      name: trimmed.check(isUpTo(120)),
      version: Schema.optional(
        revision.annotate({ description: 'The revision to name. Leave it out for the board as it is' }),
      ),
    },
    answer: Schema.Struct({ version: count, name: Schema.String }),
    run: Effect.fnUntraced(function* ({ board, name, version }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board, 'editor')
      const at = version ?? (yield* boards.read(board)).revision
      yield* (yield* Versions).name(actor, board, at, name)
      return { version: at, name }
    }),
  }),
  act({
    name: 'compare_versions',
    kit: {},
    description: 'What changed between two revisions of a board, in plain words.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/differences',
    input: {
      board,
      from: revision,
      to: Schema.optional(revision.annotate({ description: 'Leave it out to compare with the board as it is' })),
    },
    answer: Schema.Struct({ from: count, to: count, count, changes: Schema.Array(difference) }),
    run: Effect.fnUntraced(function* ({ board, from, to }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const until = to ?? (yield* boards.read(board)).revision,
        found = yield* (yield* Versions).differences(board, from, until),
        shown = found.slice(0, framesAtOnce)
      return {
        from,
        to: until,
        count: found.length,
        changes: shown.map(({ id, kind, says }) => ({ id, kind, says })),
      }
    }),
  }),
  act({
    name: 'restore_version',
    description:
      'Put the frames and connectors back as they were at an earlier revision. It is one new change that undo_change takes back, and the history stays. It also takes away what others did since: compare_versions shows what.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/restore',
    input: {
      board,
      version: revision.annotate({ description: 'The revision to go back to' }),
      revision: revision.annotate({
        description: 'The newest revision you have seen. The restore is refused if there is a newer one',
      }),
      changeId,
    },
    answer: Schema.Struct(changed),
    run: Effect.fnUntraced(function* ({ board, version, revision, changeId }, actor) {
      const newId = yield* NewId,
        asked = { revision: version, latest: revision, changeId: changeId ?? newId('') }
      return change(yield* (yield* Changes).restore(actor, board, asked))
    }),
  }),
] as const
