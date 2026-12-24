import { type BoardEdit, board, boards, describeBoard, OpenArtifact, scene } from '../../index.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { cellName } from '../../model/formula/references.ts'
import { shownTable } from '../../model/formula/results.ts'

export function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const context = () => {
  let id = 0
  return () => ({
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  })
}
type Given = string | number | null
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
/** A board with one table, b_t. Its columns are c_A, c_B and so on, and its rows r_1, r_2 and so on. */
export function sheet(cells: readonly (readonly Given[])[], ...more: readonly BoardEdit[]) {
  const session = boards.create('Sums', { context: context() })
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_t', label: 'Sums', x: 0, y: 0, width: 300, height: 200, clip: true },
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: (cells[0] ?? []).map((_, at) => ({
          id: `c_${letters[at]}`,
          label: `Name ${letters[at]}`,
          width: 100,
        })),
        rows: cells.map((row, at) => ({ id: `r_${at + 1}`, height: 30, cells: [...row] })),
      },
      ...more,
    ]),
  )
  const reader = () => {
    if (session.reader === undefined) throw new Error('No board')
    return session.reader
  }
  const table = () => {
    const found = scene(session.reader).find(({ id }) => id.endsWith('_t'))?.matrix
    if (found === undefined) throw new Error('No table')
    return found
  }
  return {
    session,
    reader,
    table,
    edit: (...edits: readonly BoardEdit[]) => value(session.edit(edits)),
    refusal: (edit: BoardEdit) => {
      const answer = session.edit([edit])
      return isRefusal(answer) ? answer : undefined
    },
    /** What a reader sees. */
    seen: () => shownTable(table()).rows.map((row) => row.cells),
    /** What an agent reads. */
    read: () =>
      describeBoard(reader())
        .frames.find(({ id }) => id.endsWith('_t'))
        ?.table?.rows.map((row) => row.cells),
    merged: () =>
      table().merges?.map(({ row, column, toRow, toColumn }) => {
        const at = (r: string, c: string) =>
          cellName(
            table().columns.findIndex(({ id }) => id === c),
            table().rows.findIndex(({ id }) => id === r),
          )
        return `${at(row, column)}:${at(toRow, toColumn)}`
      }),
  }
}
export type Sheet = ReturnType<typeof sheet>

/** Two people who both start from the same board. The second change arrives after the first. */
export function meanwhile(start: Sheet, first: RawEdit, second: RawEdit) {
  const bytes = value(start.session.save()),
    settle = { now: '2026-01-01T00:00:00Z', fresh: 'no' } as const,
    theirs = new OpenArtifact(board, bytes)
  const made = [theirs, new OpenArtifact(board, bytes)].map((file, at) => {
    const done = file.request([at === 0 ? first : second], context()(), settle)
    if ('refusal' in done) throw new Error(done.refusal.message)
    return done
  })
  const result = theirs.accept(made[1]?.edits ?? [], settle)
  const table = () => theirs.reader.frames.values().next().value?.matrix
  return { result, seen: () => shownTable(table() ?? start.table()).rows.map((row) => row.cells) }
}
