/** Layouts to start from. */
import {
  drawnExtent,
  freshIds,
  groupExtent,
  isRefusal,
  mondayOf,
  templates as ready,
  routes,
  scene,
} from '@agent-whiteboard/engine'
import { DateTime, Effect, Schema } from 'effect'
import { orRefuse } from '../data/refusals.ts'
import { madeBy } from '../rules/made.ts'
import { Boards } from '../services/boards.ts'
import { Changes } from '../services/changes.ts'
import { NewId } from '../services/ids.ts'
import { SavedTemplates } from '../services/templates.ts'
import { act } from './action.ts'
import { board, changeId, revision, title } from './inputs.ts'
import { change as asChange, nothing, saved } from './shapes.ts'

const about = { template: Schema.String, title: Schema.String }

export const templateActions = [
  act({
    name: 'list_templates',
    description:
      'Layouts to start from, such as a kanban board or a flowchart, and the ones this person has kept. Put one on a board with insert_template.',
    scope: 'read',
    method: 'GET',
    path: '/templates',
    input: {},
    answer: Schema.Struct({
      ready: Schema.Array(Schema.Struct({ ...about, says: Schema.String })),
      kept: Schema.Array(Schema.Struct({ ...about, created: Schema.String })),
    }),
    run: Effect.fnUntraced(function* (_, actor) {
      const kept = yield* (yield* SavedTemplates).list(actor)
      return {
        ready: ready.map(({ id, title, says }) => ({ template: id, title, says })),
        kept: kept.map(({ id, title, created }) => ({ template: id, title, created })),
      }
    }),
  }),
  act({
    name: 'insert_template',
    description:
      'Put a template on a board as one change. The reply has the new revision and the IDs that were made. Read them with read_board, then change the example texts.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/templates',
    input: {
      board,
      revision: revision.annotate({ description: 'From read_board, create_board or your last change' }),
      template: Schema.String.annotate({ description: 'From list_templates' }),
      at: Schema.optional(
        Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({
          description: 'Its top left corner, in board units. Left out, it goes to the right of all that is there',
        }),
      ),
      changeId,
    },
    answer: Schema.Struct(saved),
    run: Effect.fnUntraced(function* ({ board, revision, template, at, changeId }, actor) {
      const boards = yield* Boards,
        newId = yield* NewId
      yield* boards.access(actor, board, 'editor')
      const known = ready.find(({ id }) => id === template),
        today = DateTime.toDateUtc(yield* DateTime.now)
      const content =
        known === undefined ? yield* (yield* SavedTemplates).content(actor, template) : known.content(mondayOf(today))
      const group = yield* orRefuse(freshIds(content, () => newId('')))
      const { reader } = yield* boards.read(board),
        lines = routes(reader),
        taken = drawnExtent(scene(reader), isRefusal(lines) ? [] : lines),
        own = groupExtent(group),
        beside = (all: NonNullable<typeof taken>) => ({
          x: Math.ceil(all.x + all.width + 80 - (own?.x ?? 0)),
          y: all.y - (own?.y ?? 0),
        }),
        place = at ?? (taken === undefined ? { x: 0, y: 0 } : beside(taken))
      const change = yield* (yield* Changes).edit(actor, board, {
        changeId: changeId ?? newId(''),
        says: `Add ${known?.title ?? 'a template'}`,
        edits: [{ edit: 'insertFrames', ...group, ...place }],
        baseRevision: revision,
        asked: { template, at },
      })
      return { ...asChange(change), made: madeBy(change, reader) }
    }),
  }),
  act({
    name: 'save_template',
    description:
      'Keep frames of a board, with all that is in them and the connectors on them, to use again on any board. Only this person sees them.',
    scope: 'write',
    method: 'POST',
    path: '/templates',
    input: {
      board,
      frames: Schema.Array(Schema.String)
        .check(Schema.isMinLength(1), Schema.isMaxLength(1_000))
        .annotate({ description: 'IDs of frames, b_..., and of connectors attached to none, e_...' }),
      title,
    },
    answer: Schema.Struct({ template: Schema.String }),
    run: Effect.fnUntraced(function* ({ board, frames, title }, actor) {
      return { template: yield* (yield* SavedTemplates).save(actor, board, frames, title) }
    }),
  }),
  act({
    name: 'delete_template',
    description: 'Delete a template that this person has kept. Boards made from it stay as they are.',
    scope: 'write',
    method: 'POST',
    path: '/templates/:template/delete',
    destructive: true,
    input: { template: Schema.String.annotate({ description: 'From list_templates, t_...' }) },
    answer: nothing,
    run: Effect.fnUntraced(function* ({ template }, actor) {
      yield* (yield* SavedTemplates).delete(actor, template)
      return {}
    }),
  }),
] as const
