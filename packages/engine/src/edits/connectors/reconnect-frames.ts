import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { olderShape } from '../../kernel/define/older-shape.ts'
import { connector, endInput } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgesChange, patches, revising } from '../undo/restore-connectors.ts'

export const reconnectFrames = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'reconnectFrames',
  version: 2,
  role: 'editor',
  says: 'Move one or both ends of a connector to another frame, another side or a point on the board. An end you leave out stays',
  input: record({ id: Schema.String, from: Schema.optional(endInput), to: Schema.optional(endInput) }),
  stored: patches,
  older: [
    olderShape({
      version: 1,
      stored: record({ before: connector, after: connector }),
      next: ({ before, after }) => ({
        changes: [
          { id: after.id, before: { from: before.from, to: before.to }, after: { from: after.from, to: after.to } },
        ],
      }),
    }),
  ],
  example: { id: 'e_1', from: { id: 'b_1', side: 'top' }, to: { x: 400, y: 80 } },
  resolve: (state, { id, ...ends }) => revising(state, [id], ends),
})
