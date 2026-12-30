import { createHash } from 'node:crypto'
import { Change } from '@agent-whiteboard/engine'
import type { z } from 'zod'

/** How a change is saved, and what is read of it again. */
export const recorded = Change.unwrap().shape.recorded.unwrap()
/** A change with the places it touched, but without what it did there, which can be large pictures. */
export const past = Change.unwrap().extend({ recorded: recorded.pick({ touched: true }) })
export type Past = z.output<typeof past>
/** Without what was done and then undone again: the board is as if that had never been. */
export function lasting(changes: readonly Past[]): readonly Past[] {
  const gone = new Set<string>(),
    there = new Set(changes.map(({ id }) => id))
  return changes
    .toReversed()
    .filter(({ id, undoes }) => {
      if (gone.has(id)) return false
      if (undoes.length === 0 || !undoes.every((one) => there.has(one))) return true
      for (const one of undoes) gone.add(one)
      return false
    })
    .reverse()
}

/** Says whether two requests asked for the same. */
export const digest = (wanted: unknown): string => createHash('sha256').update(inOrder(wanted)).digest('base64url')
/** JSON that is the same whatever order the fields were written in. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_name, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  )
export const changeIn = (row: Readonly<Record<string, unknown>>): Change =>
  Change.parse(JSON.parse(String(row['content'])))
