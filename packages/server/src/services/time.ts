import { Clock, Effect } from 'effect'

/** The time as everything is saved with it. */
export const now = Effect.map(Clock.currentTimeMillis, (milliseconds) => new Date(milliseconds).toISOString())
/** For what must not wait, such as who is on a board at this moment. */
export const clock = Effect.map(Clock.Clock, (one) => () => one.currentTimeMillisUnsafe())
