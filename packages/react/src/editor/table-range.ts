import {
  type Block,
  blockAt,
  cellAsTyped,
  headingOf,
  isCovered,
  mergedBlocks,
  seenTable,
  withWholeCells,
} from '@agent-whiteboard/engine'
import { type CopiedCells, packedCells, shifted, unpackedCells } from './cell-clipboard.ts'
import { type Cell, cellOf } from './cells.ts'
import type { Box } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

export type Table = NonNullable<WorldFrame['matrix']>
/** The row of column names, which has no ID of its own. */
export const names = 'names'
interface Corner {
  readonly row: string
  readonly column: string
}
export interface Range {
  /** Where writing starts. */
  readonly at: Corner
  readonly to: Corner
}
export type Look = Omit<Extract<Command, { edit: 'styleBoardCells' }>, 'edit' | 'id' | 'from' | 'to'>

export const rowsOf = (table: Table): readonly string[] => [
  ...(headingOf(table) === 0 ? [] : [names]),
  ...seenTable(table).table.rows.map((row) => row.id),
]
export function firstCell(table: Table): Range | undefined {
  const row = seenTable(table).table.rows[0]?.id,
    column = table.columns[0]?.id
  return row === undefined || column === undefined ? undefined : { at: { row, column }, to: { row, column } }
}

/** Where a cell lies in its table. */
export function cellBox(whole: Table, at: Range['at']): Box {
  const { table } = seenTable(whole)
  const row = table.rows.findIndex((one) => one.id === at.row),
    column = table.columns.findIndex((one) => one.id === at.column),
    block = row < 0 ? undefined : blockAt(table, row, column)
  if (block !== undefined && (block.top !== row || block.left !== column))
    return cellBox(whole, { row: table.rows[block.top]?.id ?? '', column: table.columns[block.left]?.id ?? '' })
  const upTo = (sizes: readonly number[]) => sizes.reduce((sum, size) => sum + size, 0)
  return {
    x: upTo(table.columns.slice(0, Math.max(0, column)).map((one) => one.width)),
    y: row < 0 ? 0 : headingOf(table) + upTo(table.rows.slice(0, row).map((one) => one.height)),
    width:
      block === undefined
        ? (table.columns[column]?.width ?? 0)
        : upTo(table.columns.slice(block.left, block.right + 1).map((one) => one.width)),
    height:
      block === undefined
        ? (table.rows[row]?.height ?? headingOf(table))
        : upTo(table.rows.slice(block.top, block.bottom + 1).map((one) => one.height)),
  }
}
const touch = (a: Block, b: Block): boolean =>
  a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
