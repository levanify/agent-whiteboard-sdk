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
import { Schema } from 'effect'
import { action, board, changeId, revision, title } from './action.ts'
import { madeBy } from './made.ts'
import { newId } from './rules/tokens.ts'

/** Layouts to start from. */
export const templateActions = [
  action(
    {
      name: 'list_templates',
      says: 'Layouts to start from, such as a kanban board or a flowchart, and the ones this person has kept. Put one on a board with insert_template.',
      reads: true,
      method: 'GET',
      path: '/templates',
    },
    {},
    async ({ templates }, actor) => ({
      ready: ready.map(({ id, title, says }) => ({ template: id, title, says })),
      kept: (await templates.list(actor)).map(({ id, title, created }) => ({ template: id, title, created })),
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
      revision: revision.annotate({ description: 'From read_board, create_board or your last change' }),
      template: Schema.String.annotate({ description: 'From list_templates' }),
      at: Schema.optional(
        Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({
          description: 'Its top left corner, in board units. Left out, it goes to the right of all that is there',
        }),
      ),
      changeId,
    },
    async ({ boards, templates }, actor, { board, revision, template, at, changeId }) => {
      const may = await boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const known = ready.find(({ id }) => id === template),
        content = known === undefined ? await templates.content(actor, template) : known.content(mondayOf(new Date()))
      if (isRefusal(content)) return content
      const group = freshIds(content, () => newId(''))
      if (isRefusal(group)) return group
      const { reader } = await boards.read(board),
        lines = routes(reader),
        taken = drawnExtent(scene(reader), isRefusal(lines) ? [] : lines),
        own = groupExtent(group),
        beside = (all: NonNullable<typeof taken>) => ({
          x: Math.ceil(all.x + all.width + 80 - (own?.x ?? 0)),
          y: all.y - (own?.y ?? 0),
        }),
        place = at ?? (taken === undefined ? { x: 0, y: 0 } : beside(taken))
      const change = await boards.edit(actor, board, {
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
      frames: Schema.Array(Schema.String)
        .check(Schema.isMinLength(1), Schema.isMaxLength(1_000))
        .annotate({ description: 'IDs of frames, b_..., and of connectors attached to none, e_...' }),
      title,
    },
    async ({ templates }, actor, { board, frames, title }) => {
      const kept = await templates.save(actor, board, frames, title)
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
    { template: Schema.String.annotate({ description: 'From list_templates, t_...' }) },
    async ({ templates }, actor, { template }) => (await templates.delete(actor, template)) ?? {},
  ),
] as const
