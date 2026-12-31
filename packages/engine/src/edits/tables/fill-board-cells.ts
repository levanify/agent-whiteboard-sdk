import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { written } from '../../model/formula/formulas.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue, type MatrixInput, mostColumns, mostRows, nextId } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const fillBoardCells = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'fillBoardCells',
  role: 'editor',
  says: 'Fill in a block of cells, as pasting from a spreadsheet does. It adds the rows and columns that are missing',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    row: Schema.optional(
      Schema.String.annotate({ description: 'The row of the first cell. Without it: the first row' }),
    ),
    column: Schema.optional(
      Schema.String.annotate({ description: 'The column of the first cell. Without it: the first column' }),
    ),
    values: Schema.Array(Schema.Array(inputValue).check(Schema.isMaxLength(mostColumns)).annotate({ readOnly: true }))
      .check(Schema.isMaxLength(mostRows))
      .annotate({ readOnly: true })
      .annotate({ description: 'Rows of cells' }),
    headings: Schema.optional(
      Schema.Array(Schema.String)
        .check(Schema.isMaxLength(mostColumns))
        .annotate({ readOnly: true })
        .annotate({ description: 'Names for the columns it fills' }),
    ),
  }),
  example: {
    id: 'b_1',
    row: 'r_1',
    column: 'c_1',
    values: [
      ['East', 12],
      ['West', 20],
    ],
  },
  resolve: (state, { id, row, column, values, headings = [] }) =>
    tableChange(
      state,
      id,
      (table) => {
        const top = row === undefined ? 0 : (table?.rows.findIndex((one) => one.id === row) ?? -1),
          left = column === undefined ? 0 : (table?.columns.findIndex((one) => one.id === column) ?? -1)
        if (table === undefined || top < 0 || left < 0) return undefined
        const across = left + Math.max(headings.length, ...values.map((line) => line.length))
        if (across > mostColumns || top + values.length > mostRows)
          return refuse('invalid', `A table holds at most ${mostColumns} columns and ${mostRows} rows`)
        const columns: MatrixInput['columns'][number][] = [...table.columns],
          rows: MatrixInput['rows'][number][] = [...table.rows]
        while (columns.length < across)
          columns.push({ id: nextId('c_', columns), label: `Column ${columns.length + 1}`, width: 120 })
        while (rows.length < top + values.length)
          rows.push({ id: nextId('r_', rows), height: rows.at(-1)?.height ?? 32, cells: [] })
        return {
          ...table,
          columns: columns.map((one, at) => {
            const label = headings[at - left]
            return label === undefined || label.trim() === '' ? one : { ...one, label }
          }),
          rows: rows.map((one, down) => ({
            ...one,
            cells: columns.map((_, at) => {
              const given = values[down - top]?.[at - left]
              return given === undefined ? (one.cells[at] ?? null) : written(given)
            }),
          })),
        }
      },
      { grows: true },
    ),
})
