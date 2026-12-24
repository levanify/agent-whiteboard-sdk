import { type Matrix, tableLookNames } from './matrix.ts'

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
interface Named {
  readonly id: string
}
const named = <T extends Named>(list: readonly T[]) => new Map<string, T>(list.map((one) => [one.id, one]))
const clash = Symbol('clash')

/** What is there now, unless this change set it. It cannot be set if somebody else did so meanwhile. */
function pick<T>(now: T, before: T, after: T): T {
  if (same(before, after)) return now
  if (!same(now, before)) throw clash
  return after
}
/** The columns or rows after a change. Others may have changed what each holds, but not which there are. */
function merged<T extends Named>(
  now: readonly T[],
  before: readonly T[],
  after: readonly T[],
  one: (now: T, before: T, after: T) => T,
): readonly T[] {
  const ids = (list: readonly T[]) => list.map(({ id }) => id),
    order = pick(ids(now), ids(before), ids(after)),
    [current, old, next] = [named(now), named(before), named(after)]
  for (const [id, was] of old) {
    const [is, will] = [current.get(id), next.get(id)]
    if (is === undefined ? will !== undefined && !same(was, will) : will === undefined && !same(is, was)) throw clash
  }
  return order.flatMap((id) => {
    const [is, was, will] = [current.get(id), old.get(id), next.get(id)]
    if (is !== undefined && was !== undefined && will !== undefined) return [one(is, was, will)]
    return is ?? will ?? []
  })
}

/** Puts one change into a table that others may have changed since, or nothing if both changed the same thing. */
export function mergeTable(now: Matrix, before: Matrix, after: Matrix): Matrix | undefined {
  if (same(now, before)) return after
  try {
    const columns = merged(now.columns, before.columns, after.columns, (is, was, will) => ({
      ...is,
      label: pick(is.label, was.label, will.label),
      width: pick(is.width, was.width, will.width),
    }))
    type Row = Matrix['rows'][number]
    const cell = (table: Matrix, row: Row, column: string) =>
      row.cells[table.columns.findIndex(({ id }) => id === column)] ?? null
    const look = (row: Row, column: string) => row.looks?.find((one) => one.column === column)
    const [nowRows, beforeRows, afterRows] = [named(now.rows), named(before.rows), named(after.rows)]
    const rows = merged(now.rows, before.rows, after.rows, (is, was, will) => ({
      ...is,
      height: pick(is.height, was.height, will.height),
    })).map(({ id, height }) => {
      const is = nowRows.get(id),
        was = beforeRows.get(id),
        will = afterRows.get(id)
      const at = <T>(read: (table: Matrix, row: Row, column: string) => T, column: string): T | undefined => {
        const mine = will === undefined ? undefined : read(after, will, column)
        if (is === undefined) return mine
        const there = read(now, is, column)
        if (was === undefined || will === undefined) return there
        return before.columns.some((one) => one.id === column)
          ? pick(there, read(before, was, column), mine as T)
          : mine
      }
      const lost = before.columns.filter((one) => !columns.some((column) => column.id === one.id))
      for (const { id: column } of lost)
        if (was && will && after.columns.some((one) => one.id === column))
          if (!same(cell(before, was, column), cell(after, will, column))) throw clash
      const cells = columns.map((column) => at(cell, column.id) ?? null)
      const looks = columns.flatMap((column) => at((_table, row, key) => look(row, key), column.id) ?? [])
      return { id, height, cells, ...(looks.length === 0 ? {} : { looks }) }
    })
    const heading = pick(now.heading, before.heading, after.heading),
      plot = pick(now.plot, before.plot, after.plot),
      merges = pick(now.merges, before.merges, after.merges),
      filter = pick(now.filter, before.filter, after.filter)
    return {
      ...{ columns, rows },
      ...(heading === undefined ? {} : { heading }),
      ...Object.fromEntries(
        tableLookNames.flatMap((name) => {
          const value = pick(now[name], before[name], after[name])
          return value === undefined ? [] : [[name, value]]
        }),
      ),
      ...(filter === undefined ? {} : { filter }),
      ...(plot === undefined ? {} : { plot }),
      ...(merges === undefined ? {} : { merges }),
    }
  } catch (problem) {
    if (problem === clash) return undefined
    throw problem
  }
}

interface Places {
  readonly writes: readonly string[]
  readonly uses: readonly string[]
}
/** What a change writes in a table, so that two people can fill in different cells at the same time. */
export function tablePlaces(before: Matrix | null, after: Matrix | null): Places {
  if (before === null || after === null) return { writes: [''], uses: [] }
  const writes: string[] = [],
    uses = new Set<string>()
  const lists = [
    ['/columns', before.columns, after.columns],
    ['/rows', before.rows, after.rows],
  ] as const
  for (const [place, old, next] of lists) {
    const [was, will] = [new Set<string>(old.map(({ id }) => id)), new Set<string>(next.map(({ id }) => id))]
    if (same([...was], [...will])) continue
    writes.push(place, ...[...was.symmetricDifference(will)].map((id) => `/${id}`))
  }
  const columns = named(before.columns),
    rows = named(before.rows)
  for (const column of after.columns) {
    const old = columns.get(column.id)
    if (old !== undefined && !same(old, column)) writes.push(`/face/${column.id}`)
  }
  for (const row of after.rows) {
    const old = rows.get(row.id)
    if (old === undefined) continue
    if (row.height !== old.height) writes.push(`/face/${row.id}`)
    for (const [at, { id }] of after.columns.entries()) {
      const was = before.columns.findIndex((column) => column.id === id)
      if (was < 0) continue
      const look = (one: typeof row) => one.looks?.find(({ column }) => column === id)
      if (same(row.cells[at], old.cells[was]) && same(look(row), look(old))) continue
      writes.push(`/${row.id}/${id}`)
      uses.add(`/${id}`)
    }
  }
  if (before.heading !== after.heading) writes.push('/heading')
  for (const name of tableLookNames) if (before[name] !== after[name]) writes.push(`/${name}`)
  if (!same(before.filter, after.filter)) writes.push('/filter')
  if (!same(before.plot, after.plot)) writes.push('/plot')
  if (!same(before.merges, after.merges)) writes.push('/merges')
  return { writes: writes.length === 0 ? [''] : writes, uses: [...uses] }
}
