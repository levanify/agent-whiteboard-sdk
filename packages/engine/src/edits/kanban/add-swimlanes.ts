import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { trimmed } from '../../kernel/define/rewriting.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { freshId, laid } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { rework, reworking } from '../../model/rework.ts'
import { firstStyle } from '../../model/style.ts'
import { laneSizes } from '../../model/swimlanes.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

const name = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200))
export const addSwimlanes = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addSwimlanes',
  role: 'editor',
  says: 'Add a frame with swimlanes, for a flow with a lane for each team or phase. Steps go in a lane with addFrame and the lane as their parent, or with reparentFrame, and move with it. layoutFrames with the ID of the whole frame lays out the flow with every step in its lane. addKanbanColumn, moveKanbanColumn and sizeLane change the lanes, renameFrame their names, and deleteFrames takes one away with its steps',
  stored: rework,
  input: record({
    id: ownId,
    x: Schema.Finite,
    y: Schema.Finite,
    title: Schema.String.check(isUpTo(200)),
    direction: Schema.optional(
      Schema.Literals(['across', 'down']).annotate({
        description:
          'across: lanes below one another, for a flow to the right. down: lanes side by side. Without it: across',
      }),
    ),
    lanes: Schema.Array(Schema.Union([name, record({ id: ownId, title: name })]))
      .check(Schema.isMinLength(1), Schema.isMaxLength(50))
      .annotate({ readOnly: true })
      .annotate({
        description: 'From the top down, or from left to right. Give IDs of your own to fill them in the same batch',
      }),
    length: Schema.optional(
      Schema.Finite.check(Schema.isGreaterThanOrEqualTo(200), Schema.isLessThanOrEqualTo(100_000)).annotate({
        description: 'How long all lanes are',
      }),
    ),
  }),
  example: { x: 0, y: 0, title: 'Orders', lanes: ['Customer', { id: 'b_sales', title: 'Sales' }, 'Warehouse'] },
  resolve: (state, { id, x, y, title, direction: way = 'across', lanes, length }, context) => {
    const fresh = () => freshId(context.ids.next),
      size = { ...laneSizes[way], ...(length && { [way === 'across' ? 'width' : 'height']: length }) },
      common = { ...size, clip: false, locked: false }
    const board = readAs(frame, {
      ...{ ...common, id: id ?? fresh(), parent: null, x, y, label: title },
      style: firstStyle('section', state.theme),
    })
    if (Result.isFailure(board)) return refuse('invalid', 'Supply finite board positions')
    const columns = lanes.map((one) => {
      const { id, title } = typeof one === 'string' ? { id: undefined, title: one } : one,
        style = usualLook('lane', state.theme)
      return {
        frame: mustBe(frame, {
          ...common,
          id: id ?? fresh(),
          parent: null,
          x: 0,
          y: 0,
          label: title,
          lane: way,
          style,
        }),
        cards: [],
      }
    })
    const all = laid({ board: board.success, way, columns })
    if (new Set(all.map((one) => one.id)).size < all.length || all.some((one) => state.frames.has(one.id)))
      return refuse('invalid', 'Use IDs that are not on the board yet, each of them once')
    return reworking(state, all)
  },
})
