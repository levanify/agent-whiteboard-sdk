import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { existing, isSeated, kanbanOf } from '../../model/kanban.ts'
import { layersOf, rework } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const dissolveFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'dissolveFrame',
  role: 'editor',
  says: 'Take a section or another frame away and keep what is in it, at the same places on the board. To delete the contents too, use deleteFrame for each of them',
  input: record({ id: Schema.String }),
  stored: rework,
  example: { id: 'b_1' },
  resolve: (state, { id }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const inside = [...(state.children.get(item.id) ?? [])].flatMap((one) => state.frames.get(one) ?? [])
    if (inside.length === 0) return refuse('invalid', `Nothing is in ${called(item)}. Use deleteFrame`)
    if (item.kanban !== undefined || item.lane !== undefined || kanbanOf(state, item.id) !== undefined)
      return refuse('invalid', `${called(item)} belongs to a kanban or to swimlanes, whose parts need each other`)
    if (isSeated(state, item))
      return refuse('invalid', `${called(item)} is in a column of a kanban. Take it out with moveCard first`)
    if ([...state.edges.values()].some((edge) => framesOf(edge).includes(item.id)))
      return refuse('invalid', `Delete the connectors of ${called(item)} first`)
    if (state.margin.comments.some((comment) => comment.at.split('/')[0] === item.id))
      return refuse('invalid', `Delete the comments on ${called(item)} first`)
    const [own] = layersOf(state, [item.id]),
      above = own?.above ?? [],
      order = layersOf(
        state,
        inside.map((one) => one.id),
      )
    const change = readAs(rework, {
      ...{ kind: 'rework', made: [], gone: [item] },
      moved: inside.map((one) => ({
        id: one.id,
        before: { parent: item.id, x: one.x, y: one.y },
        after: { parent: item.parent, x: one.x + item.x, y: one.y + item.y },
      })),
      layers: order.map((one) => ({ id: one.id, above: [...one.above, ...above] })),
    })
    return Result.isSuccess(change)
      ? change.success
      : refuse('invalid', 'Move it closer to the middle of the board first')
  },
})
