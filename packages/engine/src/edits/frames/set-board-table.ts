import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { align, inputValue, vertical } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

const line = z.string().optional()
const looks = z
  .array(
    record({
      column: z.string(),
      fill: z.string().optional(),
      colour: z.string().optional(),
      bold: z.literal(true).optional(),
      italic: z.literal(true).optional(),
      underline: z.literal(true).optional(),
      size: z.number().optional(),
      align: align.optional(),
      vertical: vertical.exclude(['middle']).optional(),
      lines: record({ top: line, right: line, bottom: line, left: line })
        .optional()
        .describe('A hex colour, "ink" for that of the letters, or "none". The other sides have the usual thin line'),
    }),
  )
  .max(32)
  .readonly()
  .optional()
  .describe('How cells of this row look, by column. styleBoardCells changes them without the rest')
export const setBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardTable',
  role: 'editor',
  says: 'Put a table on a frame, or write a whole new one over the one it has. The frame then shows the table instead of its label and keeps its size: make it as wide as all columns together, and as high as all rows and 28 more for the column names. Without columns and rows it only changes what else you give, such as stripes, and keeps the rest. To change part of a table use setBoardCell, fillBoardCells or insertBoardRow, which keep the rest',
  stored: replaceTable,
  input: record({
    id: z.string().describe('The frame, which addFrame makes'),
    columns: z
      .array(record({ id: z.string(), label: z.string(), width: z.number() }))
      .min(1)
      .max(32)
      .readonly()
      .optional()
      .describe('From left to right. You choose the IDs, c_... and r_...'),
    rows: z
      .array(
        record({ id: z.string(), height: z.number(), cells: z.array(inputValue).min(1).max(32).readonly(), looks }),
      )
      .min(1)
      .max(256)
      .readonly()
      .optional()
      .describe('Each row has one cell for each column, in the same order'),
    merges: z
      .array(record({ row: z.string(), column: z.string(), toRow: z.string(), toColumn: z.string() }))
      .min(1)
      .max(512)
      .readonly()
      .optional()
      .describe('Cells that are one, from the first to the last. Only the first has a value, and the others are null'),
    heading: z.boolean().optional().describe('false hides the row with the column names'),
    headingColumn: z.boolean().optional().describe('The first column looks like names: bold on a tint'),
    footer: z.boolean().optional().describe('The last row looks like totals: bold on a tint, with a line above'),
    stripes: z.boolean().optional().describe('Every second row has a light tint'),
  }),
  example: {
    id: 'b_1',
    columns: [{ id: 'c_1', label: 'City', width: 90 }],
    rows: [{ id: 'r_1', height: 24, cells: ['East'] }],
  },
  resolve: (state, { id, columns, rows, merges, heading, headingColumn, footer, stripes }) =>
    tableChange(
      state,
      id,
      (before) => {
        if ((columns === undefined) !== (rows === undefined))
          return refuse('invalid', 'Give the columns and the rows of a new table, or neither to keep those it has')
        const isNew = columns !== undefined && rows !== undefined
        if (!isNew && before === undefined) return undefined
        const table = isNew
            ? { columns, rows: rows.map((row) => ({ ...row, cells: row.cells.map(written) })) }
            : before,
          was = isNew ? undefined : before
        if (table === undefined) return undefined
        const next = {
          heading: (heading ?? was?.heading) === false ? (false as const) : undefined,
          headingColumn: (headingColumn ?? was?.headingColumn) || undefined,
          footer: (footer ?? was?.footer) || undefined,
          stripes: (stripes ?? was?.stripes) || undefined,
          merges: merges ?? was?.merges,
          filter: was?.filter,
          plot: was?.plot,
        }
        return {
          ...{ columns: table.columns, rows: table.rows },
          ...(Object.fromEntries(Object.entries(next).filter(([, part]) => part !== undefined)) as typeof next),
        }
      },
      { grows: columns === undefined },
    ),
})
