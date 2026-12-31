import { createHash } from 'node:crypto'
import { Change, mustBe } from '@agent-whiteboard/engine'
import { Schema, Struct } from 'effect'
import { saved } from './saved.ts'

const recorded = Change.fields.recorded
const anything = Schema.Record(Schema.String, Schema.Unknown)
/** What plays a change again, and what takes it back. */
export const forward = Schema.Struct(Struct.pick(recorded.fields, ['edits', 'results'])),
  backward = Schema.Struct(Struct.pick(recorded.fields, ['undo', 'resultsBefore']))
/** A change with the places it touched, but without what it did there, which can be large pictures. */
export const past = Schema.Struct({
  ...Change.fields,
  recorded: Schema.Struct(Struct.pick(recorded.fields, ['touched'])),
})
export type Past = typeof past.Type
export const said = Schema.Struct(Struct.omit(Change.fields, ['recorded', 'changeId', 'session']))
export type Said = typeof said.Type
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

/**
 * How a change is saved: what it did is apart from what is said about it, because it can be large and is not always
 * wanted. `asked` is what an agent asked for. Changes of the page and older ones are saved without it.
 */
export function inParts({ recorded, ...about }: Change & { readonly asked?: string | undefined }) {
  const { edits, results, undo, resultsBefore, ...rest } = recorded
  return {
    ...{ by_name: about.byName, via: about.via },
    about: JSON.stringify({ ...about, recorded: rest }),
    forward: JSON.stringify({ edits, results }),
    backward: JSON.stringify({ undo, resultsBefore }),
  }
}
export interface Whole {
  readonly about: string
  readonly forward: string
  readonly backward: string
}
export function changeIn(row: Whole): Change {
  const about = saved(anything, row.about)
  return mustBe(Change, {
    ...about,
    recorded: {
      ...mustBe(anything, about['recorded']),
      ...saved(anything, row.forward),
      ...saved(anything, row.backward),
    },
  })
}

export interface HistoryPart {
  readonly before?: number | undefined
  readonly limit?: number
  /** An agent is another author than its person. */
  readonly author?: { readonly by: string; readonly byName: string } | undefined
}
