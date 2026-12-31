import type { Database, Sql } from '@agent-kit/database'
import { type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './rules/people.ts'
import { newId } from './rules/tokens.ts'

const mostFolders = 200
const noFolder = () => refuse('not_there', 'You have no such folder')

/** How one person keeps their boards: folders and stars. Nobody else sees these, and they grant no access. */
export class Shelf {
  readonly #db: Database
  readonly #boards: Boards
  constructor(db: Database, boards: Boards) {
    this.#db = db
    this.#boards = boards
  }
  /** By name, whether it is written large or small. */
  folders({ person }: Actor, sql: Sql = this.#db) {
    return sql.all<{ id: string; name: string }>(
      'SELECT id, name FROM folders WHERE person = $1 ORDER BY lower(name), name, id',
      [person.id],
    )
  }
  addFolder(actor: Actor, name: string): Promise<{ readonly id: string } | Refusal> {
    return this.#db.transaction(
      async (sql) => {
        if ((await this.folders(actor, sql)).length >= mostFolders)
          return refuse('too_large', `You can have at most ${mostFolders} folders`)
        const id = newId('f_')
        await sql.run('INSERT INTO folders (id, person, name) VALUES ($1, $2, $3)', [id, actor.person.id, name])
        return { id }
      },
      { lock: `folders:${actor.person.id}` },
    )
  }
  async renameFolder({ person }: Actor, folder: string, name: string): Promise<Refusal | undefined> {
    const done = await this.#db.run('UPDATE folders SET name = $1 WHERE id = $2 AND person = $3', [
      ...[name, folder, person.id],
    ])
    return done === 0 ? noFolder() : undefined
  }
  /** The boards in it stay, outside any folder. */
  async removeFolder({ person }: Actor, folder: string): Promise<Refusal | undefined> {
    const done = await this.#db.run('DELETE FROM folders WHERE id = $1 AND person = $2', [folder, person.id])
    return done === 0 ? noFolder() : undefined
  }
  file(
    actor: Actor,
    board: string,
    { starred, folder }: { readonly starred?: boolean | undefined; readonly folder?: string | null | undefined },
  ): Promise<Refusal | undefined> {
    return this.#boards.alone(actor, board, 'viewer', async ({ sql }) => {
      const { id } = actor.person
      // The folder stays until this is saved.
      const own = 'SELECT 1 FROM folders WHERE id = $1 AND person = $2 FOR KEY SHARE'
      if (typeof folder === 'string' && (await sql.one(own, [folder, id])) === undefined) return noFolder()
      await sql.run(
        `INSERT INTO filed (person, board, starred, folder) VALUES ($1, $2, coalesce($3, false), $4)
         ON CONFLICT (person, board) DO UPDATE SET starred = coalesce($3, filed.starred),
           folder = CASE WHEN $5 THEN excluded.folder ELSE filed.folder END`,
        [id, board, starred ?? null, folder ?? null, folder !== undefined],
      )
      return undefined
    })
  }
}
