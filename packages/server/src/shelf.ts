import { isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'

const mostFolders = 200
const noFolder = () => refuse('not_there', 'You have no such folder')

/** How one person keeps their boards: folders and stars. Nobody else sees these, and they grant no access. */
export class Shelf {
  readonly #store: Store
  readonly #boards: Boards
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
  }
  folders({ person }: Actor) {
    return this.#store
      .all('SELECT id, name FROM folders WHERE person = ? ORDER BY name COLLATE NOCASE', person.id)
      .map((row) => ({ id: String(row['id']), name: String(row['name']) }))
  }
  addFolder(actor: Actor, name: string): { readonly id: string } | Refusal {
    if (this.folders(actor).length >= mostFolders)
      return refuse('too_large', `You can have at most ${mostFolders} folders`)
    const id = newId('f_')
    this.#store.run('INSERT INTO folders (id, person, name) VALUES (?, ?, ?)', id, actor.person.id, name)
    return { id }
  }
  renameFolder({ person }: Actor, folder: string, name: string): Refusal | undefined {
    const done = this.#store.run('UPDATE folders SET name = ? WHERE id = ? AND person = ?', name, folder, person.id)
    return done === 0 ? noFolder() : undefined
  }
  /** The boards in it stay, outside any folder. */
  removeFolder({ person }: Actor, folder: string): Refusal | undefined {
    const done = this.#store.run('DELETE FROM folders WHERE id = ? AND person = ?', folder, person.id)
    return done === 0 ? noFolder() : undefined
  }
  file(
    actor: Actor,
    board: string,
    { starred, folder }: { readonly starred?: boolean | undefined; readonly folder?: string | null | undefined },
  ): Refusal | undefined {
    const may = this.#boards.access(actor, board)
    if (isRefusal(may)) return may
    if (typeof folder === 'string' && !this.folders(actor).some(({ id }) => id === folder)) return noFolder()
    const { id } = actor.person
    this.#store.together(() => {
      this.#store.run('INSERT OR IGNORE INTO filed (person, board, starred) VALUES (?, ?, 0)', id, board)
      if (starred !== undefined)
        this.#store.run('UPDATE filed SET starred = ? WHERE person = ? AND board = ?', starred ? 1 : 0, id, board)
      if (folder !== undefined)
        this.#store.run('UPDATE filed SET folder = ? WHERE person = ? AND board = ?', folder, id, board)
    })
    return undefined
  }
}
