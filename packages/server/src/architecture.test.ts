import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { FILES_STEP } from '@agent-kit/database'
import { Database, Files } from '@agent-kit/database/effect'
import { testDatabase } from '@agent-kit/database/testing'
import { Effect, Layer } from 'effect'
import { afterEach, expect, test } from 'vitest'
import { crew, mcp } from './crew.ts'
import { createWhiteboard } from './index.ts'
import { Snapshots } from './services/snapshots.ts'
import { first, steps as sqliteSteps } from './sqlite-steps.ts'
import { openStore, steps } from './store.ts'

const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
/** Where the data of this file goes: beside it, or into an empty database on the server in TEST_DATABASE_URL. */
async function placeFor(file: string) {
  if (!process.env['TEST_DATABASE_URL']) return { database: file }
  const { url, remove } = await testDatabase()
  closing.push(remove)
  return { database: url, sqliteFile: file }
}
const fileIn = (name: string) => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-'))
  closing.push(() => rmSync(folder, { recursive: true }))
  return join(folder, name)
}

/** Who writes to a table keeps its rules, such as that a board always has an owner. Any other file asks this one. */
const ownerOf = {
  boards: 'services/boards.ts',
  snapshots: 'services/snapshots.ts',
  shares: 'services/boards.ts',
  changes: 'services/change-log.ts',
  board_outcomes: 'services/change-log.ts',
  timers: 'services/meetings.ts',
  votes: 'services/meetings.ts',
  ballots: 'services/meetings.ts',
  rounds: 'services/private-notes.ts',
  drafts: 'services/private-notes.ts',
  templates: 'services/templates.ts',
  folders: 'services/shelf.ts',
  filed: 'services/shelf.ts',
  seen_comments: 'services/seen-comments.ts',
  versions: 'services/versions.ts',
  previews: 'services/previews.ts',
}
test('each table is written by one file', () => {
  const found = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter(
      (file) =>
        file.endsWith('.ts') &&
        !/\.(?:test|testing)\.ts$/.test(file) &&
        !['store.ts', 'sqlite-steps.ts'].includes(file),
    )
    .flatMap((file) => {
      const text = readFileSync(join(import.meta.dirname, file), 'utf8'),
        writes = text.matchAll(/\b(?:INSERT(?: OR \w+)? INTO|UPDATE(?! SET)|DELETE FROM|REPLACE INTO)\s+(\w+)/g)
      return Array.from(writes, ([, table]) => `${table} in ${file}`)
    })
  const wanted = Object.entries(ownerOf).map(([table, file]) => `${table} in ${file}`)
  expect([...new Set(found)].toSorted()).toEqual(wanted.toSorted())
  const made = [
    ...steps
      .join('\n')
      .replace(FILES_STEP, '')
      .matchAll(/CREATE TABLE (\w+)/g),
  ].map(([, table]) => table)
  expect(Object.keys(ownerOf).toSorted()).toEqual(made.toSorted())
})

/** A database out there has run these. Add the digest of a new step when it is released, and never change one. */
const released: readonly string[] = ['f2112f219e592127'],
  releasedForSqlite = ['a0f862fc700b19b5', '793900c356885504', '3d255f3db0378f8c', '5d87139bbc968912']
test('a step that was released never changes', () => {
  const digest = (step: string) => createHash('sha256').update(step).digest('hex').slice(0, 16)
  expect(steps.map(digest).slice(0, released.length)).toEqual(released)
  expect(sqliteSteps.map(digest)).toEqual(releasedForSqlite)
})

/** One row in every table that the first step has, as an old version would have written it. */
const oldRows = `INSERT INTO boards VALUES ('a_1', 'o_1', 'Plan', 0, x'7b7d', 0, '2026-01-01', '2026-01-02', NULL);
  INSERT INTO shares VALUES ('a_1', 'member:o_1:u_1', 'owner');
  INSERT INTO timers VALUES ('a_1', 'Ann', 60, NULL, 60);
  INSERT INTO votes VALUES ('v_1', 'a_1', 'Ann', '["b_1"]', 1, 1);
  INSERT INTO ballots VALUES ('v_1', 'u_1', '["b_1"]');
  INSERT INTO templates VALUES ('t_1', 'u_1', 'Kept', '{}', '2026-01-01');
  INSERT INTO rounds (board, id, by_name) VALUES ('a_1', 'r_1', 'Ann');
  INSERT INTO drafts (id, board, person, by_name, words, x, y) VALUES
    ('b_2', 'a_1', 'u_1', 'Ann', 'First', 1.5, 0), ('b_1', 'a_1', 'u_1', 'Ann', 'Second', 0, 0);`
test('a file of every earlier step moves to Postgres with all it holds, and stays as it was', {
  timeout: 60_000,
}, async () => {
  for (const done of sqliteSteps.keys()) {
    const file = fileIn('old.db'),
      old = new DatabaseSync(file)
    for (const step of sqliteSteps.slice(0, done + 1)) old.exec(step)
    old.exec(`${oldRows} PRAGMA user_version = ${first + done}`)
    old.close()
    const before = readFileSync(file)
    const db = await openStore(await placeFor(file)),
      snapshots = Snapshots.layer.pipe(Layer.provide(Files.layer()), Layer.provide(Database.layerFrom(db))),
      read = Effect.flatMap(Snapshots, (one) => one.read('a_1')).pipe(Effect.provide(snapshots)),
      { bytes, revision } = (await Effect.runPromise(read)) ?? {}
    expect([Buffer.from(bytes ?? []).toString(), revision], `after step ${done}`).toEqual(['{}', 0])
    expect(await db.all('SELECT id, organization, title, deleted FROM boards')).toEqual([
      { id: 'a_1', organization: 'o_1', title: 'Plan', deleted: null },
    ])
    expect(await db.one('SELECT closed FROM votes')).toEqual({ closed: true })
    expect(await db.one('SELECT is_over FROM rounds')).toEqual({ is_over: false })
    // Private notes keep their order, and a new one comes last.
    await db.run(
      `INSERT INTO drafts (id, board, person, by_name, words, x, y) VALUES ('b_0', 'a_1', 'u', '', '', 0, 0)`,
    )
    expect((await db.all('SELECT id FROM drafts ORDER BY number')).map(({ id }) => id)).toEqual(['b_2', 'b_1', 'b_0'])
    for (const table of ['shares', 'timers', 'ballots', 'templates'])
      expect(await db.one(`SELECT count(*) AS count FROM ${table}`), table).toEqual({ count: 1 })
    await db.close()
    expect(readFileSync(file).equals(before)).toBe(true)
  }
})
test('a file that this version cannot know is refused, and stays as it is', { timeout: 60_000 }, async () => {
  for (const version of [first - 1, first + sqliteSteps.length]) {
    const file = fileIn('other.db'),
      db = new DatabaseSync(file)
    db.exec(`CREATE TABLE kept (id TEXT); PRAGMA user_version = ${version}`)
    db.close()
    const before = readFileSync(file)
    await expect(openStore(await placeFor(file))).rejects.toThrow(/from before version 0\.3|by a newer version/)
    expect(readFileSync(file).equals(before)).toBe(true)
  }
})

test('a board that version 0.6.0 saved opens at each revision, and people go on with it', async () => {
  const file = fileIn('boards.db')
  copyFileSync(new URL('../fixtures/boards-0.6.0.db', import.meta.url), file)
  // Made in the same order they have the same IDs as when the file was made.
  const origin = 'http://localhost:4400',
    { people, join: come } = crew(origin),
    { app, close } = await createWhiteboard({ ...(await placeFor(file)), origin, people })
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
