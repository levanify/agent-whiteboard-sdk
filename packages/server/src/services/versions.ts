import { Database, type DatabaseError } from '@agent-kit/database/effect'
import { type Difference, differences } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Fails, refused } from '../data/refusals.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'
import { now } from './time.ts'

export interface Version {
  readonly revision: number
  readonly name: string
  readonly byName: string
  readonly at: string
}
export interface Author {
  readonly by: string
  readonly byName: string
  readonly isAgent: boolean
  readonly changes: number
}
/** Names that people give to moments of a board, and what changed between two of them. */
export class Versions extends Context.Service<
  Versions,
  {
    /** Callers have checked access. */
    readonly list: (board: string) => Effect.Effect<readonly Version[], DatabaseError>
    /** Everybody who has changed the board. An agent counts apart from its person. */
    readonly authors: (board: string) => Effect.Effect<readonly Author[], DatabaseError>
    /** A new name replaces the one before. Without a name the version is an ordinary moment again. */
    readonly name: (actor: Actor, board: string, revision: number, name: string) => Effect.Effect<void, Fails>
    /** Callers have checked access. */
    readonly differences: (board: string, from: number, to: number) => Effect.Effect<readonly Difference[], Fails>
  }
>()('whiteboard/Versions') {
  static readonly layer = Layer.effect(
    Versions,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards
      return Versions.of({
        list: (board) =>
          db.all<Version>(
            'SELECT revision, name, by_name AS "byName", at FROM versions WHERE board = $1 ORDER BY revision DESC',
            [board],
          ),
        authors: (board) =>
          db.all<Author>(
            `SELECT by, by_name AS "byName", via = 'agent' AS "isAgent", count(*) AS changes
             FROM changes WHERE board = $1 GROUP BY by, by_name, via ORDER BY changes DESC, by, by_name, via`,
            [board],
          ),
        name: (actor, board, revision, name) =>
          boards.alone(
            actor,
            board,
            'editor',
            Effect.fnUntraced(function* ({ about }) {
              if (revision > about.revision) return yield* refused('deleted', 'This board has no such version')
              if (name === '')
                yield* db.run('DELETE FROM versions WHERE board = $1 AND revision = $2', [board, revision])
              else
                yield* db.run(
                  `INSERT INTO versions (board, revision, name, by_name, at) VALUES ($1, $2, $3, $4, $5)
                   ON CONFLICT (board, revision) DO UPDATE SET
                     name = excluded.name, by_name = excluded.by_name, at = excluded.at`,
                  [board, revision, name, actor.shownAs, yield* now],
                )
            }),
          ),
        differences: Effect.fn('Versions.differences')(function* (board, from, to) {
          const before = yield* boards.at(board, from),
            after = yield* boards.at(board, to)
          return differences(before.reader, after.reader)
        }),
      })
    }),
  )
}
