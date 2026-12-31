import type { People } from '@agent-access/client'
import { layerFrom } from '@agent-access/client/effect'
import { type Bucket, openFiles } from '@agent-kit/database'
import { Database, Files } from '@agent-kit/database/effect'
import { loadFormulas } from '@agent-whiteboard/engine'
import { Layer, ManagedRuntime } from 'effect'
import { createApp } from './http.ts'
import { Rooms } from './live.ts'
import { toErrors } from './logs.ts'
import { Looks } from './looks.ts'
import { oldCore } from './old-core.ts'
import { aroundLayer } from './services/around.ts'
import { coreLayer } from './services/core.ts'
import { openStore, type Place } from './store.ts'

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
    runtime = ManagedRuntime.make(
      aroundLayer.pipe(
        Layer.provideMerge(coreLayer(Files.layer(bucket))),
        Layer.provideMerge(Layer.mergeAll(Database.layerFrom(db), layerFrom(people), toErrors)),
      ),
    ),
    old = await oldCore(runtime),
    rooms = new Rooms(old.boards, old.meetings, old.crowd, checkEvery),
    looks = new Looks()
  // What was uploaded to the bucket, and then not saved or not needed any more.
  const sweeping = setInterval(() => {
    files.sweep().catch((error: unknown) => console.error('Clearing up the bucket failed:', error))
  }, sweepEvery)
  sweeping.unref()
  return {
    app: createApp({
      ...{ ...old, people, rooms, looks, origin: new URL(origin).origin },
    }),
    /** Resolves when all is saved, and Agent Access knows what agents did until now. */
    close: async (): Promise<void> => {
      clearInterval(sweeping)
      rooms.close()
      looks.close()
      // All that was asked for is saved first. The end of the runtime would stop whoever still waits for a turn.
      await old.boards.settled()
      await runtime.dispose()
      await db.close()
      await people.recorded()
    },
  }
}
