import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { newFrameId, ownId } from '../../model/own-id.ts'
import { frameChange } from '../undo/restore-frame.ts'

const point = record({ x: z.number(), y: z.number(), pressure: z.number().positive().max(1) })
/** Where a stroke through these points of the board lies, or nothing if it goes nowhere. */
export function strokeFace(
  samples: readonly z.output<typeof point>[],
  {
    width,
    colour,
    highlighter,
    smooth,
  }: {
    readonly width: number
    readonly colour: string
    readonly highlighter?: boolean | undefined
    readonly smooth?: boolean | undefined
  },
) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { x, y } of samples) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (samples.length < 2 || (left === right && top === bottom)) return undefined
  const half = width / 2
  return {
    x: left - half,
    y: top - half,
    width: right - left + half + half,
    height: bottom - top + half + half,
    artwork: {
      kind: 'ink' as const,
      width,
      colour,
      ...(highlighter === true ? { highlighter } : {}),
      ...(smooth === true ? { smooth } : {}),
      samples: samples.map((p) => ({ x: p.x - left + half, y: p.y - top + half, pressure: p.pressure })),
    },
  }
}
export const drawStroke = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'drawStroke',
  role: 'editor',
  says: 'Draw one pen stroke through points on the board. Pressure from 0 to 1 makes it thinner or thicker. A highlighter lets what is under it show through',
  stored: create,
  input: record({
    id: ownId,
    colour: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    width: z.number().positive().max(1000),
    samples: z.array(point).min(2).max(4096).readonly(),
    highlighter: z.boolean().optional(),
    smooth: z.boolean().optional().describe('Draw curves between the samples. Leave it out for straight corners'),
  }),
  example: {
    colour: '#102040',
    width: 4,
    samples: [
      { x: 0, y: 0, pressure: 1 },
      { x: 20, y: 10, pressure: 0.5 },
    ],
  },
  resolve: (state, { id: own, samples, width, colour, highlighter, smooth }, context) => {
    const face = strokeFace(samples, { width, colour, highlighter, smooth })
    if (face === undefined) return refuse('invalid', 'Draw between two distinct points')
    const id = newFrameId(state, own, context)
    if (isRefusal(id)) return id
    const item = { id, ...face, label: '', parent: null, locked: false, clip: true }
    const result = create.safeParse({ kind: 'create', item })
    return result.success ? result.data : refuse('invalid', 'Use representable brush bounds and local coordinates')
  },
})
