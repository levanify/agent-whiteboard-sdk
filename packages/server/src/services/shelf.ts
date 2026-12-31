import { Database, type DatabaseError } from '@agent-kit/database/effect'
import { Context, Effect, Layer } from 'effect'
import { type Fails, refused } from '../data/refusals.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'
import { NewId } from './ids.ts'

const mostFolders = 200
const noFolder = refused('not_there', 'You have no such folder')

export interface Folder {
  readonly id: string
  readonly name: string
}
/** How one person keeps their boards: folders and stars. Nobody else sees these, and they grant no access. */
export class Shelf extends Context.Service<
  Shelf,
  {
    /** By name, whether it is written large or small. */
    readonly folders: (actor: Actor) => Effect.Effect<readonly Folder[], DatabaseError>
    readonly addFolder: (actor: Actor, name: string) => Effect.Effect<{ readonly id: string }, Fails>
    readonly renameFolder: (actor: Actor, folder: string, name: string) => Effect.Effect<void, Fails>
    /** The boards in it stay, outside any folder. */
    readonly removeFolder: (actor: Actor, folder: string) => Effect.Effect<void, Fails>
    readonly file: (
      actor: Actor,
      board: string,
      where: { readonly starred?: boolean | undefined; readonly folder?: string | null | undefined },
    ) => Effect.Effect<void, Fails>
  }
>()('whiteboard/Shelf') {
  static readonly layer = Layer.effect(
    Shelf,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards,
        newId = yield* NewId
      const folders = ({ person }: Actor) =>
        db.all<Folder>('SELECT id, name FROM folders WHERE person = $1 ORDER BY lower(name), name, id', [person.id])
      return Shelf.of({
        folders,
        addFolder: (actor, name) =>
          db.transaction(
            Effect.gen(function* () {
              if ((yield* folders(actor)).length >= mostFolders)
                return yield* refused('too_large', `You can have at most ${mostFolders} folders`)
              const id = newId('f_')
              yield* db.run('INSERT INTO folders (id, person, name) VALUES ($1, $2, $3)', [id, actor.person.id, name])
              return { id }
            }),
            { lock: `folders:${actor.person.id}` },
          ),
        renameFolder: Effect.fn('Shelf.renameFolder')(function* ({ person }, folder, name) {
          const done = yield* db.run('UPDATE folders SET name = $1 WHERE id = $2 AND person = $3', [
            ...[name, folder, person.id],
          ])
          if (done === 0) return yield* noFolder
        }),
        removeFolder: Effect.fn('Shelf.removeFolder')(function* ({ person }, folder) {
          const done = yield* db.run('DELETE FROM folders WHERE id = $1 AND person = $2', [folder, person.id])
          if (done === 0) return yield* noFolder
        }),
        file: (actor, board, { starred, folder }) =>
          boards.alone(
            actor,
            board,
            'viewer',
            Effect.fnUntraced(function* () {
              const { id } = actor.person
              // The folder stays until this is saved.
              const own = 'SELECT 1 FROM folders WHERE id = $1 AND person = $2 FOR KEY SHARE'
              if (typeof folder === 'string' && (yield* db.one(own, [folder, id])) === undefined) return yield* noFolder
              yield* db.run(
                `INSERT INTO filed (person, board, starred, folder) VALUES ($1, $2, coalesce($3, false), $4)
                 ON CONFLICT (person, board) DO UPDATE SET starred = coalesce($3, filed.starred),
                   folder = CASE WHEN $5 THEN excluded.folder ELSE filed.folder END`,
                [id, board, starred ?? null, folder ?? null, folder !== undefined],
              )
            }),
          ),
      })
    }),
  )
}
