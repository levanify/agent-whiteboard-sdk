import { Boards } from './boards.ts'
import { createApp } from './http.ts'
import { Rooms } from './live.ts'
import { People } from './people.ts'
import { openStore } from './store.ts'
import { UploadShelf } from './uploads.ts'

export interface Settings {
  /** The SQLite file, or ":memory:". */
  readonly database: string
  /** The address people open. Changes from pages at any other address are refused. */
  readonly origin: string
}
export function createWhiteboard({ database, origin }: Settings) {
  const store = openStore(database),
    uploads = new UploadShelf(),
    people = new People(store),
    boards = new Boards(store, uploads.get),
    rooms = new Rooms(boards)
  return { app: createApp({ people, boards, rooms, uploads, origin: new URL(origin).origin }), close: store.close }
}
