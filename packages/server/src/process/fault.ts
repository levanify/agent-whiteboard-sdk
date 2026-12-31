import { Effect, Schema } from 'effect'

/** Something that should work did not. The process ends with it, because nobody knows what else is wrong then. */
export class Fault extends Schema.TaggedError<Fault, { readonly brand: unique symbol }>()('Fault', {
  cause: Schema.Defect(),
}) {}

/** What a library or the engine makes, which refuses with a value and rejects only when it is broken. */
export const made = <A>(work: () => Promise<A>): Effect.Effect<A, Fault> =>
  Effect.tryPromise({ try: work, catch: (cause) => new Fault({ cause }) })
