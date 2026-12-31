import type { Command } from './frame-properties.tsx'
import type { Pull } from './table-model.ts'
import { names, type Range } from './table-range.ts'

/** A row or a column on the board, from where the table begins. */
export interface Span {
  readonly id: string
  readonly start: number
  readonly size: number
}
export interface Grid {
  readonly rows: readonly Span[]
  readonly columns: readonly Span[]
  readonly zoom: number
}
export const spans = (list: readonly { readonly id: string; readonly size: number }[]): readonly Span[] => {
  let start = 0
  return list.map(({ id, size }) => {
    const span = { id, start, size }
    start += size
    return span
  })
}
/** Where a dragged row or column would go: before this one of the list, or after all. */
function landing({ what, id, by }: Pull, { rows, columns, zoom }: Grid) {
  const list = what === 'moveColumn' ? columns : rows.filter((row) => row.id !== names),
    from = list.find((span) => span.id === id),
    middle = (from?.start ?? 0) + (from?.size ?? 0) / 2 + by / zoom,
    next = list.find((span) => span.start + span.size / 2 > middle && span.id !== id)
  const last = list.at(-1)
  return { line: next?.start ?? (last?.start ?? 0) + (last?.size ?? 0), before: next?.id ?? null }
}
/** The line that shows where the edge, row or column goes. */
export function lineOf(pull: Pull, grid: Grid): { readonly isUpright: boolean; readonly at: number } {
  const { what, id, by } = pull,
    { rows, columns, zoom } = grid
  if (what === 'moveColumn' || what === 'moveRow')
    return { isUpright: what === 'moveColumn', at: landing(pull, grid).line * zoom }
  const span = (what === 'width' ? columns : rows).find((one) => one.id === id)
  return { isUpright: what === 'width', at: ((span?.start ?? 0) + (span?.size ?? 0)) * zoom + by }
}
interface Finished {
  /** A row or a column that was pulled or only pressed is chosen. */
  readonly range?: Range
  readonly step?: readonly [edit: Command, says: string]
}
/** What letting go does to the table with this ID. */
export function finished(pull: Pull, grid: Grid, table: string): Finished {
  const { what, id, by } = pull,
    { rows, columns, zoom } = grid
  if (what === 'width' || what === 'height') {
    if (by === 0) return {}
    const size = (what === 'width' ? columns : rows).find((span) => span.id === id)?.size ?? 0,
      next = Math.round(Math.max(what === 'width' ? 28 : 20, size + by / zoom))
    return what === 'width'
      ? { step: [{ edit: 'setBoardColumn', id: table, column: id, width: next }, 'Change column width'] }
      : { step: [{ edit: 'resizeBoardRow', id: table, row: id, height: next }, 'Change row height'] }
  }
  const isColumn = what === 'moveColumn',
    range = isColumn
      ? { at: { row: rows[0]?.id ?? '', column: id }, to: { row: rows.at(-1)?.id ?? '', column: id } }
      : { at: { row: id, column: columns[0]?.id ?? '' }, to: { row: id, column: columns.at(-1)?.id ?? '' } }
  if (Math.abs(by) < 4) return { range }
  const { before } = landing(pull, grid),
    list = isColumn ? columns : rows
  if (list[list.findIndex((span) => span.id === id) + 1]?.id === (before ?? undefined)) return { range }
  return isColumn
    ? { range, step: [{ edit: 'moveBoardColumn', id: table, column: id, before }, 'Move column'] }
    : { range, step: [{ edit: 'moveBoardRow', id: table, row: id, before }, 'Move row'] }
}