/** How many rows of names come before the first row with cells. */
const namesAbove = (table: Table): number => (headingOf(table) === 0 ? 0 : 1)
/** The merged cell at a place, counted with the row of names, or the place alone. */
function wholeAt(table: Table, row: number, column: number): Block {
  const above = namesAbove(table),
    block = row < above ? undefined : blockAt(table, row - above, column)
  return block === undefined
    ? { top: row, bottom: row, left: column, right: column }
    : { ...block, top: block.top + above, bottom: block.bottom + above }
}
/** The cells between two corners, and what can be done with them. Nothing if somebody deleted one of the corners. */
export function chosenCells(id: string, whole: Table, { at, to }: Range) {
  // Rows that a filter hides are neither chosen nor changed.
  const { table, shown } = seenTable(whole),
    /** Where a row in sight stands among all of them. */
    placeOf = (row: number) => (table === whole ? row : whole.rows.findIndex((one) => one.id === table.rows[row]?.id))
  const rows = rowsOf(table),
    columns = table.columns.map((column) => column.id as string),
    above = namesAbove(table)
  const [givenRow, toRow] = [rows.indexOf(at.row), rows.indexOf(to.row)],
    [givenColumn, toColumn] = [columns.indexOf(at.column), columns.indexOf(to.column)]
  if (Math.min(givenRow, toRow, givenColumn, toColumn) < 0) return undefined
  const here = wholeAt(table, givenRow, givenColumn),
    there = wholeAt(table, toRow, toColumn),
    [atRow, atColumn] = [here.top, here.left]
  const raw = {
    top: Math.min(here.top, there.top),
    bottom: Math.max(here.bottom, there.bottom),
    left: Math.min(here.left, there.left),
    right: Math.max(here.right, there.right),
  }
  /** The chosen cells without the row of names, whose merged cells are all complete. */
  const body =
      raw.bottom < above
        ? undefined
        : withWholeCells(table, { ...raw, top: Math.max(raw.top, above) - above, bottom: raw.bottom - above }),
    box =
      body === undefined
        ? raw
        : { ...body, top: raw.top < above ? raw.top : body.top + above, bottom: body.bottom + above }
  const hasNames = box.top < above,
    first = columns[box.left] ?? '',
    top = rows[hasNames ? box.top + 1 : box.top],
    merged =
      body === undefined
        ? []
        : mergedBlocks(table).filter(
            (one) =>
              one.top >= body.top && one.bottom <= body.bottom && one.left >= body.left && one.right <= body.right,
          ),
    isUnder = (row: number, column: number) => row >= above && isCovered(table, row - above, column)
  const values = (read: (cells: Table['rows'][number], row: number) => readonly Cell[]): readonly (readonly Cell[])[] =>
    rows.slice(box.top, box.bottom + 1).map((key, down) => {
      const row = table.rows[box.top + down - above],
        cells: readonly Cell[] =
          key === names
            ? table.columns.map((column) => column.label)
            : row === undefined
              ? []
              : read(row, box.top + down - above)
      return cells.slice(box.left, box.right + 1)
    })
  const typed = () => values(({ cells }) => cells.map((cell) => cellAsTyped(cell, whole)))
  /** Rows of values from the first chosen cell down. */
  const filled = (cells: readonly (readonly Cell[])[]): readonly Command[] => {
    if (top === undefined) return []
    const [heads = []] = cells,
      values = hasNames ? cells.slice(1) : cells,
      headings = hasNames ? { headings: heads.map((cell) => String(cell ?? '')) } : {}
    if (table === whole) return [{ edit: 'fillBoardCells', id, row: top, column: first, values, ...headings }]
    const start = table.rows.findIndex((one) => one.id === top)
    return [
      ...(hasNames ? [{ edit: 'fillBoardCells', id, row: top, column: first, values: [], ...headings } as const] : []),
      ...values.map((line, down): Command => {
        const row = table.rows[start + down]?.id
        return row === undefined
          ? { edit: 'insertBoardRow', id, cells: [...Array.from({ length: box.left }, () => null), ...line] }
          : { edit: 'fillBoardCells', id, row, column: first, values: [line] }
      }),
    ]
  }
  /** Whether no hidden rows lie between the chosen ones. */
  const isUnbroken = body === undefined || placeOf(body.bottom) - placeOf(body.top) === body.bottom - body.top
  const corners = body && {
    from: { row: table.rows[body.top]?.id ?? '', column: columns[body.left] ?? '' },
    to: { row: table.rows[body.bottom]?.id ?? '', column: columns[body.right] ?? '' },
  }
  const size = body === undefined ? 0 : (body.bottom - body.top + 1) * (body.right - body.left + 1),
    covered = merged.reduce((sum, one) => sum + (one.bottom - one.top + 1) * (one.right - one.left + 1) - 1, 0)
  /** The same merged cells where a block is pasted, if there is room for them. */
  const mergesAt = (merges: readonly Block[], down: number, across: number): readonly Command[] => {
    const start = { top: box.top - above, left: box.left },
      target = { ...start, bottom: start.top + down - 1, right: start.left + across - 1 }
    if (hasNames || mergedBlocks(table).some((one) => touch(one, target))) return []
    return merges.flatMap((one): readonly Command[] => {
      const [row, column] = [table.rows[start.top + one.top]?.id, columns[start.left + one.left]],
        [toRow, toColumn] = [table.rows[start.top + one.bottom]?.id, columns[start.left + one.right]]
      return row === undefined || column === undefined || toRow === undefined || toColumn === undefined
        ? []
        : [{ edit: 'mergeBoardCells', id, from: { row, column }, to: { row: toRow, column: toColumn } }]
    })
  }
  return {
    ...box,
    atRow,
    atColumn,
    /** The cell that is written in, which may be a merged one, and the one that the choice reaches to. */
    here,
    there,
    /** Without the row of names, which can be neither moved nor deleted. */
    rowIds: rows.slice(hasNames ? box.top + 1 : box.top, box.bottom + 1),
    columnIds: columns.slice(box.left, box.right + 1),
    /** A merged cell counts once. */
    count: size - covered + (hasNames ? box.right - box.left + 1 : 0),
    copied: (isCut = false) => {
      const copied: CopiedCells = {
        typed: typed(),
        shown: values((_, row) => shown.rows[row]?.cells ?? []),
        row: hasNames ? -1 : placeOf(box.top - above),
        column: box.left,
        merges: merged.map((one) => ({
          top: one.top + above - box.top,
          bottom: one.bottom + above - box.top,
          left: one.left - box.left,
          right: one.right - box.left,
        })),
        isCut,
      }
      return packedCells(copied)
    },
    /** The column names stay: a column without one could not be told apart in a chart. */
    cleared: (): readonly Command[] => {
      const cells = typed().slice(hasNames ? 1 : 0)
      return cells.length === 0 || top === undefined
        ? []
        : filled([...(hasNames ? [[]] : []), ...cells.map((row) => row.map(() => null))])
    },
    /** One value goes into all of the cells. More go in from the top left, and then those are chosen. */
    pasted: (clipboard: { readonly html: string; readonly text: string }) => {
      const { cells, merges, from } = unpackedCells(clipboard),
        [[one] = []] = cells,
        across = Math.max(...cells.map((row) => row.length)),
        [down, right] =
          from === undefined ? [0, 0] : [(hasNames ? -1 : placeOf(box.top - above)) - from.row, box.left - from.column]
      if (cells.length === 1 && across === 1 && one !== undefined) {
        const all = typed().map((row, y) =>
          row.map((_, x) =>
            isUnder(box.top + y, box.left + x) ? null : from === undefined ? one : shifted(one, right + x, down + y),
          ),
        )
        return { edits: filled(all), range: undefined }
      }
      const last = { row: rows[box.top + cells.length - 1], column: columns[box.left + across - 1] }
      const range: Range | undefined =
        last.row === undefined || last.column === undefined
          ? undefined
          : {
              at: { row: rows[box.top] ?? '', column: first },
              to: { row: last.row, column: last.column },
            }
      return {
        edits: [
          ...filled(cells.map((row) => row.map((cell) => shifted(cell, right, down)))),
          ...mergesAt(merges, cells.length, across),
        ],
        range,
      }
    },
    styled: (look: Look): readonly Command[] =>
      corners === undefined || body === undefined
        ? []
        : isUnbroken
          ? [{ edit: 'styleBoardCells', id, ...corners, ...look }]
          : table.rows.slice(body.top, body.bottom + 1).map(({ id: row }) => ({
              ...{ edit: 'styleBoardCells', id, ...look },
              ...{ from: { row, column: corners.from.column }, to: { row, column: corners.to.column } },
            })),
    /** Nothing if there is no more than one cell, or if the names of columns are chosen too. */
    merging: (): readonly Command[] =>
      corners === undefined || hasNames || !isUnbroken || size - covered < 2
        ? []
        : [{ edit: 'mergeBoardCells', id, ...corners }],
    unmerging: (): readonly Command[] =>
      corners === undefined || merged.length === 0 ? [] : [{ edit: 'unmergeBoardCells', id, ...corners }],
  }
}
export const isAFormula = (cell: Table['rows'][number]['cells'][number] | undefined): boolean =>
  typeof cell === 'object' && cell !== null
/** What stands in a cell, as somebody would type it. */
export function typedIn(table: Table, { row, column }: Corner): string {
  const at = table.columns.findIndex((one) => one.id === column)
  return row === names
    ? (table.columns[at]?.label ?? '')
    : String(cellAsTyped(table.rows.find((one) => one.id === row)?.cells[at] ?? null, table) ?? '')
}
export const written = (id: string, { row, column }: Corner, text: string): Command =>
  row === names
    ? { edit: 'setBoardColumn', id, column, label: text }
    : { edit: 'setBoardCell', id, row, column, value: cellOf(text) }
