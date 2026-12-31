import { Database } from '@agent-kit/database/effect'
import { Context, Effect, Layer } from 'effect'
import type { Fails } from '../data/refusals.ts'
import { namesIn } from '../rules/meetings.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'

/** Which comments and replies each person has seen. It is theirs alone, and grants nothing. */
export class SeenComments extends Context.Service<
  SeenComments,
  {
    /** Adds these to what the person has seen, and gives all of them that are still there. */
    readonly mark: (
      actor: Actor,
      board: string,
      ids?: readonly string[],
    ) => Effect.Effect<{ readonly ids: readonly string[] }, Fails>
  }
>()('whiteboard/SeenComments') {
  static readonly layer = Layer.effect(
    SeenComments,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards
      return SeenComments.of({
        mark: (actor, board, ids = []) =>
          boards.open(
            actor,
            board,
            'viewer',
            Effect.fnUntraced(function* ({ held }) {
              const { id: person } = actor.person,
                row = yield* db.one<{ ids: string }>('SELECT ids FROM seen_comments WHERE person = $1 AND board = $2', [
                  ...[person, board],
                ]),
                before = row === undefined ? [] : namesIn(row.ids),
                known = new Set([...before, ...ids]),
                seen = held.file.reader.margin.comments
                  .flatMap((comment) => [comment, ...comment.replies])
                  .map(({ id }) => String(id))
                  .filter((id) => known.has(id))
              if (ids.length > 0)
                yield* db.run(
                  `INSERT INTO seen_comments (person, board, ids) VALUES ($1, $2, $3)
                   ON CONFLICT (person, board) DO UPDATE SET ids = excluded.ids`,
                  [person, board, JSON.stringify(seen)],
                )
              return { ids: seen }
            }),
          ),
      })
    }),
  )
}
