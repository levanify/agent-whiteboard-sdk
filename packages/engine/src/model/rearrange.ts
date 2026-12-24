import { refuse } from '../kernel/define/refusal.ts'
import { changeCells } from './formula/references.ts'
import type { Cell, Matrix } from './matrix.ts'
import { type Block, mergedBlocks } from './merges.ts'

type Ends = readonly [string, string]
type Places = ReadonlyMap<string, number>
interface Named {
  readonly id: string
}
const placesOf = (list: readonly Named[]): Places => new Map(list.map(({ id }, at) => [id, at]))

/**
 * The new ends of a run of rows or columns. It loses those that were deleted or moved out of it, and it takes in what
 * came between its ends. Nothing is left if all of it was deleted.
 */
function endsAfter(before: readonly Named[], after: Places, [first, last]: Ends, moved?: string): Ends | undefined {
  const [from, to] = [first, last].map((id) => before.findIndex((one) => one.id === id))
  if (from === undefined || to === undefined || from < 0 || to < 0) return [first, last]
  const kept = before.slice(Math.min(from, to), Math.max(from, to) + 1).filter(({ id }) => after.has(id)),
    still = kept.filter(({ id }) => id !== moved),
    held = (still.length === 0 ? kept : still).map(({ id }) => after.get(id) ?? 0)
  if (held.length === 0) return undefined
  let low = Math.min(...held),
    high = Math.max(...held)
  const at = kept.some(({ id }) => id === moved) ? after.get(moved ?? '') : undefined
  if (at === low - 1) low = at
  if (at === high + 1) high = at
  const ids = [...after.keys()],
    ends = [ids[low] ?? first, ids[high] ?? last] as const
  return from <= to ? ends : [ends[1], ends[0]]
}
/** The formulas with ranges that still cover the same cells. */
function withRanges(rows: Matrix['rows'], columnEnds: (ends: Ends) => Ends, rowEnds: (ends: Ends) => Ends) {
  const change = (cell: Cell): Cell => {
    if (typeof cell !== 'object' || cell === null || !cell.formula.includes(':')) return cell
    const formula = changeCells(cell.formula, {
      columns: (...ends) => columnEnds(ends),
      rows: (...ends) => rowEnds(ends),
    })
    return formula === cell.formula ? cell : { formula: formula as typeof cell.formula }
  }
  return rows.map((row) => ({ ...row, cells: row.cells.map(change) }))
}
const same = (ends: Ends): Ends => ends

type Row = Matrix['rows'][number]
const lookOf = (row: Row | undefined, column: string | undefined) => row?.looks?.find((one) => one.column === column)
/** Writes what stood in one cell, and how it looked, into another. */
function carried(row: Row, at: number, column: string | undefined, cell: Cell, look: ReturnType<typeof lookOf>): Row {
  const { looks: before = [], ...rest } = row,
    looks = before.filter((one) => one.column !== column)
  if (look !== undefined && column !== undefined) looks.push({ ...look, column: column as typeof look.column })
  return { ...rest, cells: row.cells.with(at, cell), ...(looks.length === 0 ? {} : { looks }) }
}

