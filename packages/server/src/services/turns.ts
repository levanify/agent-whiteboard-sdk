import { Database, type DatabaseError } from '@agent-kit/database/effect'
import { makeLanes } from '@agent-kit/product/effect'
import { Context, Effect, Latch, Layer } from 'effect'

/** The turn that this work is in, if it is in one. */
const Inside = Context.Reference<{ isOver: boolean } | undefined>('whiteboard/Turns/Inside', {
  defaultValue: () => undefined,
})

/**
 * One thing after the other for each board, in the order it was asked for. Other boards do not wait. Here they wait in
 * a line, so that a busy board does not take all connections, and a lock keeps apart what another server does.
 */
export class Turns extends Context.Service<
  Turns,
  {
    /** Whoever hangs up while they wait leaves the line. What has begun goes on to its end. */
    readonly take: <A, E, R>(board: string, work: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
    /** For somebody who has the turn: all of the work is saved, or nothing if it fails. */
    readonly save: <A, E, R>(board: string, work: Effect.Effect<A, E, R>) => Effect.Effect<A, E | DatabaseError, R>
    /** Ends when nobody has a turn or waits for one. */
    readonly over: Effect.Effect<void>
  }
>()('whiteboard/Turns') {
  static readonly layer = Layer.effect(
    Turns,
    Effect.gen(function* () {
      const db = yield* Database,
        lanes = makeLanes<string>(),
        quiet = Latch.makeUnsafe(true)
      let count = 0
      const begin = Effect.sync(() => {
          count++
          quiet.closeUnsafe()
        }),
        end = Effect.sync(() => {
          if (--count === 0) quiet.openUnsafe()
        })
      const take = <A, E, R>(board: string, work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
        Effect.flatMap(Inside, (outer) => {
          if (outer?.isOver === false) return Effect.die(new Error('A turn inside of a turn would wait for itself'))
          const mine = { isOver: false },
            leave = Effect.sync(() => {
              mine.isOver = true
            }),
            turn = work.pipe(Effect.provideService(Inside, mine), Effect.ensuring(leave), Effect.uninterruptible)
          return Effect.acquireUseRelease(
            begin,
            () => lanes.in(board, turn),
            () => end,
          )
        })
      const over: Effect.Effect<void> = Effect.suspend(() =>
        count === 0 ? Effect.void : Effect.andThen(quiet.await, over),
      )
      const save = <A, E, R>(board: string, work: Effect.Effect<A, E, R>) =>
        db.transaction(work, { lock: `board:${board}` }) as Effect.Effect<A, E | DatabaseError, R>
      return Turns.of({ take, save, over })
    }),
  )
}
