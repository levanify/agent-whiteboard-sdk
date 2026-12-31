import { Cause, Effect, Queue } from 'effect'
import type { SentJob } from '../data/looks.ts'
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
      answer = yield* Effect.match(done(job), {
        onSuccess: (value) => ({ number, value }),
        onFailure: ({ code, message }) => ({ number, refused: code, message }),
      })
    process.send?.(answer)
  }
}).pipe(
  Effect.catchCause((cause) =>
    Effect.sync(() => {
      console.error('Could not look at a board:', Cause.squash(cause))
      process.exit(1)
    }),
  ),
  Effect.provide(Fonts.layer),
)
process.on('disconnect', () => process.exit())
Effect.runFork(program)
