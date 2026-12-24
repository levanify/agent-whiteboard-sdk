import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, type Frame, frame } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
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
  says: 'Create a root frame in world coordinates',
  stored: create
    .describe('A new root frame with geometry, clipping and a label')
    .refine(({ item }) => ordinaryFrame(item), 'Create a plain frame before adding content'),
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
    clip: z.boolean(),
  }),
  example: { x: 0, y: 0, width: 320, height: 200, label: 'Plan', clip: true },
  resolve: (_state, input, context) => {
    const id = input.id ?? 'b_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    const item = frame.safeParse({ ...input, id, parent: null, locked: false })
    return item.success
      ? create.parse({ kind: 'create', item: item.data })
      : refuse('invalid', 'Supply finite board bounds and a valid label')
  },
})
