import type { Matrix } from '../matrix.ts'
import { isCovered, mergedBlocks } from '../merges.ts'
import { type Sheet, workOut } from './functions.ts'
import { type Cell, type Node, parse } from './parse.ts'
import { cellName } from './references.ts'
import { Fault, type Known, longestText, type Raw, textOf } from './value.ts'

export type Value = string | number | null
type Row = Matrix['rows'][number]
/** A table as a reader sees it, with a result in place of each formula. */
export interface Shown extends Omit<Matrix, 'rows'> {
  readonly rows: readonly (Omit<Row, 'cells'> & { readonly cells: readonly Value[] })[]
  /** The formulas without a result, by row and column: "r_1/c_2". Their cells hold the same words. */
  readonly faults: ReadonlyMap<string, string>
}
/** How much is read and worked out for one table, so that no formula can keep a server or a browser busy. */
const mostWork = 2_000_000
const none: ReadonlyMap<string, string> = new Map()
const known = new WeakMap<Matrix, { readonly shown: Shown; readonly work: number }>()
const tooMuch = () => new Fault('Too much to work out')

interface Entry {
  readonly place: number
  readonly node: Node
  /** The formulas that have to be worked out before this one. */
  readonly needs: Set<number>
  readonly neededBy: number[]
}

export function shownTable(table: Matrix): Shown {
  return tableAndWork(table).shown
}
/** How much is read and worked out for this table. A table without formulas is no work. */
export const workIn = (table: Matrix): number => tableAndWork(table).work

function tableAndWork(table: Matrix) {
  const before = known.get(table)
  if (before !== undefined) return before
  const hasFormula = table.rows.some(({ cells }) => cells.some((cell) => typeof cell === 'object' && cell !== null)),
    made = hasFormula ? workedOut(table) : { shown: { ...table, faults: none } as Shown, work: 0 }
  known.set(table, made)
  return made
}

