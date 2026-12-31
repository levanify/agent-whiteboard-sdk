import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { crew, mcp } from './crew.ts'
import { lastingDatabase, opened } from './opened.testing.ts'
import { openStore } from './store.ts'

/** Every row that version 0.8.0 left in its database: the name of the table, then the row. Bytes are in base64. */
const rows = readFileSync(new URL('../fixtures/rows-0.8.0.txt', import.meta.url), 'utf8')
  .trim()
  .split('\n')
type Kept = string | number | boolean | null | { readonly base64: string }
const bytesOr = (value: Kept) =>
  typeof value === 'object' && value !== null ? Buffer.from(value.base64, 'base64') : value

test('all that version 0.8.0 kept is read, taken back and asked again as it was', { timeout: 60_000 }, async () => {
  const { url, remove } = await lastingDatabase(),
    db = await openStore({ database: url })
  for (const row of rows) {
    const [table = ''] = row.split(' ', 1),
      fields = Object.entries<Kept>(JSON.parse(row.slice(table.length))),
      places = fields.map((_, at) => `$${at + 1}`)
    await db.run(
      `INSERT INTO ${table} (${fields.map(([name]) => name).join()}) VALUES (${places.join()})`,
      fields.map(([, value]) => bytesOr(value)),
    )
  }
  await db.close()

  // Made in the same order they have the same IDs as when the rows were made.
  const origin = 'http://localhost:4400',
    { people, join } = crew(origin),
    ann = join('ann'),
    bob = join('bob'),
    { app, close } = await opened({ origin, people, database: url }),
    { call } = mcp(app, people.allow(ann.id)),
    heard: string[] = []
  const ask = async (name: string, input: object = {}) => {
    const { structuredContent } = await call(name, input)
    heard.push(`${name} ${JSON.stringify(input)}`, JSON.stringify(structuredContent, null, 1))
    return structuredContent
  }
  const page = async (cookie: string, path: string) =>
    heard.push(`GET ${path}`, await (await app.request(path, { headers: { Cookie: cookie } })).text())
  const { boards } = await ask('list_boards'),
    { id: board } = boards.find(({ title }: { title: string }) => title === 'From 0.8')
  for (const version of [0, 1, 2, 3, 4, 5, 6]) await ask('read_board', { board, version })
  for (const name of ['list_comments', 'list_versions', 'read_meeting', 'list_people']) await ask(name, { board })
  await ask('compare_versions', { board, from: 0, to: 6 })
  await ask('list_boards', { text: 'West' })
  await ask('list_templates')
  await ask('list_trash')
  await page(bob.cookie, `/api/boards/${board}`)
  await page(bob.cookie, `/api/boards/${board}/seen-comments`)

  // Who asks for the same again hears what was done then, and who asks for something else with that ID is refused.
  const { changes } = await ask('board_history', { board }),
    frame = { edit: 'addFrame', y: 0, width: 200, height: 120, clip: false },
    again = { board, revision: 0, says: 'Two boxes', changeId: 'agent-0001' },
    [from, to] = [
      { id: 'b_1', side: 'right' },
      { id: 'b_2', side: 'left' },
    ]
  await ask('edit_board', { ...again, edits: [{ ...frame, id: 'b_1', x: 0, label: 'Start' }] })
  await ask('edit_board', {
    ...again,
    edits: [
      { ...frame, id: 'b_1', x: 0, label: 'Start' },
      { ...frame, id: 'b_2', x: 400, label: 'End' },
      { edit: 'connectFrames', from, to, label: 'then', id: 'e_1' },
    ],
  })
  for (const { id } of changes) {
    const { structuredContent } = await call('undo_change', { board, change: id })
    heard.push(`undo ${id}`, String(structuredContent.revision ?? structuredContent.message))
  }
  const { revision } = await ask('read_board', { board }),
    [template] = (await ask('list_templates')).kept
  // The IDs of what these add are always others.
  const { structuredContent: added } = await call('insert_template', { board, revision, template: template.template }),
    { structuredContent: revealed } = await call('reveal_private_notes', { board })
  const { frames } = (await call('read_board', { board })).structuredContent
  expect([added.revision, revealed.revision]).toEqual([revision + 1, revision + 2])
  expect(frames.map(({ label }: { label: string }) => label)).toEqual(expect.arrayContaining(['Begin', 'End', 'Plum']))
  await close()
  await remove()
  await expect(`${heard.join('\n')}\n`).toMatchFileSnapshot('../fixtures/rows-0.8.0.answers.txt')
})
