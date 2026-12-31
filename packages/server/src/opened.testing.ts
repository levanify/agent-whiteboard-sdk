import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openFiles } from '@agent-kit/database'
import { testDatabase } from '@agent-kit/database/testing'
import { Boards, type Uploads } from './boards.ts'
import type { crew } from './crew.ts'
import { Crowd } from './crowd.ts'
import { createWhiteboard, type Settings } from './index.ts'
import { type Actor, personOf } from './rules/people.ts'
import { Snapshots } from './snapshots.ts'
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
/** Boards without a server around them, and somebody who has one. */
export async function openedBoards(
  staff: ReturnType<typeof crew>,
  { name = 'ann', most, upload = () => undefined }: { name?: string; most?: number | undefined; upload?: Uploads } = {},
) {
  const { url, remove } = await testDatabase(),
    db = await openStore({ database: url }),
    files = openFiles(db),
    crowd = new Crowd(db, staff.people),
    /** As a second server on the same database has them. */
    boardsOn = (given = db, kept = files) => new Boards(given, new Snapshots(given, kept), upload, crowd, most),
    boards = boardsOn()
  const signUp = async (person: string): Promise<Actor> => {
    const known = await staff.people.identity(staff.join(person).id)
    if (known === null) throw new Error('Nobody is there')
    return personOf(known)
  }
  const ann = await signUp(name),
    id = String(await boards.create(ann, 'Plan'))
  return {
    ...{ db, files, crowd, boardsOn, boards, signUp, ann, id },
    close: async () => {
      await boards.settled()
      await db.close()
      await remove()
    },
  }
}
