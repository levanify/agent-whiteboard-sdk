import type { Sql } from '@agent-kit/database'
import { type Difference, differences, isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './rules/people.ts'

/** Names that people give to moments of a board, and what changed between two of them. */
export class Versions {
  readonly #db: Sql
  readonly #boards: Boards
  constructor(db: Sql, boards: Boards) {
    this.#db = db
    this.#boards = boards
  }
  /** Callers have checked access. */
  list(board: string) {
    return this.#db.all<{ revision: number; name: string; byName: string; at: string }>(
      'SELECT revision, name, by_name AS "byName", at FROM versions WHERE board = $1 ORDER BY revision DESC',
      [board],
    )
  }
  /** Everybody who has changed the board. An agent counts apart from its person. */
  authors(board: string) {
    return this.#db.all<{ by: string; byName: string; isAgent: boolean; changes: number }>(
      `SELECT by, by_name AS "byName", via = 'agent' AS "isAgent", count(*) AS changes
       FROM changes WHERE board = $1 GROUP BY by, by_name, via ORDER BY changes DESC, by, by_name, via`,
      [board],
    )
  }
  /** A new name replaces the one before. Without a name the version is an ordinary moment again. */
  name(actor: Actor, board: string, revision: number, name: string): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, 'editor', async ({ sql, about }) => {
      if (revision > about.revision) return refuse('deleted', 'This board has no such version')
      if (name === '') await sql.run('DELETE FROM versions WHERE board = $1 AND revision = $2', [board, revision])
      else
        await sql.run(
          `INSERT INTO versions (board, revision, name, by_name, at) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (board, revision) DO UPDATE SET name = excluded.name, by_name = excluded.by_name, at = excluded.at`,
          [board, revision, name, actor.shownAs, new Date().toISOString()],
        )
      return undefined
    })
  }
  /** Callers have checked access. */
  async differences(board: string, from: number, to: number): Promise<readonly Difference[] | Refusal> {
    const before = await this.#boards.at(board, from)
    if (isRefusal(before)) return before
    const after = await this.#boards.at(board, to)
    return isRefusal(after) ? after : differences(before.reader, after.reader)
  }
}
