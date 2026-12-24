import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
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
  stored: create
    .describe('A new frame with geometry, clipping, a shape and a label')
    .refine(
      ({ item: { style: _style, ...item } }) => ordinaryFrame(item),
      'Create a plain frame before adding content',
    ),
  input: z.strictObject({
    id: z
      .string()
      .regex(/^b_[A-Za-z0-9]{1,60}$/)
      .optional()
      .describe('Your own ID for it, so that later edits in the same batch can use it'),
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
    label: z.string(),
    clip: z
      .boolean()
      .optional()
      .describe('Whether it hides what reaches out of it. Usually true, and false for a section'),
    preset: preset.optional().describe('Its shape, such as rounded, diamond, note or section. Usually rect'),
    parent: z.string().optional().describe('The frame to put it in, such as a section or a swimlane'),
  }),
  example: { x: 0, y: 0, width: 320, height: 200, label: 'Plan', clip: true },
  resolve: (state, { preset, parent, ...input }, context) => {
    const id = input.id ?? 'b_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    // Without a theme a new frame has no style, and then it looks like a box.
    const look =
      state.theme === undefined && preset === undefined ? {} : { style: firstStyle(preset ?? 'rect', state.theme) }
    const holder = parent === undefined ? null : objectId.safeParse(parent).data
    if (holder === undefined) return refuse('invalid', 'Supply the ID of the frame to put it in')
    const chain = ancestry(state, holder)
    if (isRefusal(chain)) return chain
    if (chain.at(-1)?.kanban !== undefined)
      return refuse('invalid', 'A kanban holds cards. Use addCard, or addKanbanColumn for another column')
    const corner = origin(chain),
      place = { parent: holder, x: input.x - corner.x, y: input.y - corner.y }
    const item = frame.safeParse({ clip: preset !== 'section', ...input, id, ...place, locked: false, ...look })
    if (item.success && state.frames.has(item.data.id))
      return refuse('invalid', 'Use an ID that is not on the board yet')
    return item.success
      ? create.parse({ kind: 'create', item: item.data })
      : refuse('invalid', 'Use a smaller size, a place closer to the middle of the board and a shorter label')
  },
})
