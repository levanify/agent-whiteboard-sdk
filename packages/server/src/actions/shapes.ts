/** What several actions give back. The fields stand in the order in which agents have always read them. */
import { roles } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { Site } from './site.ts'

export const { optional } = Schema
/** What a board is made of, in names. It grows with each kind of frame, line or edit. */
export const thing = Schema.Record(Schema.String, Schema.Unknown)
export const things = Schema.Array(thing)
export const texts = Schema.Array(Schema.String)
export const count = Schema.Natural
export const role = Schema.Literals(roles)
export const area = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
})
export const nothing = Schema.Struct({})
/** How many there are in all, and where the next part begins. */
export const more = { count, next: optional(count) }
/** One change that was saved. */
export const changed = { revision: count, change: Schema.String }
/** The same, with the IDs of what is new. */
export const saved = { ...changed, made: texts }
export const change = ({ revision, id }: { readonly revision: number; readonly id: string }) => ({
  revision,
  change: id,
})
export const newBoard = Schema.Struct({ board: Schema.String, revision: count, address: Schema.String })
/** A new board, with the address that people open. */
export const made = Effect.fnUntraced(function* (board: string) {
  return { board, revision: 0, address: `${(yield* Site).origin}/#${board}` }
})
