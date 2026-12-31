import { Effect } from 'effect'
import type { Fails } from '../data/refusals.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'

export interface AtItsTurn {
  readonly board: Effect.Effect<Uint8Array, Fails>
  /** Which revision the job got, once it had its turn. */
  readonly revision: () => number
}
/** The board for a job that waits for its turn. Until then nothing of it is kept, and access is asked for again. */
export const atItsTurn = (actor: Actor, board: string, version?: number): Effect.Effect<AtItsTurn, never, Boards> =>
  Effect.map(Boards, (boards) => {
    let revision = 0
    return {
      revision: () => revision,
      board: Effect.gen(function* () {
        yield* boards.access(actor, board)
        const seen = yield* boards.version(board, version)
        revision = seen.revision
        return seen.snapshot()
      }),
    }
  })