/** A table after some of its rows or columns are deleted. Merged cells and ranges get smaller, and keep what they say. */
export function without(
  table: Matrix,
  way: 'rows' | 'columns',
  id: string,
): Pick<Matrix, 'columns' | 'rows' | 'merges'> {
  const isRow = way === 'rows',
    gone = table[way].findIndex((one) => one.id === id)
  let rows = table.rows
  // What a merged cell says stands in its first cell. If that one goes, the next one takes it over.
  for (const { top, bottom, left, right } of mergedBlocks(table)) {
    const isFirst = isRow ? gone === top && bottom > top : gone === left && right > left
    if (!isFirst) continue
    const [toRow, toColumn] = isRow ? [top + 1, left] : [top, left + 1],
      target = rows[toRow],
      cell = rows[top]?.cells[left] ?? null,
      look = lookOf(rows[top], table.columns[left]?.id)
    if (target !== undefined)
      rows = rows.with(toRow, carried(target, toColumn, table.columns[toColumn]?.id, cell, look))
  }
  const columns = isRow ? table.columns : table.columns.toSpliced(gone, 1)
  rows = isRow
    ? rows.toSpliced(gone, 1)
    : rows.map(({ looks, ...row }) => {
        const kept = looks?.filter((look) => look.column !== id) ?? []
        return { ...row, cells: row.cells.toSpliced(gone, 1), ...(kept.length === 0 ? {} : { looks: kept }) }
      })
  const after = placesOf(isRow ? rows : columns),
    ends = (given: Ends) => endsAfter(table[way], after, given)
  const merges = (table.merges ?? []).flatMap((merge) => {
    const next = ends(isRow ? [merge.row, merge.toRow] : [merge.column, merge.toColumn])
    if (next === undefined) return []
    const [first, last] = next,
      one = (
        isRow ? { ...merge, row: first, toRow: last } : { ...merge, column: first, toColumn: last }
      ) as typeof merge
    return one.row === one.toRow && one.column === one.toColumn ? [] : [one]
  })
  const kept = (given: Ends) => ends(given) ?? given
  return {
    columns,
    rows: withRanges(rows, isRow ? same : kept, isRow ? kept : same),
    ...(merges.length === 0 ? {} : { merges }),
  }
}

/** Why a row or a column cannot be moved to a place, if merged cells are in the way. */
function inTheWay(blocks: readonly Block[], way: 'rows' | 'columns', from: number, to: number) {
  const name = way === 'rows' ? 'row' : 'column'
  const endsOf = (block: Block) => (way === 'rows' ? [block.top, block.bottom] : [block.left, block.right])
  for (const block of blocks) {
    const [first = 0, last = 0] = endsOf(block)
    if (first === last) continue
    if (from >= first && from <= last)
      return refuse('invalid', `Part of this ${name} is merged with the ${name} beside it. Unmerge those cells first`)
    // "to" counts the places between the others, without the one that moves.
    const [low, high] = [first, last].map((at) => (at > from ? at - 1 : at))
    if (low !== undefined && high !== undefined && to > low && to <= high)
      return refuse('invalid', `Cells are merged across that place. Unmerge them first, or move the ${name} elsewhere`)
  }
  return undefined
}
/** A table with one of its rows or columns in another place. "to" counts the others. */
export function moved(table: Matrix, way: 'rows' | 'columns', from: number, to: number) {
  const problem = inTheWay(mergedBlocks(table), way, from, to),
    id = table[way][from]?.id
  if (problem !== undefined) return problem
  const shift = <Item>(list: readonly Item[]): readonly Item[] => {
    const [one] = list.slice(from, from + 1)
    return one === undefined ? list : list.toSpliced(from, 1).toSpliced(to, 0, one)
  }
  const isRow = way === 'rows',
    columns = isRow ? table.columns : shift(table.columns),
    rows = isRow ? shift(table.rows) : table.rows.map((row) => ({ ...row, cells: shift(row.cells) }))
  const after = placesOf(isRow ? rows : columns),
    ends = (given: Ends) => endsAfter(table[way], after, given, id) ?? given
  return { ...table, columns, rows: withRanges(rows, isRow ? same : ends, isRow ? ends : same) }
}
/**
 * A table with its rows in another order. A range over several rows keeps its place, so that a sum of a column
 * stays one. A range within one row goes where that row goes.
 */
export function reordered(table: Matrix, rows: Matrix['rows']): Matrix {
  const before = placesOf(table.rows),
    place = (id: string) => rows[before.get(id) ?? -1]?.id ?? id
  return {
    ...table,
    rows: withRanges(rows, same, (ends) => (ends[0] === ends[1] ? ends : [place(ends[0]), place(ends[1])])),
  }
}
