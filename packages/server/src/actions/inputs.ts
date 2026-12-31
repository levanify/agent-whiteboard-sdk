/** Fields that several actions take, and the parts of a long list. */
import { byDefault, isUpTo, trimmed } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

export const board = Schema.String.annotate({ description: 'The ID of a board, a_...' })
export const region = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
}).annotate({ description: 'A part of the board, in board units' })
export const revision = Schema.Natural
export const title = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200))
export const changeId = Schema.optional(
  Schema.String.check(Schema.isMinCodePoints(1), isUpTo(100)).annotate({
    description:
      'An ID of your own. To try again after a lost reply, send the same request with the same one: it happens once, and you hear what it made. Take a new one for anything else',
  }),
)
export const earlier = Schema.optional(
  revision.annotate({
    description: 'An earlier revision, from board_history or list_versions. Leave it out for the board as it is',
  }),
)
export const framesAtOnce = 200
export const after = byDefault(Schema.Natural, 0).annotate({
  description: 'How many to skip: "next" of the reply before',
})
const atOnce = 200
/** A part of a long list, how long it is, and where the next part begins. */
export function page<One>(all: readonly One[], after: number) {
  const next = after + atOnce
  return { shown: all.slice(after, next), more: { count: all.length, ...(next < all.length ? { next } : {}) } }
}