function workedOut(table: Matrix) {
  const { columns, rows } = table,
    across = columns.length,
    [columnAt, rowAt] = [columns, rows].map((list) => new Map<string, number>(list.map(({ id }, at) => [id, at])))
  const place = ({ column, row }: Cell): number | undefined => {
    const [x, y] = [columnAt?.get(column), rowAt?.get(row)]
    return x === undefined || y === undefined ? undefined : (first.get(y * across + x) ?? y * across + x)
  }
  /** A merged cell is one cell, whichever of its places a formula names. */
  const first = new Map<number, number>()
  for (const { top, bottom, left, right } of mergedBlocks(table))
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) first.set(y * across + x, top * across + left)
  /** The places in a range, or nothing if a corner is gone. They are only listed while there is work left. */
  function within(from: Cell, to: Cell): readonly number[] | undefined {
    const ends = [columnAt?.get(from.column), columnAt?.get(to.column), rowAt?.get(from.row), rowAt?.get(to.row)]
    const [a, b, c, d] = ends
    if (a === undefined || b === undefined || c === undefined || d === undefined) return undefined
    const places: number[] = []
    if (left < 0) return places
    for (let y = Math.min(c, d); y <= Math.max(c, d); y++)
      for (let x = Math.min(a, b); x <= Math.max(a, b); x++) places.push(first.get(y * across + x) ?? y * across + x)
    return first.size === 0 ? places : [...new Set(places)]
  }

  let left = mostWork
  const spend = (amount: number): boolean => {
    left -= amount
    return left >= 0
  }
  const entries = new Map<number, Entry>(),
    results = new Map<number, Known>()
  for (const [y, { cells }] of rows.entries())
    for (const [x, cell] of cells.entries())
      if (typeof cell === 'object' && cell !== null) {
        const at = y * across + x
        if (spend(1 + (cell.formula.length >> 1)))
          entries.set(at, { place: at, node: parse(cell.formula), needs: new Set(), neededBy: [] })
        else results.set(at, tooMuch())
      }
  const raw = (at: number): Raw => {
    const cell = rows[Math.floor(at / across)]?.cells[at % across] ?? null
    return typeof cell === 'object' ? null : cell
  }
  for (const entry of entries.values())
    if (!link(entry.node, entry)) {
      entry.needs.clear()
      results.set(entry.place, tooMuch())
    }
  /** Finds the formulas that this one needs. Not if that alone is too much work. */
  function link(node: Node, entry: Entry): boolean {
    const add = (at: number | undefined) => {
      if (at !== undefined && entries.has(at)) entry.needs.add(at)
    }
    switch (node.kind) {
      case 'value':
        return true
      case 'cell':
        add(place(node.at))
        return spend(1)
      case 'range': {
        const all = within(node.from, node.to) ?? []
        for (const at of all) add(at)
        return spend(1 + all.length)
      }
      case 'call':
        return node.inside.every((one) => link(one, entry))
      case 'sign':
        return link(node.left, entry) && link(node.right, entry)
    }
  }
  for (const { place: at, needs } of entries.values()) for (const one of needs) entries.get(one)?.neededBy.push(at)

  const read = (at: number): Known => {
    const result = results.get(at)
    if (result instanceof Fault) {
      const from = result.from ?? cellName(at % across, Math.floor(at / across))
      return new Fault(`Fault in ${from}`, from)
    }
    const value = results.has(at) ? (result ?? null) : raw(at)
    return spend(1 + (typeof value === 'string' ? value.length >> 5 : 0)) ? value : tooMuch()
  }
  const sheet: Sheet = {
    cell: (at) => {
      const there = place(at)
      return there === undefined ? new Fault('Cell is gone') : read(there)
    },
    range: (from, to) => {
      const places = within(from, to)
      if (places === undefined) return new Fault('Cell is gone')
      if (left < 0) return tooMuch()
      const values: Raw[] = []
      for (const at of places) {
        const value = read(at)
        if (value instanceof Fault) return value
        values.push(value)
      }
      return values
    },
  }
  const waiting = new Map(Array.from(entries.values(), ({ place: at, needs }) => [at, needs.size])),
    ready = [...waiting].flatMap(([at, count]) => (count === 0 ? [at] : []))
  /** Works out each formula once all that it needs is there. */
  const settle = () => {
    for (let at = ready.shift(); at !== undefined; at = ready.shift()) {
      const entry = entries.get(at)
      if (entry === undefined) continue
      waiting.delete(at)
      if (!results.has(at)) {
        const result = workOut(entry.node, sheet)
        results.set(
          at,
          typeof result === 'string' && result.length > longestText ? new Fault('Too long a text') : result,
        )
      }
      for (const next of entry.neededBy) {
        const count = waiting.get(next)
        if (count === undefined) continue
        waiting.set(next, count - 1)
        if (count === 1) ready.push(next)
      }
    }
  }
  settle()
  // What is left needs itself, or something that does. Only the first kind goes in a circle.
  const circle = new Set(waiting.keys()),
    ends = [...circle]
  for (let at = ends.pop(); at !== undefined; at = ends.pop()) {
    if (!circle.has(at) || entries.get(at)?.neededBy.some((one) => circle.has(one)) === true) continue
    circle.delete(at)
    ends.push(...(entries.get(at)?.needs ?? []))
  }
  for (const at of circle) {
    results.set(at, new Fault('Goes in a circle'))
    waiting.set(at, 0)
    ready.push(at)
  }
  settle()

  const faults = new Map<string, string>()
  const shown: Shown = {
    ...table,
    rows: rows.map((row, y) => ({
      ...row,
      cells: row.cells.map((cell, x) => {
        if (typeof cell !== 'object' || cell === null) return cell
        const result = results.get(y * across + x) ?? null
        if (result instanceof Fault) {
          faults.set(`${row.id}/${columns[x]?.id}`, result.says)
          return result.says
        }
        return typeof result === 'boolean' ? textOf(result) : result
      }),
    })),
    faults,
  }
  return { shown, work: mostWork - Math.max(0, left) }
}
/** What a cell shows to somebody who reads down a column: a merged cell says the same in each of its rows. */
export function readDown(table: Shown, row: number, column: number): Value {
  const block = isCovered(table, row, column)
    ? mergedBlocks(table).find(
        ({ top, bottom, left, right }) => left === column && column <= right && top <= row && row <= bottom,
      )
    : undefined
  return table.rows[block?.top ?? row]?.cells[column] ?? null
}
