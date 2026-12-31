/** What the outside hears of whatever went wrong, and what is only in the log. */
import { type Action, refusal } from '@agent-kit/product/effect'
import { Cause, Context, Effect, Option } from 'effect'
import { type Elsewhere, inTheirWords, type Outage } from '../data/refusals.ts'

/** The request, as the log names it. A tool has none: the log has its name. */
export const Asked = Context.Reference<string | undefined>('whiteboard/Asked', { defaultValue: () => undefined })

/** The database or the storage does not answer, or somebody else holds what this needs. Nothing is known to be broken. */
export class Unavailable extends refusal<Unavailable>()('Unavailable', { status: 503, code: 'unavailable' }) {}
/** What everybody hears of a mistake of ours. The details are for whoever runs the server. */
export class Broken extends refusal<Broken>()('Broken', { status: 500, code: 'broken' }) {}
const message = 'Something went wrong here. Try again'
export const broken = new Broken({ message }),
  unavailable = new Unavailable({ message })

/** How each of what can go wrong elsewhere is told. `said`: in the words of Agent Access, which are for everybody. */
const outages: Readonly<Record<Outage['_tag'], 'said' | typeof broken | typeof unavailable>> = {
  AccessRefused: 'said',
  AccessUnreachable: 'said',
  ConstraintViolation: broken,
  UniqueViolation: broken,
  FileTooLarge: broken,
  DatabaseUnavailable: unavailable,
  LockTimeout: unavailable,
  SerializationFailure: unavailable,
  StorageUnavailable: unavailable,
}
const isOutage = (error: { readonly _tag: string }): error is Outage => Object.hasOwn(outages, error._tag)
const logged = Effect.fnUntraced(function* <E>(error: unknown, told: E) {
  yield* Effect.logError(`${(yield* Asked) ?? 'A request'} failed:`, error)
  return yield* Effect.fail(told)
})
type Told = Elsewhere | Unavailable | Broken
/** Turns whatever a service ended with into what the outside may know, and tells the log the rest. */
export const outward = <A, E extends { readonly _tag: string }, R>(
  work: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, Outage> | Told, R> =>
  Effect.catchCause(work, (cause): Effect.Effect<never, Exclude<E, Outage> | Told> => {
    // Who asked went away, or the server stops.
    if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
    const error = Option.getOrUndefined(Cause.findErrorOption(cause))
    if (error === undefined) return logged(Cause.squash(cause), broken)
    if (!isOutage(error)) return Effect.fail(error as Exclude<E, Outage>)
    if (error._tag === 'AccessRefused' || error._tag === 'AccessUnreachable') return inTheirWords(error)
    const told = outages[error._tag]
    return logged(error, told === 'said' ? broken : told)
  })
/** The same action, for whoever calls it from outside. */
export const told = <R, Name extends string>(one: Action<R, Name>): Action<R, Name> => ({
  ...one,
  run: (given) =>
    Effect.flatMap(Asked, (asked = one.name) => Effect.provideService(outward(one.run(given)), Asked, asked)),
})
