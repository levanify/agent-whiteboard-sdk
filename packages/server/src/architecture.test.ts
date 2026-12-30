import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test } from 'vitest'
import { crew, mcp } from './crew.ts'
import { createWhiteboard } from './index.ts'
import { first, openStore, steps } from './store.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true })
})
const fileIn = (name: string) => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-'))
  folders.push(folder)
  return join(folder, name)
}

/** Who writes to a table keeps its rules, such as that a board always has an owner. Any other file asks this one. */
const ownerOf = {
  boards: 'boards.ts',
  shares: 'boards.ts',
  changes: 'boards.ts',
  board_outcomes: 'boards.ts',
  timers: 'meetings.ts',
  votes: 'meetings.ts',
  ballots: 'meetings.ts',
  rounds: 'private-notes.ts',
  drafts: 'private-notes.ts',
  templates: 'templates.ts',
  folders: 'shelf.ts',
  filed: 'shelf.ts',
  seen_comments: 'seen-comments.ts',
  versions: 'versions.ts',
  previews: 'previews.ts',
}
test('each table is written by one file', () => {
  const found = readdirSync(import.meta.dirname)
    .filter((file) => file.endsWith('.ts') && !/\.(?:test|testing)\.ts$/.test(file) && file !== 'store.ts')
    .flatMap((file) => {
      const text = readFileSync(join(import.meta.dirname, file), 'utf8'),
        writes = text.matchAll(/\b(?:INSERT(?: OR \w+)? INTO|UPDATE(?! SET)|DELETE FROM|REPLACE INTO)\s+(\w+)/g)
      return Array.from(writes, ([, table]) => `${table} in ${file}`)
    })
  const wanted = Object.entries(ownerOf).map(([table, file]) => `${table} in ${file}`)
  expect([...new Set(found)].toSorted()).toEqual(wanted.toSorted())
  const made = [...steps.join('\n').matchAll(/CREATE TABLE (\w+)/g)].map(([, table]) => table)
  expect(Object.keys(ownerOf).toSorted()).toEqual(made.toSorted())
})

/** A database out there has run these. Add the digest of a new step when it is released, and never change one. */
const released = ['a0f862fc700b19b5', '793900c356885504', '3d255f3db0378f8c', '5d87139bbc968912']
test('a step that was released never changes', () => {
  const digests = steps.map((step) => createHash('sha256').update(step).digest('hex').slice(0, 16))
  expect(digests.slice(0, released.length)).toEqual(released)
})

test('a database of every earlier step opens and has the tables of today', () => {
  const shapeOf = (file: string) => {
    const db = new DatabaseSync(file)
    const shape = db.prepare('SELECT name, sql FROM sqlite_schema ORDER BY name').all()
    db.close()
    return shape
  }
  const fresh = fileIn('fresh.db')
  openStore(fresh).close()
  for (const done of steps.keys()) {
    const file = fileIn('old.db'),
      db = new DatabaseSync(file)
    for (const step of steps.slice(0, done)) db.exec(step)
    if (done > 0) db.exec(`PRAGMA user_version = ${first + done - 1}`)
    db.close()
    openStore(file).close()
    expect(shapeOf(file), `after ${done} steps`).toEqual(shapeOf(fresh))
  }
})
test('a database that this version cannot know is refused, and stays as it is', () => {
  for (const version of [first - 1, first + steps.length]) {
    const file = fileIn('other.db'),
      db = new DatabaseSync(file)
    db.exec(`CREATE TABLE kept (id TEXT); PRAGMA user_version = ${version}`)
    db.close()
    expect(() => openStore(file)).toThrow(/from before version 0\.3|by a newer version/)
    const again = new DatabaseSync(file)
    expect(again.prepare('PRAGMA user_version').get()).toEqual({ user_version: version })
    expect(again.prepare('SELECT name FROM sqlite_schema').all()).toEqual([{ name: 'kept' }])
    again.close()
  }
})

test('a board that version 0.6.0 saved opens at each revision, and people go on with it', async () => {
  const database = fileIn('boards.db')
  copyFileSync(new URL('../fixtures/boards-0.6.0.db', import.meta.url), database)
  // Made in the same order they have the same IDs as when the file was made.
  const origin = 'http://localhost:4400',
    { people, join: come } = crew(origin),
    { app, close } = createWhiteboard({ database, origin, people })
  const { call } = mcp(app, people.allow(come('ann').id)),
    ask = async (name: string, input: object = {}) => (await call(name, input)).structuredContent
  const { boards, folders } = await ask('list_boards'),
    [{ id: board }] = boards
  expect({ boards, folders }).toMatchObject({
    boards: [{ title: 'From 0.6', starred: true, folder: folders[0].id }],
    folders: [{ name: 'Work' }],
  })
  const labels = async (version?: number) =>
    (await ask('read_board', { board, version })).frames.map(({ label }: { label: string }) => label)
  expect([await labels(0), await labels(1), await labels(2), await labels()]).toEqual([
    [],
    ['Start', 'End'],
    ['Begin', 'End'],
    ['Begin', 'End', 'Orders'],
  ])
  expect(await ask('read_board', { board, text: 'West' })).toMatchObject({ frames: [{ label: 'Orders' }] })
  expect((await ask('list_comments', { board })).comments).toMatchObject([{ text: 'Too early?' }])
  expect((await ask('list_versions', { board })).versions).toMatchObject([{ revision: 1, name: 'Agreed' }])
  expect((await ask('list_templates')).kept).toMatchObject([{ title: 'Kept' }])
  expect(await ask('read_meeting', { board })).toMatchObject({
    vote: { state: 'open', each: 2 },
    privateNotes: { notes: [{ id: 'b_note' }] },
  })
  const { changes } = await ask('board_history', { board }),
    renamed = changes.find(({ says }: { says: string }) => says === 'Table')
  expect(await ask('undo_change', { board, change: renamed.id })).toMatchObject({ revision: 4 })
  expect(await ask('reveal_private_notes', { board })).toMatchObject({ revision: 5 })
  expect(await labels()).toEqual(expect.arrayContaining(['Start', 'Plum']))
  await close()
})
