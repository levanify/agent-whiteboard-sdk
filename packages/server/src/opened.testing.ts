import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { layerFrom } from '@agent-access/client/effect'
import type { Bucket } from '@agent-kit/database'
import { Database, Files } from '@agent-kit/database/effect'
import { testDatabase } from '@agent-kit/database/testing'
import { Effect, Layer, ManagedRuntime } from 'effect'
import type { crew } from './crew.ts'
import { createWhiteboard, type Settings } from './index.ts'
import { toErrors } from './logs.ts'
import { withPromises } from './promised.testing.ts'
import { type Actor, personOf } from './rules/people.ts'
import { mostWeight } from './rules/weight.ts'
import { aroundLayer } from './services/around.ts'
import { MostWeight } from './services/boards.ts'
import { coreLayer } from './services/core.ts'
import { UploadShelf } from './services/uploads.ts'
import { openStore } from './store.ts'

type Given = Omit<Settings, 'database'> & { readonly database?: string | undefined }
/** For tests: a whiteboard on an empty database of its own, in memory or on the server in TEST_DATABASE_URL. */
export async function opened({ database, ...settings }: Given) {
  const { url, remove } = database === undefined ? await testDatabase() : { url: database, remove: () => undefined },
    { app, close } = await createWhiteboard({ ...settings, database: url })
  return {
    app,
    close: async () => {
      await close()
      await remove()
    },
  }
}
/** An empty database that is still there after a restart. */
export async function lastingDatabase(): Promise<Awaited<ReturnType<typeof testDatabase>>> {
  if (process.env['TEST_DATABASE_URL']) return testDatabase()
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-'))
  return { url: join(folder, 'boards'), remove: async () => rmSync(folder, { recursive: true }) }
}
/** What a test puts in the place of a service, such as storage that is slow. */
export interface Instead {
  readonly db?: (db: Database['Service']) => Database['Service']
  readonly files?: (files: Files['Service']) => Files['Service']
  readonly bucket?: Bucket
  readonly uploads?: UploadShelf['Service']['get']
}
/** The services of a server on this database, for promises. */
export async function programOn(
  database: Awaited<ReturnType<typeof openStore>>,
  people: ReturnType<typeof crew>['people'],
  { db = (one) => one, files = (one) => one, bucket, uploads }: Instead = {},
  most = mostWeight,
) {
  const given = Layer.effect(Database, Effect.map(Database, db)).pipe(
      Layer.provide(Database.layerFrom(database)),
      Layer.provideMerge(Layer.merge(layerFrom(people), toErrors)),
    ),
    storage = Layer.effect(Files, Effect.map(Files, files)).pipe(
      Layer.provide(Files.layer(bucket)),
      Layer.provide(given),
    ),
    shelf =
      uploads === undefined
        ? UploadShelf.layer
        : Layer.effect(
            UploadShelf,
            Effect.map(UploadShelf, (one) => ({ ...one, get: uploads })),
          ).pipe(Layer.provide(UploadShelf.layer)),
    runtime = ManagedRuntime.make(
      aroundLayer.pipe(
        Layer.provideMerge(coreLayer(storage, shelf)),
        Layer.provideMerge(given),
        Layer.provide(Layer.succeed(MostWeight, most)),
      ),
    )
  const program = await withPromises(runtime)
  return {
    ...program,
    close: async () => {
      await program.over()
      await runtime.dispose()
    },
  }
}
/** Boards without a server around them, and somebody who has one. */
export async function openedBoards(
  staff: ReturnType<typeof crew>,
  { name = 'ann', most, upload }: { name?: string; most?: number | undefined; upload?: Instead['uploads'] } = {},
) {
  const { url, remove } = await testDatabase(),
    db = await openStore({ database: url }),
    closing: (() => Promise<void>)[] = [],
    /** As a second server on the same database has them. */
    another = async (instead: Instead = {}) => {
      const uploads = upload === undefined ? {} : { uploads: upload },
        program = await programOn(db, staff.people, { ...uploads, ...instead }, most)
      closing.push(program.close)
      return program
    },
    program = await another()
  const signUp = async (person: string): Promise<Actor> => {
    const known = await staff.people.identity(staff.join(person).id)
    if (known === null) throw new Error('Nobody is there')
    return personOf(known)
  }
  const ann = await signUp(name),
    id = String(await program.boards.create(ann, 'Plan'))
  return {
    ...{ ...program, db, another, signUp, ann, id },
    close: async () => {
      await Promise.all(closing.map((close) => close()))
      await db.close()
      await remove()
    },
  }
}
