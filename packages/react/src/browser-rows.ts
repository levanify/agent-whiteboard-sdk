import { phrase } from './language/phrase.ts'
/** Rows of one database, read and written together or not at all. */
export interface Rows {
  readonly get: (key: string) => Promise<unknown>
  /** All rows whose key starts with this, in the order of their keys. */
  readonly list: (start: string) => Promise<readonly unknown[]>
  readonly put: (key: string, value: unknown) => void
  readonly remove: (key: string) => void
  readonly removeAll: (start: string) => void
}
/** Where a browser keeps something beyond the page. */
export type Database = <T>(work: (rows: Rows) => Promise<T>) => Promise<T>

const startingWith = (start: string) => IDBKeyRange.bound(start, `${start}\uffff`)
const answered = <T>(asked: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    asked.onsuccess = () => resolve(asked.result)
    asked.onerror = () => reject(asked.error)
  })
function browserDatabase(): Database {
  let opened: Promise<IDBDatabase> | undefined
  const open = (): Promise<IDBDatabase> => {
    const asked = indexedDB.open('agent-whiteboard', 2)
    asked.onupgradeneeded = () => {
      for (const name of asked.result.objectStoreNames) asked.result.deleteObjectStore(name)
      asked.result.createObjectStore('rows')
    }
    return answered(asked).then((database) => {
      // A newer release in another tab waits for this.
      database.onversionchange = () => database.close()
      database.onclose = () => {
        opened = undefined
      }
      return database
    })
  }
  return async (work) => {
    opened ??= open()
    const database = await opened.catch((error: unknown) => {
      opened = undefined
      throw error
    })
    const all = database.transaction('rows', 'readwrite'),
      store = all.objectStore('rows')
    const written = new Promise<void>((resolve, reject) => {
      all.oncomplete = () => resolve()
      all.onabort = () => reject(all.error ?? new Error(phrase('The browser did not keep this')))
    })
    const [result] = await Promise.all([
      work({
        get: (key) => answered(store.get(key)),
        list: (start) => answered(store.getAll(startingWith(start))),
        put: (key, value) => void store.put(value, key),
        remove: (key) => void store.delete(key),
        removeAll: (start) => void store.delete(startingWith(start)),
      }),
      written,
    ])
    return result
  }
}

/** What this browser keeps for the people who use it: what they did not send yet, and their boards to open again. */
export class Keep {
  readonly database: Database
  /** What the browser does not have on disk lasts as long as the page, whichever board or person it shows next. */
  readonly #unwritten = new Map<string, unknown>()
  constructor(database: Database) {
    this.database = database
  }
  async list(start: string): Promise<readonly unknown[]> {
    const here = [...this.#unwritten].filter(([key]) => key.startsWith(start))
    const onDisk = await this.database((rows) => rows.list(start)).catch(() => [])
    return [...onDisk.filter((row) => !here.some(([key]) => key === keyOf(row))), ...here.map(([, row]) => row)]
  }
  /** Each row carries its own key, so that the ones on disk can be told from newer ones here. */
  async put(row: { readonly key: string }): Promise<void> {
    this.#unwritten.set(row.key, row)
    await this.database(async (rows) => rows.put(row.key, row))
    if (this.#unwritten.get(row.key) === row) this.#unwritten.delete(row.key)
  }
  async remove(key: string): Promise<void> {
    this.#unwritten.delete(key)
    await this.database(async (rows) => rows.remove(key))
  }
  /** How many are lost if the page closes now, because the browser has not written them or refuses to. */
  readonly atRisk = (): number => this.#unwritten.size
}
const keyOf = (row: unknown): unknown => (typeof row === 'object' && row !== null && 'key' in row ? row.key : undefined)

export const keptInBrowser = new Keep(browserDatabase())
