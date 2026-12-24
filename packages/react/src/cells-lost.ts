import { cellAsTyped } from '@agent-whiteboard/engine'

interface Row {
  readonly id: string
  readonly cells: readonly unknown[]
}
interface Table {
  readonly columns: readonly { readonly id: string }[]
  readonly rows: readonly Row[]
}
const isTable = (value: unknown): value is Table =>
  typeof value === 'object' && value !== null && 'rows' in value && Array.isArray(value.rows)
const textIn = (table: Table, row: string, column: string): unknown =>
  table.rows.find(({ id }) => id === row)?.cells[table.columns.findIndex(({ id }) => id === column)] ?? null

interface Labelled {
  readonly id: string
  readonly label: string
}
/** The branches of a mind map, or the tasks of a schedule. */
const labelledIn = (value: unknown): readonly Labelled[] | undefined => {
  const all = typeof value === 'object' && value !== null && 'tasks' in value ? value.tasks : value
  return Array.isArray(all) && all.every((one) => typeof one?.label === 'string') ? all : undefined
}
function wordsIn({ before, after }: { readonly before?: unknown; readonly after?: unknown }): readonly string[] {
  if (typeof before === 'string' && typeof after === 'string') return [after]
  if (isTable(before) && isTable(after))
    return after.rows.flatMap(({ id, cells }) =>
      cells.flatMap((cell, at) => {
        const old = textIn(before, id, after.columns[at]?.id ?? '')
        return cell === null || cell === '' || JSON.stringify(cell) === JSON.stringify(old)
          ? []
          : [String(cellAsTyped(cell as Parameters<typeof cellAsTyped>[0], after))]
      }),
    )
  const old = new Map(labelledIn(before)?.map(({ id, label }) => [id, label]))
  return labelledIn(after)?.flatMap(({ id, label }) => (label === old.get(id) ? [] : [label])) ?? []
}

/** The words and numbers that a change wrote. When it is taken back, whoever wrote them can still read them. */
export function wordsWritten(edits: readonly { readonly recorded?: unknown }[]): string | undefined {
  const all = edits.flatMap(({ recorded }) => wordsIn(recorded ?? {})).join(', ')
  return all === '' ? undefined : all.length > 300 ? `${all.slice(0, 300)}…` : all
}
