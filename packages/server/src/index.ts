import type { People } from '@agent-access/client'
import { type Bucket, openFiles } from '@agent-kit/database'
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
import { Snapshots } from './snapshots.ts'
import { openStore, type Place } from './store.ts'
import { SavedTemplates } from './templates.ts'
import { UploadShelf } from './uploads.ts'
import { Versions } from './versions.ts'

/** An edit that writes a formula is refused if the formula is wrong, so this has to be here before the first one. */
await loadFormulas()

export interface Settings extends Place {
  /** Where the contents of boards are kept, from `bucketFrom` of `@agent-kit/database`. Without one, in the database. */
  readonly bucket?: Bucket | undefined
  /** The address people open. Changes from pages at any other address are refused. */
  readonly origin: string
  /** Who comes in, and what they belong to: `readPeople` of `@agent-access/client`, with `peopleOf` of the origin. */
  readonly people: People
  /** Milliseconds between two looks at whether everybody who has a board open may still have it. */
  readonly checkEvery?: number
}
const sweepEvery = 60 * 60 * 1000
/** What `@agent-access/client` has to know about a whiteboard. */
export const peopleOf = (origin: string) =>
  ({
    ...{ project: 'whiteboard', origin: new URL(origin).origin, resource: new URL('/mcp', origin).href },
    scopes: ['read', 'write'],
  }) as const
/** One process at a time has to do all the work on a database: open boards are held in its memory. */
export async function createWhiteboard({ origin, people, checkEvery, bucket, ...place }: Settings) {
  const db = await openStore(place),
    files = openFiles(db, bucket),
    uploads = new UploadShelf(),
    crowd = new Crowd(db, people),
    boards = new Boards(db, new Snapshots(db, files), uploads.get, crowd),
    meetings = new Meetings(db, boards),
    rooms = new Rooms(boards, meetings, crowd, checkEvery),
    looks = new Looks(),
    templates = new SavedTemplates(db, boards),
    shelf = new Shelf(db, boards),
    seenComments = new SeenComments(boards),
    previews = new Previews(db, boards),
    versions = new Versions(db, boards)
  // What was uploaded to the bucket, and then not saved or not needed any more.
  const sweeping = setInterval(() => {
    files.sweep().catch((error: unknown) => console.error('Clearing up the bucket failed:', error))
  }, sweepEvery)
  sweeping.unref()
  return {
    app: createApp({
      ...{ people, crowd, boards, rooms, meetings, uploads, looks, templates, shelf, seenComments, previews, versions },
      origin: new URL(origin).origin,
    }),
    /** Resolves when all is saved, and Agent Access knows what agents did until now. */
    close: async (): Promise<void> => {
      clearInterval(sweeping)
      rooms.close()
      looks.close()
      await boards.settled()
      await db.close()
      await people.recorded()
    },
  }
}
