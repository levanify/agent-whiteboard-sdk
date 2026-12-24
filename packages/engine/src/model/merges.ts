import { cellName } from './formula/references.ts'

interface Named {
  readonly id: string
}
interface Table {
  readonly columns: readonly Named[]
  readonly rows: readonly (Named & { readonly cells: readonly unknown[] })[]
  readonly merges?:
    | readonly { readonly row: string; readonly column: string; readonly toRow: string; readonly toColumn: string }[]
    | undefined
}
/** Merged cells by the places of their rows and columns, ends included. */
export interface Block {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}
const placesOf = (list: readonly Named[]) => new Map<string, number>(list.map(({ id }, at) => [id, at]))
const areaOf = ({ top, bottom, left, right }: Block): number => (bottom - top + 1) * (right - left + 1)
const blocks = new WeakMap<object, { readonly table: Table; readonly found: readonly Block[] }>()

/** Nothing for a merge that does not fit the table, which the table itself does not allow. */
export function mergedBlocks(table: Table): readonly Block[] {
  if (table.merges === undefined) return []
  const known = blocks.get(table.merges)
  if (known?.table.columns === table.columns && known.table.rows === table.rows) return known.found
  const [columns, rows] = [placesOf(table.columns), placesOf(table.rows)]
  const found = table.merges.flatMap(({ row, column, toRow, toColumn }): readonly Block[] => {
    const [top, bottom, left, right] = [rows.get(row), rows.get(toRow), columns.get(column), columns.get(toColumn)]
    return top === undefined || bottom === undefined || left === undefined || right === undefined
      ? []
      : [{ top, bottom, left, right }]
  })
  blocks.set(table.merges, { table, found })
  return found
}
export const isIn = (row: number, column: number, { top, bottom, left, right }: Block): boolean =>
  row >= top && row <= bottom && column >= left && column <= right
export const touches = (a: Block, b: Block): boolean =>
  a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
/** The merged cell that this one is part of. */
export const blockAt = (table: Table, row: number, column: number): Block | undefined =>
  mergedBlocks(table).find((block) => isIn(row, column, block))
/** A cell that a merged one stands over. Only the first one of a merged cell has anything in it. */
export function isCovered(table: Table, row: number, column: number): boolean {
  const block = blockAt(table, row, column)
  return block !== undefined && (block.top !== row || block.left !== column)
}
/** As much larger as it takes to hold each merged cell completely. */
export function withWholeCells(table: Table, block: Block): Block {
  let whole = block
  for (;;) {
    const parts = [whole, ...mergedBlocks(table).filter((one) => touches(one, whole))],
      next = {
        top: Math.min(...parts.map(({ top }) => top)),
        bottom: Math.max(...parts.map(({ bottom }) => bottom)),
        left: Math.min(...parts.map(({ left }) => left)),
        right: Math.max(...parts.map(({ right }) => right)),
      }
    if (areaOf(next) === areaOf(whole)) return next
    whole = next
  }
}
/** Merged cells are whole blocks of two cells or more that lie apart, and nothing is written under them. */
export function areMergesSound(table: Table): boolean {
  const found = mergedBlocks(table),
    taken = new Set<string>()
  if (found.length !== (table.merges?.length ?? 0)) return false
  for (const block of found) {
    if (block.bottom < block.top || block.right < block.left || areaOf(block) < 2) return false
    for (let row = block.top; row <= block.bottom; row++)
      for (let column = block.left; column <= block.right; column++) {
        const key = `${row} ${column}`,
          isFirst = row === block.top && column === block.left
        if (taken.has(key) || (!isFirst && table.rows[row]?.cells[column] !== null)) return false
        taken.add(key)
      }
  }
  return true
}
/** The first cell with something in it that a merged one would hide, and the cell to write in instead, as B2. */
export function hiddenCell(table: Table): { readonly cell: string; readonly under: string } | undefined {
  for (const { top, bottom, left, right } of mergedBlocks(table))
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++)
        if ((row > top || column > left) && table.rows[row]?.cells[column] !== null)
          return { cell: cellName(column, row), under: cellName(left, top) }
  return undefined
}
