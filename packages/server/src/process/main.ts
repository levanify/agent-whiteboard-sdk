import { Cause, Effect, Layer, Queue } from 'effect'
import { isRefused } from '../data/refusals.ts'
import { toErrors } from '../logs.ts'
import type { SentJob } from '../rules/looks.ts'
import { Fault } from './fault.ts'
import { Fonts } from './fonts.ts'
import { done } from './job.ts'

/**
 * This file runs as a process of its own, and does one job after the other. A job that goes wrong here cannot stop
 * the server. It ends the process, because nobody knows what else is wrong then.
 */
const program = Effect.gen(function* () {
  const jobs = yield* Queue.unbounded<SentJob>()
  process.on('message', (job: SentJob) => Queue.offerUnsafe(jobs, job))
  for (;;) {
    const { number, job } = yield* Queue.take(jobs),
      answer = yield* done(job).pipe(
        Effect.map((value) => ({ number, value })),
        Effect.catchIf(isRefused, ({ code, message }) => Effect.succeed({ number, refused: code, message })),
      )
    process.send?.(answer)
  }
}).pipe(
  Effect.catchCause((cause) => {
    const fault = Cause.squash(cause)
    return Effect.logError('Could not look at a board:', fault instanceof Fault ? fault.cause : fault)
  }),
  Effect.andThen(Effect.sync(() => process.exit(1))),
  Effect.provide(Layer.merge(Fonts.layer, toErrors)),
)
process.on('disconnect', () => process.exit())
Effect.runFork(program)
