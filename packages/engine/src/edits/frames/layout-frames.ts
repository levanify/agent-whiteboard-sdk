import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { listOf, record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { autoLayout, type LayoutInput } from '../../layout/auto-layout.ts'
import { type People, sortings } from '../../layout/sorted-groups.ts'
import { type Board, type BoardReader, frame, scene } from '../../model/frame.ts'
import { firstStyle } from '../../model/style.ts'
import { changing } from '../undo/restore-connectors.ts'
import { layoutChange, tidying } from '../undo/restore-layout.ts'

const place = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(-1e9), Schema.isLessThanOrEqualTo(1e9)),
  size = Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1e9))
export const layoutInput = record({
  ids: Schema.Array(Schema.String)
    .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
    .annotate({ readOnly: true })
    .annotate({
      description:
        'The frames to place. What is inside them goes along. The ID of a swimlane, or of the frame around swimlanes, means all that is in its lanes',
    }),
  layout: Schema.Literals(['flow', 'tree', 'grid', 'circle', 'groups']),
  by: Schema.optional(
    Schema.Literals(sortings).annotate({
      description:
        'For groups, and needed there: sort by the first tag, by the colour or by who wrote a note. Each group stands in a grid under its name, a new text. Give the names from the last time among the ids to use them again',
    }),
  ),
  direction: Schema.optional(
    Schema.Literals(['right', 'down', 'left', 'up']).annotate({
      description:
        'Where a flow or a tree goes. Left out: a flow to the right, or along its lanes, and a tree down. In lanes only right or down, as they lie',
    }),
  ),
  columns: Schema.optional(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(1000)).annotate({
      description: 'How many frames a grid, or each group, has side by side',
    }),
  ),
  gap: Schema.optional(
    Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1000)).annotate({
      description: 'The least space between frames, 40 if left out',
    }),
  ),
  hold: Schema.optional(
    Schema.Array(Schema.String)
      .check(Schema.isMaxLength(1000))
      .annotate({ readOnly: true })
      .annotate({ description: 'Frames among them that stay exactly where they are. The others go beside them' }),
  ),
  into: Schema.optional(
    record({ x: place, y: place, width: Schema.optional(size), height: Schema.optional(size) }).annotate({
      description:
        'Where to lay them out, in board units: the top left corner of the whole and, if you like, the room it may take. A grid gets the columns that fit. Left out: about where they are now, clear of all other frames. With it nothing makes room, so choose an empty place',
    }),
  ),
})

export const layoutFrames = defineEdit<BoardReader, Board>()({
  ...layoutChange,
  name: 'layoutFrames',
  role: 'editor',
  says: 'Place frames neatly by themselves, in about the same part of the board or where you say: a flow follows the connectors in columns or rows, a tree puts children under their parents, a circle goes round in the order of the connectors, a grid ignores connectors, and groups sort notes by tag, colour or author. Frames that lie in lanes stay in their lane in a flow, and swimlanes get larger if they have to. Connectors between them get the sides that fit and lose the bends that no longer do. Locked frames and lines that are on no frame stay where they are. To see first where everything would go, use plan_layout',
  input: layoutInput,
  stored: tidying,
  example: { ids: ['b_1', 'b_2', 'b_3'], layout: 'flow', direction: 'right' },
  resolve: (state, input, context) => {
    const found = autoLayout(state, input, context.members)
    if (isRefusal(found)) return found
    const { moves, edges, rooms } = found,
      names = readAs(
        listOf(frame),
        found.names.map((name) => ({
          ...{ ...name, id: `b_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`, clip: true, locked: false },
          style: { ...firstStyle('text', state.theme), bold: true, align: 'left' },
        })),
      )
    if (Result.isFailure(names)) return refuse('invalid', 'Lay these frames out closer to the middle of the board')
    const more = {
      ...(rooms.length > 0 && { rooms }),
      ...(names.success.length > 0 && { names: { insert: true, frames: names.success } }),
    }
    if (edges.size === 0) return { moves, edges: [], ...more }
    const changed = changing(state, [...edges.keys()], [], (edge) => edges.get(edge.id) ?? edge)
    return isRefusal(changed) ? changed : { moves, edges: changed.changes, ...more }
  },
})

/** Where layoutFrames would put everything. The board stays as it is. */
export function planLayout(state: BoardReader, input: LayoutInput, people?: People) {
  const found = autoLayout(state, input, people)
  if (isRefusal(found)) return found
  const now = new Map(scene(state).map((frame) => [frame.id, frame])),
    { moves, rooms, edges, names } = found
  return {
    frames: moves.flatMap(({ id, before, after }) => {
      const frame = now.get(id)
      if (frame === undefined) return []
      const { x, y, width, height } = frame
      return [{ id, x: x + after.x - before.x, y: y + after.y - before.y, width, height }]
    }),
    /** Swimlanes that would get larger, and the frame around them. */
    lanes: rooms.map(({ id, after: { width, height } }) => ({ id, width, height })),
    connectors: [...edges.keys()],
    /** The texts that would come above groups. One in a frame has its place in that frame. */
    names,
  }
}
