import { isDark } from '../../layout/ink.ts'
import { widthOf, wrapped } from '../../layout/measure.ts'
import { headingOf, type MatrixInput, mostColumns, mostMerges, mostRows } from '../../model/matrix.ts'
import { type Block, touches } from '../../model/merges.ts'
import type { Notes } from '../notes.ts'
import { isNumber } from '../table.ts'
import { mixed } from './colours.ts'

export interface Cell {
  readonly value: string | number | null
  readonly fill?: string | undefined
  readonly bold?: boolean | undefined
  readonly align?: 'left' | 'center' | 'right' | undefined
}
interface Cells {
  readonly rows: readonly (readonly Cell[])[]
  readonly widths: readonly number[]
  readonly heights?: readonly number[]
  /** The names of the columns. Without them the first row stands at the top as any other row does. */
  readonly headings?: readonly string[] | undefined
  /** How much there was, if not all of it was read. */
  readonly whole?: { readonly across: number; readonly down: number } | undefined
  /** Merged cells, by the places of their rows and columns. */
  readonly merges?: readonly Block[] | undefined
}
const mostLetters = 2_000

/** A cell with what a person wrote in a document. A number that a computer could have written is one. */
export function writtenCell(text: string, look: Omit<Cell, 'value'> = {}): Cell {
  const said = text.trim()
  if (said === '') return { ...look, value: null }
  return isNumber(said) ? { ...look, align: look.align ?? 'left', value: Number(said) } : { ...look, value: said }
}

/** The merged cells that a table can have: whole ones of two cells or more, and none on another. */
function blocksIn(
  merges: readonly Block[],
  { down, across }: { readonly down: number; readonly across: number },
  notes: Notes,
): readonly Block[] {
  const kept: Block[] = []
  for (const one of merges) {
    const block = { ...one, bottom: Math.min(one.bottom, down - 1), right: Math.min(one.right, across - 1) }
    if (block.top > block.bottom || block.left > block.right) continue
    if (block.top === block.bottom && block.left === block.right) continue
    if (kept.length >= mostMerges || kept.some((other) => touches(other, block)))
      notes.add('Merged cells of a table are single ones')
    else kept.push(block)
  }
  return kept
}
/** A table of a board with as much of these cells as it can hold. */
export function tableFrom({ rows, widths, heights = [], headings, whole, merges = [] }: Cells, notes: Notes) {
  const across = whole?.across ?? rows.reduce((most, row) => Math.max(most, row.length), headings?.length ?? 0),
    down = whole?.down ?? rows.length
  if (across === 0) return undefined
  if (across > mostColumns)
    notes.add(`Only the first ${mostColumns} of ${across} columns are here, because a table holds no more`)
  if (down > mostRows) notes.add(`Only the first ${mostRows} of ${down} rows are here, because a table holds no more`)
  const cut = (value: Cell['value']): Cell['value'] => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
    if (value === null || value.length <= mostLetters) return value?.toWellFormed() ?? null
    notes.add(`A cell is cut after ${mostLetters} letters`)
    return value.slice(0, mostLetters).toWellFormed()
  }
  const fillOf = (fill: string): string => {
    if (!isDark(fill)) return fill
    notes.add('Dark cells of a table are lighter, because its letters are dark')
    return mixed(fill, '#ffffff', 0.25)
  }
  const named = headings ?? (rows[0] ?? []).map(({ value }) => String(value ?? ''))
  const columns = Array.from({ length: Math.min(across, mostColumns) }, (_, index) => {
    const label = (named[index] ?? '').trim().slice(0, 256).toWellFormed() || `Column ${index + 1}`,
      // Letters here are larger than in most sheets, and a heading takes one line.
      needed = headings === undefined ? 24 : Math.min(240, widthOf(label, 12, true) + 20)
    return { id: `c_${index + 1}`, label, width: Math.max(needed, widths[index] ?? 120) }
  })
  const size = { down: Math.max(1, Math.min(rows.length, mostRows)), across: columns.length },
    blocks = blocksIn(merges, size, notes),
    blockOn = new Map<string, Block>()
  for (const block of blocks)
    for (let down = block.top; down <= block.bottom; down++)
      for (let across = block.left; across <= block.right; across++) blockOn.set(`${down} ${across}`, block)
  const isUnder = (down: number, across: number): boolean => {
    const block = blockOn.get(`${down} ${across}`)
    return block !== undefined && (block.top !== down || block.left !== across)
  }
  const body = (rows.length === 0 ? [[]] : rows.slice(0, mostRows)).map((row: readonly Cell[], down) => {
    const cells = columns.map((_, index) => (isUnder(down, index) ? null : cut(row[index]?.value ?? null))),
      looks = columns.flatMap(({ id }, index) => {
        const { fill, bold, align } = row[index] ?? {}
        return fill === undefined && bold !== true && align === undefined
          ? []
          : [
              {
                column: id,
                ...(fill === undefined ? {} : { fill: fillOf(fill) }),
                ...(bold === true ? { bold: true as const } : {}),
                ...(align === undefined ? {} : { align }),
              },
            ]
      })
    const lines = cells.map((value, index) => {
      const { top, bottom, left, right } = blockOn.get(`${down} ${index}`) ?? {
        top: 0,
        bottom: 0,
        left: index,
        right: index,
      }
      if (value === null || bottom > top) return 1
      const width = columns.slice(left, right + 1).reduce((sum, column) => sum + column.width, 0)
      return wrapped(String(value), Math.max(8, width - 16), 100, 12, true).length
    })
    return {
      id: `r_${down + 1}`,
      height: Math.max(28, heights[down] ?? 0, Math.max(...lines) * 16 + 8),
      cells,
      ...(looks.length === 0 ? {} : { looks }),
    }
  })
  const matrix = {
    columns,
    rows: body,
    ...(headings === undefined ? { heading: false as const } : {}),
    ...(blocks.length === 0
      ? {}
      : {
          merges: blocks.map(({ top, bottom, left, right }) => ({
            row: `r_${top + 1}`,
            column: `c_${left + 1}`,
            toRow: `r_${bottom + 1}`,
            toColumn: `c_${right + 1}`,
          })),
        }),
  } satisfies MatrixInput
  return {
    matrix,
    width: columns.reduce((sum, column) => sum + column.width, 0),
    height: headingOf(matrix) + body.reduce((sum, row) => sum + row.height, 0),
  }
}
