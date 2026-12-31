/** The server as services on Effect, for a program that starts it in this way. `index.ts` has the same with promises. */
import type { People } from '@agent-access/client'
import { layerFrom } from '@agent-access/client/effect'
import type { Bucket } from '@agent-kit/database'
import { Database, Files } from '@agent-kit/database/effect'
import { loadFormulas } from '@agent-whiteboard/engine'
import { Cause, Effect, Layer, ManagedRuntime, Schedule } from 'effect'
import { Site } from './actions/site.ts'
import { whiteboardApp } from './edge/app.ts'
import { Rooms } from './live.ts'
import { Looks } from './looks.ts'
import { fromOld } from './moving.ts'
import { type Core, oldCore } from './old-core.ts'
import { aroundLayer } from './services/around.ts'
import { Boards } from './services/boards.ts'
import { coreLayer } from './services/core.ts'
import { openStore, type Place } from './store.ts'

export { whiteboardApp }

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

/** What was uploaded to the bucket, and then not saved or not needed any more. */
export const sweeping = Layer.effectDiscard(
  Effect.gen(function* () {
    const files = yield* Files
    yield* files.sweep.pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logError('Clearing up the bucket failed:', Cause.squash(cause)),
      ),
      Effect.schedule(Schedule.fixed('1 hour')),
      Effect.forkScoped,
    )
  }),
)
/** The one place for the parts that are still classes: open lines, and the process that draws. */
const stillOld = (checkEvery: number | undefined) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const context = yield* Effect.context<Core>(),
        old = yield* Effect.promise(() => oldCore(ManagedRuntime.make(Layer.succeedContext(context))))
      const rooms = yield* Effect.acquireRelease(
        Effect.sync(() => new Rooms(old.boards, old.meetings, old.crowd, checkEvery)),
        (made) => Effect.sync(() => made.close()),
      )
      const looks = yield* Effect.acquireRelease(
        Effect.sync(() => new Looks()),
        (made) => Effect.sync(() => made.close()),
      )
      return fromOld({ ...old, rooms, looks })
    }),
  )
/** All that was asked for is saved before anything it needs ends. */
const settling = Layer.effectDiscard(Effect.flatMap(Boards, ({ settled }) => Effect.addFinalizer(() => settled)))

/**
 * The services that `whiteboardApp` works with. At the end the lines and the drawing stop first. Then what was begun is
 * saved, then the database closes, and at last Agent Access hears what agents did until now.
 */
export const whiteboardLayer = ({ origin, people, checkEvery, bucket, ...place }: Settings) => {
  const database = Layer.unwrap(
    Effect.map(
      Effect.acquireRelease(
        Effect.promise(() => openStore(place)),
        (db) => Effect.promise(() => db.close()),
      ),
      (db) => Database.layerFrom(db),
    ),
  )
  return Layer.merge(stillOld(checkEvery), sweeping).pipe(
    Layer.provideMerge(settling),
    Layer.provideMerge(aroundLayer),
    Layer.provideMerge(coreLayer(Files.layer(bucket))),
    Layer.provideMerge(
      Layer.mergeAll(database, layerFrom(people), Layer.succeed(Site, { origin: new URL(origin).origin })),
    ),
    Layer.provideMerge(Layer.effectDiscard(Effect.addFinalizer(() => Effect.promise(() => people.recorded())))),
  )
}
