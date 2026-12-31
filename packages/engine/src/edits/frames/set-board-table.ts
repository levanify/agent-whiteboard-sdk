import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { align, inputValue } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

const line = Schema.optional(Schema.String)
const looks = Schema.optional(
  Schema.Array(
    record({
      column: Schema.String,
      fill: Schema.optional(Schema.String),
      colour: Schema.optional(Schema.String),
      bold: Schema.optional(Schema.Literal(true)),
      italic: Schema.optional(Schema.Literal(true)),
      underline: Schema.optional(Schema.Literal(true)),
      size: Schema.optional(Schema.Finite),
      align: Schema.optional(align),
      vertical: Schema.optional(Schema.Literals(['top', 'bottom'])),
      lines: Schema.optional(
        record({ top: line, right: line, bottom: line, left: line }).annotate({
          description:
            'A hex colour, "ink" for that of the letters, or "none". The other sides have the usual thin line',
        }),
      ),
    }),
  )
    .check(Schema.isMaxLength(32))
    .annotate({ readOnly: true })
    .annotate({ description: 'How cells of this row look, by column. styleBoardCells changes them without the rest' }),
)
export const setBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardTable',
  role: 'editor',
  says: 'Put a table on a frame, or write a whole new one over the one it has. The frame then shows the table instead of its label and keeps its size: make it as wide as all columns together, and as high as all rows and 28 more for the column names. Without columns and rows it only changes what else you give, such as stripes, and keeps the rest. To change part of a table use setBoardCell, fillBoardCells or insertBoardRow, which keep the rest',
  stored: replaceTable,
  input: record({
    id: Schema.String.annotate({ description: 'The frame, which addFrame makes' }),
    columns: Schema.optional(
      Schema.Array(record({ id: Schema.String, label: Schema.String, width: Schema.Finite }))
        .check(Schema.isMinLength(1), Schema.isMaxLength(32))
        .annotate({ readOnly: true })
        .annotate({ description: 'From left to right. You choose the IDs, c_... and r_...' }),
    ),
    rows: Schema.optional(
      Schema.Array(
        record({
          id: Schema.String,
          height: Schema.Finite,
          cells: Schema.Array(inputValue)
            .check(Schema.isMinLength(1), Schema.isMaxLength(32))
            .annotate({ readOnly: true }),
          looks,
        }),
      )
        .check(Schema.isMinLength(1), Schema.isMaxLength(256))
        .annotate({ readOnly: true })
        .annotate({ description: 'Each row has one cell for each column, in the same order' }),
    ),
    merges: Schema.optional(
      Schema.Array(record({ row: Schema.String, column: Schema.String, toRow: Schema.String, toColumn: Schema.String }))
        .check(Schema.isMinLength(1), Schema.isMaxLength(512))
        .annotate({ readOnly: true })
        .annotate({
          description:
            'Cells that are one, from the first to the last. Only the first has a value, and the others are null',
        }),
    ),
    heading: Schema.optional(Schema.Boolean.annotate({ description: 'false hides the row with the column names' })),
    headingColumn: Schema.optional(
      Schema.Boolean.annotate({ description: 'The first column looks like names: bold on a tint' }),
    ),
    footer: Schema.optional(
      Schema.Boolean.annotate({ description: 'The last row looks like totals: bold on a tint, with a line above' }),
    ),
    stripes: Schema.optional(Schema.Boolean.annotate({ description: 'Every second row has a light tint' })),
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
