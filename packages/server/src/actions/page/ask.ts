/** What a page asks for one of its people. Its address and who asks are found out before it gets here. */
import { madeFirst, mustBe, NotReadable, problemsOf } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { type Fails, Invalid } from '../../data/refusals.ts'
import type { Actor } from '../../rules/people.ts'

export interface From {
  readonly actor: Actor
  /** The `:id` of the address, which is a board nearly everywhere. */
  readonly id: string
  /** Any other part of the address by its name. */
  readonly part: (name: string) => string
  readonly query: Readonly<Record<string, string | undefined>>
}
export interface PageAct<S extends Schema.ConstraintDecoder<unknown>, R> {
  /** What the body has to be. */
  readonly sends: S
  /** The most letters that it may have. */
  readonly most?: number
  /** What it gives is the answer as JSON, and nothing is an empty object. */
  readonly run: (from: From, sent: S['Type']) => Effect.Effect<unknown, Fails, R>
}
/** For what has a body. */
export const sending = <S extends Schema.ConstraintDecoder<unknown>, R>(
  sends: S,
  run: PageAct<S, R>['run'],
  most?: number,
): PageAct<S, R> => ({ sends, run, ...(most === undefined ? {} : { most }) })

/** What somebody sent, or what is wrong with it first. */
export const read = <S extends Schema.ConstraintDecoder<unknown>>(
  shape: S,
  given: unknown,
): Effect.Effect<S['Type'], Invalid> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(mustBe(shape, given))
    } catch (error) {
      if (!(error instanceof NotReadable)) throw error
      return new Invalid({ message: problemsOf(error.unread)[0]?.message ?? 'Check what you sent' })
    }
  })
/** Also from a query, a header or a path, where it is text. */
export const revision = madeFirst(Number, Schema.Finite).check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))
export const revisionIn = (given: unknown) => read(revision, given)
