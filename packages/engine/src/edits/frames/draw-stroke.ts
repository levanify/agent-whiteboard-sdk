import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'

const point = record({ x: z.number(), y: z.number(), pressure: z.number().positive().max(1) })
export const drawStroke = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'drawStroke',
  role: 'editor',
  says: 'Commit a single brush stroke from world samples',
  stored: create,
  input: record({
    colour: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    width: z.number().positive().max(1000),
    samples: z.array(point).min(2).max(4096).readonly(),
  }),
  example: {
    colour: '#102040',
    width: 4,
    samples: [
      { x: 0, y: 0, pressure: 1 },
      { x: 20, y: 10, pressure: 0.5 },
    ],
  },
  resolve: (_state, { samples, width, colour }, context) => {
    const xs = samples.map((p) => p.x),
      ys = samples.map((p) => p.y)
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys)
    if (left === right && top === bottom) return refuse('invalid', 'Draw between two distinct points')
    const half = width / 2,
      x = left - half,
      y = top - half
    const artwork = {
      kind: 'ink',
      width,
      colour,
      samples: samples.map((p) => ({ x: p.x - left + half, y: p.y - top + half, pressure: p.pressure })),
    }
    const id = 'b_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    const item = {
      id,
      x,
      y,
      width: right - left + half + half,
      height: bottom - top + half + half,
      label: '',
      artwork,
      parent: null,
      locked: false,
      clip: true,
    }
    const result = create.safeParse({ kind: 'create', item })
    return result.success ? result.data : refuse('invalid', 'Use representable brush bounds and local coordinates')
  },
})
