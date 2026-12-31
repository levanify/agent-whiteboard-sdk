import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import { Board, type BoardReader, called } from '../../model/frame.ts'
import { applyFrame } from '../../model/frame-change.ts'
import { existing, kanbanOf, laid } from '../../model/kanban.ts'
import { reworking } from '../../model/rework.ts'
import { deletionOf } from '../../read/deletion.ts'
import { boardChange, boardDifference, differenceOf } from '../undo/restore-board.ts'
import { heldEnds } from '../undo/restore-connector.ts'

export const deleteFrames = defineEdit<BoardReader, Board>()({
  ...boardChange,
  name: 'deleteFrames',
  role: 'editor',
  says: 'Delete frames with everything in them, and the connectors and comments on them, such as a swimlane with its steps. The other lanes or columns close the gap',
  refuses: ['invalid', 'deleted', 'locked', 'changed_since'],
  stored: boardDifference,
  input: record({
    ids: Schema.Array(Schema.String)
      .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
      .annotate({ readOnly: true }),
  }),
  example: { ids: ['b_1', 'b_2'] },
  resolve: (state, { ids }, { author, isOwner }) => {
    const known = new Set<string>(state.frames.keys())
    if (!ids.every((id) => known.has(id))) return refuse('deleted', 'Choose existing frames')
    const steps = deletionOf(state, ...ids),
      goneFrames = new Set(steps.flatMap((step) => (step.edit === 'deleteFrame' ? [step.id] : []))),
      goneComments = new Set(steps.flatMap((step) => (step.edit === 'deleteComment' ? [step.comment] : []))),
      frames = [...state.frames.values()]
    const foreign = state.margin.comments.find(({ id, by }) => goneComments.has(id) && by !== author)
    if (foreign !== undefined && isOwner !== true) {
      const frame = frames.find(({ id }) => id === foreign.at.split('/')[0])
      return refuse(
        'invalid',
        `Somebody else has commented on ${frame ? called(frame) : 'one of these'}. Leave it, or ask the owner of the board to delete it`,
      )
    }
    const goneEdges = [...state.edges.values()].filter((edge) => framesOf(edge).some((id) => goneFrames.has(id))),
      held = heldEnds(state, [
        ...frames.flatMap(({ id }) => (goneFrames.has(id) ? [id] : [])),
        ...goneEdges.flatMap((edge) => framesOf(edge)),
      ])
    if (held !== undefined) return held
    const after = new Board(
      state.title,
      frames.filter(({ id }) => !goneFrames.has(id)),
      state.margin.comments.filter(({ id }) => !goneComments.has(id)),
    )
    after.dress(state.theme)
    for (const edge of state.edges.values()) if (!goneEdges.includes(edge)) after.connect(edge)
    for (const step of steps) {
      const item = step.edit === 'tidyKanban' ? existing(after, step.id) : undefined
      if (item === undefined || isRefusal(item)) continue
      const kanban = kanbanOf(after, item.id)
      if (kanban === undefined) continue
      const tidied = reworking(after, laid(kanban), [])
      if (!isRefusal(tidied)) applyFrame(after, tidied)
    }
    return differenceOf(state, after) ?? refuse('invalid', 'Choose existing frames')
  },
})
