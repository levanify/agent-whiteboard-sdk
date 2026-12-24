import { loadFormulas } from '@agent-whiteboard/engine'
import { Boards } from './boards.ts'
import { createApp } from './http.ts'
import { Rooms } from './live.ts'
import { Looks } from './looks.ts'
import { Meetings } from './meetings.ts'
import { People } from './people.ts'
import { Previews } from './previews.ts'
import { SeenComments } from './seen-comments.ts'
import { Shelf } from './shelf.ts'
import { openStore } from './store.ts'
import { SavedTemplates } from './templates.ts'
import { UploadShelf } from './uploads.ts'
import { Versions } from './versions.ts'

/** An edit that writes a formula is refused if the formula is wrong, so this has to be here before the first one. */
await loadFormulas()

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
    meetings = new Meetings(store, boards),
    rooms = new Rooms(boards, meetings),
    looks = new Looks(),
    templates = new SavedTemplates(store, boards),
    shelf = new Shelf(store, boards),
    seenComments = new SeenComments(store, boards),
    previews = new Previews(store, boards),
    versions = new Versions(store, boards)
  return {
    app: createApp({
      ...{ people, boards, rooms, meetings, uploads, looks, templates, shelf, seenComments, previews, versions },
      origin: new URL(origin).origin,
    }),
    close: () => {
      rooms.close()
      looks.close()
      store.close()
    },
  }
}
