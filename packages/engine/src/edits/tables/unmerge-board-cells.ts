import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { mergedBlocks, touches } from '../../model/merges.ts'
import { blockOf, corner } from '../../model/table-block.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const unmergeBoardCells = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'unmergeBoardCells',
  role: 'editor',
  says: 'Make merged table cells separate again, all that a block touches. What they say stays in the first cell of each',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    from: corner,
    to: Schema.optional(
      corner.annotate({ description: 'The opposite corner. Without it: the merged cell that this one is part of' }),
    ),
  }),
  example: { id: 'b_1', from: { row: 'r_1', column: 'c_1' } },
  resolve: (state, { id, from, to = from }) =>
    tableChange(state, id, (table) => {
      const block = table && blockOf(table, from, to)
      if (table === undefined || block === undefined) return undefined
      const { merges = [], ...rest } = table,
        blocks = mergedBlocks(table),
        kept = merges.filter((_, at) => {
          const one = blocks[at]
          return one === undefined || !touches(one, block)
        })
      if (kept.length === merges.length) return refuse('invalid', 'None of these cells is merged')
      return { ...rest, ...(kept.length === 0 ? {} : { merges: kept }) }
    }),
})
