import { type Shown, shownTable, type Value } from './formula/results.ts'
import { type Filter, headingOf, type Matrix } from './matrix.ts'
import { mergedBlocks } from './merges.ts'
import { lastBeforeTotals } from './totals.ts'

const isEmpty = (value: Value): boolean => value === null || String(value).trim() === ''
const plain = (value: Value | undefined): string =>
  String(value ?? '')
    .trim()
    .toLowerCase()
function matches(said: Value, { test, value }: Filter): boolean {
  if (test === 'empty') return isEmpty(said)
  if (test === 'contains') return plain(said).includes(plain(value))
  if (test === 'is') return plain(said) === plain(value)
  if (typeof said !== 'number' || typeof value !== 'number') return false
  return test === 'larger' ? said > value : said < value
}

/** The last row before the totals at the bottom. */
const lastTested = ({ footer, rows }: Matrix): number =>
  footer === true ? rows.length - 2 : lastBeforeTotals(rows, 0, rows.length - 1)

const none: ReadonlySet<string> = new Set()
const known = new WeakMap<Matrix, ReadonlySet<string>>()
/**
 * The rows that a filter takes out of sight. Totals at the bottom and rows without anything in them stay, so that
 * there is something to add to. Rows that are merged with each other come and go together.
 */
export function hiddenRows(table: Matrix): ReadonlySet<string> {
  const { filter, rows, columns } = table
  if (filter === undefined || table.plot !== undefined) return none
  const before = known.get(table)
  if (before !== undefined) return before
  const shown = shownTable(table),
    last = lastTested(table)
  const places = filter.map((one) => ({ one, at: columns.findIndex(({ id }) => id === one.column) }))
  const isKept = (down: number): boolean => {
    const cells = shown.rows[down]?.cells ?? []
    return down > last || cells.every(isEmpty) || places.every(({ one, at }) => matches(cells[at] ?? null, one))
  }
  const kept = rows.map((_, down) => isKept(down))
  for (const { top, bottom } of mergedBlocks(table))
    if (kept.slice(top, bottom + 1).includes(true)) kept.fill(true, top, bottom + 1)
  const hidden = new Set(rows.filter((_, down) => kept[down] === false).map(({ id }): string => id))
  known.set(table, hidden)
  return hidden
}
const inSight = new WeakMap<Matrix, { readonly table: Matrix; readonly shown: Shown }>()
/** A table without its hidden rows, and what it says. The results of its formulas are still those of all rows. */
export function seenTable(table: Matrix): { readonly table: Matrix; readonly shown: Shown } {
  const hidden = hiddenRows(table)
  if (hidden.size === 0) return { table, shown: shownTable(table) }
  const before = inSight.get(table)
  if (before !== undefined) return before
  const shown = shownTable(table),
    isSeen = ({ id }: { readonly id: string }) => !hidden.has(id),
    seen = {
      table: { ...table, rows: table.rows.filter(isSeen) },
      shown: { ...shown, rows: shown.rows.filter(isSeen) },
    }
  inSight.set(table, seen)
  return seen
}

/** The strip below a table with a filter, which says that there are more rows. */
export const filterHeight = 24
export function tableSize(table: Matrix) {
  const { rows } = seenTable(table).table
  return {
    width: table.columns.reduce((sum, column) => sum + column.width, 0),
    height:
      headingOf(table) +
      rows.reduce((sum, row) => sum + row.height, 0) +
      (table.filter === undefined || table.plot !== undefined ? 0 : filterHeight),
  }
}
const testWords = { contains: 'contains', is: 'is', empty: 'is empty', larger: 'larger than', smaller: 'smaller than' }
/** Such as "3 of 8 rows. Orders larger than 100". Totals at the bottom do not count. */
export function filterSays(table: Matrix): string | undefined {
  if (table.filter === undefined) return undefined
  const all = lastTested(table) + 1,
    by = table.filter.map(({ column, test, value }) =>
      [
        table.columns.find(({ id }) => id === column)?.label,
        testWords[test],
        ...(test === 'empty' ? [] : [value]),
      ].join(' '),
    )
  return `${all - hiddenRows(table).size} of ${all} rows. ${by.join(', and ')}`
}
