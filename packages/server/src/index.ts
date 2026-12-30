import type { People } from '@agent-access/client'
import { loadFormulas } from '@agent-whiteboard/engine'
import { Boards } from './boards.ts'
import { Crowd } from './crowd.ts'
import { createApp } from './http.ts'
import { Rooms } from './live.ts'
import { Looks } from './looks.ts'
import { Meetings } from './meetings.ts'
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
  /** Who comes in, and what they belong to: `readPeople` of `@agent-access/client`, with `peopleOf` of the origin. */
  readonly people: People
  /** Milliseconds between two looks at whether everybody who has a board open may still have it. */
  readonly checkEvery?: number
}
/** What `@agent-access/client` has to know about a whiteboard. */
export const peopleOf = (origin: string) =>
  ({
    ...{ project: 'whiteboard', origin: new URL(origin).origin, resource: new URL('/mcp', origin).href },
    scopes: ['read', 'write'],
  }) as const
export function createWhiteboard({ database, origin, people, checkEvery }: Settings) {
  const store = openStore(database),
    uploads = new UploadShelf(),
    crowd = new Crowd(store, people),
    boards = new Boards(store, uploads.get, crowd),
    meetings = new Meetings(store, boards),
    rooms = new Rooms(boards, meetings, crowd, checkEvery),
    looks = new Looks(),
    templates = new SavedTemplates(store, boards),
    shelf = new Shelf(store, boards),
    seenComments = new SeenComments(store, boards),
    previews = new Previews(store, boards),
    versions = new Versions(store, boards)
  return {
    app: createApp({
      ...{ people, crowd, boards, rooms, meetings, uploads, looks, templates, shelf, seenComments, previews, versions },
      origin: new URL(origin).origin,
    }),
    /** Resolves when Agent Access knows what agents did until now. */
    close: async (): Promise<void> => {
      rooms.close()
      looks.close()
      store.close()
      await people.recorded()
    },
  }
}
