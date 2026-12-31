import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { align, type Look, largestLetters, type Matrix, smallestLetters, vertical } from '../../model/matrix.ts'
import { type Block, withWholeCells } from '../../model/merges.ts'
import { frameChange } from '../undo/restore-frame.ts'

const corner = record({ row: Schema.String, column: Schema.String })
const hex = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/))
const sides = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof sides)[number]
type Row = Matrix['rows'][number]

/** The lines around each cell of a block. The cells beside it lose theirs on the same side, or two would lie there. */
function bordered(
  { columns, rows }: Pick<Matrix, 'columns' | 'rows'>,
  block: Block,
  way: 'none' | 'all' | 'outer' | null,
  colour: string | undefined,
): readonly Row[] {
  const line = way === null ? undefined : way === 'none' ? 'none' : (colour ?? 'ink')
  return rows.map((row, y) => {
    if (y < block.top - 1 || y > block.bottom + 1) return row
    const looks = columns.flatMap(({ id: column }, x) => {
      const now = row.looks?.find((one) => one.column === column),
        [isAcross, isDown] = [x >= block.left && x <= block.right, y >= block.top && y <= block.bottom],
        lines: Partial<Record<Side, string | undefined>> = { ...now?.lines }
      if (isAcross && isDown) {
        const outer: readonly Side[] = [
          ...(y === block.top ? (['top'] as const) : []),
          ...(x === block.right ? (['right'] as const) : []),
          ...(y === block.bottom ? (['bottom'] as const) : []),
          ...(x === block.left ? (['left'] as const) : []),
        ]
        for (const side of way === 'outer' ? outer : sides) lines[side] = line
      } else if (isAcross && y === block.top - 1) lines.bottom = undefined
      else if (isAcross && y === block.bottom + 1) lines.top = undefined
      else if (isDown && x === block.left - 1) lines.right = undefined
      else if (isDown && x === block.right + 1) lines.left = undefined
      else return now ?? []
      const { lines: _lines, ...rest } = now ?? { column },
        own = Object.fromEntries(Object.entries(lines).filter(([, side]) => side !== undefined))
      const next = Object.keys(own).length === 0 ? rest : { ...rest, lines: own as Look['lines'] }
      return Object.keys(next).length > 1 ? next : []
    })
    return withLooks(row, looks)
  })
}
function withLooks({ looks: _looks, ...row }: Row, looks: readonly Look[]): Row {
  return looks.length === 0 ? row : { ...row, looks }
}
/** These rows or columns of one size, which together stay as large as they were, but for a rounding. */
function equal<Item, Key extends 'width' | 'height'>(
  list: readonly (Item & Readonly<Record<Key, number>>)[],
  key: Key,
  from: number,
  to: number,
) {
  const sum = list.slice(from, to + 1).reduce((all, one) => all + one[key], 0),
    share = Math.max(1, Math.round(sum / (to - from + 1)))
  return list.map((one, at) => (at < from || at > to || one[key] === share ? one : { ...one, [key]: share }))
}

export const styleBoardCells = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'styleBoardCells',
  role: 'editor',
  says: 'Set how a block of cells looks: fill, letters, alignment and borders. It also makes the rows or columns of the block equally large. null or false puts back how a cell looks by itself',
  stored: replaceTable,
  input: record({
    id: Schema.String,
    from: corner,
    to: Schema.optional(corner.annotate({ description: 'The opposite corner. Without it: one cell' })),
    fill: Schema.optional(Schema.NullOr(hex)),
    colour: Schema.optional(
      Schema.NullOr(hex).annotate({
        description: 'Of the letters. Without one they are dark or white, whichever reads better on the fill',
      }),
    ),
    bold: Schema.optional(Schema.Boolean),
    italic: Schema.optional(Schema.Boolean),
    underline: Schema.optional(Schema.Boolean),
    size: Schema.optional(
      Schema.NullOr(
        Schema.Finite.check(Schema.isGreaterThanOrEqualTo(smallestLetters), Schema.isLessThanOrEqualTo(largestLetters)),
      ).annotate({ description: 'Of the letters. 12 is usual. Rows get higher if one line would not fit' }),
    ),
    align: Schema.optional(Schema.NullOr(align)),
    vertical: Schema.optional(
      Schema.NullOr(vertical).annotate({ description: 'Where text stands in a high row. middle is usual' }),
    ),
    borders: Schema.optional(
      Schema.NullOr(Schema.Literals(['all', 'outer', 'none'])).annotate({
        description:
          'Lines around each cell, only around the block, or no lines there at all. null: the thin lines of the table',
      }),
    ),
    borderColour: Schema.optional(
      hex.annotate({ description: 'Goes with borders all or outer. Without it: the colour of the letters' }),
    ),
    equalWidths: Schema.optional(
      Schema.Literal(true).annotate({ description: 'The columns of the block get one width' }),
    ),
    equalHeights: Schema.optional(
      Schema.Literal(true).annotate({ description: 'The rows of the block get one height' }),
    ),
  }),
  example: {
    id: 'b_1',
    from: { row: 'r_1', column: 'c_1' },
    to: { row: 'r_1', column: 'c_3' },
    fill: '#ffe27a',
    bold: true,
  },
  resolve: (state, { id, from, to = from, borders, borderColour, equalWidths, equalHeights, ...given }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (table === undefined) return undefined
        const ends = (list: readonly { readonly id: string }[], first: string, last: string) =>
          [first, last].map((key) => list.findIndex((one) => one.id === key)).toSorted((a, b) => a - b)
        const [left = -1, right = -1] = ends(table.columns, from.column, to.column),
          [top = -1, bottom = -1] = ends(table.rows, from.row, to.row)
        if (Math.min(left, top) < 0) return undefined
        if (borderColour !== undefined && (borders == null || borders === 'none'))
          return refuse('invalid', 'A border colour goes with borders "all" or "outer"')
        const least = given.size == null ? 0 : Math.ceil((given.size * 4) / 3) + 4
        const looked = table.rows.map((row, y) => {
          if (y < top || y > bottom) return row
          const looks = table.columns.flatMap(({ id: column }, x) => {
            const now = row.looks?.find((one) => one.column === column)
            if (x < left || x > right) return now ?? []
            const next = Object.entries({ ...now, ...given, column }).filter(
              ([name, part]) =>
                part != null &&
                part !== false &&
                !(name === 'size' && part === 12) &&
                !(name === 'vertical' && part === 'middle'),
            )
            return next.length > 1 ? (Object.fromEntries(next) as Look) : []
          })
          return withLooks(row.height < least ? { ...row, height: least as typeof row.height } : row, looks)
        })
        const lined =
          borders === undefined
            ? looked
            : bordered(
                { ...table, rows: looked },
                withWholeCells(table, { top, bottom, left, right }),
                borders,
                borderColour,
              )
        return {
          ...table,
          columns: equalWidths ? equal(table.columns, 'width', left, right) : table.columns,
          rows: equalHeights ? equal(lined, 'height', top, bottom) : lined,
        }
      },
      { grows: true },
    ),
})
