import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { ifReads, readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, type Frame, frame, origin } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { firstStyle, preset } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const ordinaryKeys: ReadonlySet<string> = new Set<keyof Frame>([
  'id',
  'parent',
  'x',
  'y',
  'width',
  'height',
  'label',
  'clip',
  'locked',
])
export function ordinaryFrame(item: Frame): boolean {
  return Object.keys(item).every((key) => ordinaryKeys.has(key))
}

export const addFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addFrame',
  role: 'editor',
  says: 'Add a box with a label. To use it in later edits of the same batch, give it an id of your own: b_ and then letters or digits. x, y is a point on the board, also with a parent, which it then moves with. Change more of its look with restyleFrames',
  stored: create.annotate({ description: 'A new frame with geometry, clipping, a shape and a label' }).check(
    Schema.makeFilter(({ item: { style: _style, ...item } }) => ordinaryFrame(item), {
      message: 'Create a plain frame before adding content',
    }),
  ),
  input: exactly({
    id: Schema.optional(
      Schema.String.check(Schema.isPattern(/^b_[A-Za-z0-9]{1,60}$/)).annotate({
        description: 'Your own ID for it, so that later edits in the same batch can use it',
      }),
    ),
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.Finite.check(Schema.isGreaterThan(0)),
    height: Schema.Finite.check(Schema.isGreaterThan(0)),
    label: Schema.String,
    clip: Schema.optional(
      Schema.Boolean.annotate({
        description: 'Whether it hides what reaches out of it. Usually true, and false for a section',
      }),
    ),
    preset: Schema.optional(
      preset.annotate({ description: 'Its shape, such as rounded, diamond, note or section. Usually rect' }),
    ),
    parent: Schema.optional(
      Schema.String.annotate({ description: 'The frame to put it in, such as a section or a swimlane' }),
    ),
  }),
  example: { x: 0, y: 0, width: 320, height: 200, label: 'Plan', clip: true },
  resolve: (state, { preset, parent, ...input }, context) => {
    const id = input.id ?? 'b_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    // Without a theme a new frame has no style, and then it looks like a box.
    const look =
      state.theme === undefined && preset === undefined ? {} : { style: firstStyle(preset ?? 'rect', state.theme) }
    const holder = parent === undefined ? null : ifReads(objectId, parent)
    if (holder === undefined) return refuse('invalid', 'Supply the ID of the frame to put it in')
    const chain = ancestry(state, holder)
    if (isRefusal(chain)) return chain
    if (chain.at(-1)?.kanban !== undefined)
      return refuse('invalid', 'A kanban holds cards. Use addCard, or addKanbanColumn for another column')
    const corner = origin(chain),
      place = { parent: holder, x: input.x - corner.x, y: input.y - corner.y }
    const item = readAs(frame, { clip: preset !== 'section', ...input, id, ...place, locked: false, ...look })
    if (Result.isSuccess(item) && state.frames.has(item.success.id))
      return refuse('invalid', 'Use an ID that is not on the board yet')
    return Result.isSuccess(item)
      ? mustBe(create, { kind: 'create', item: item.success })
      : refuse('invalid', 'Use a smaller size, a place closer to the middle of the board and a shorter label')
  },
})
