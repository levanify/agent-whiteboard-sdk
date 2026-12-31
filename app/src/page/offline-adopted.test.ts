import type { LiveBoard } from '@agent-whiteboard/react'
import { expect, test, vi } from 'vitest'
import { as, box, disk, labels, now, says, saysOf, settled, shared, visit, waitsIn } from './offline.testing.ts'

const rename = (label: string) => [{ edit: 'renameFrame', id: 'b_two', label }]
const safe = (live: LiveBoard) => vi.waitFor(() => expect(live.isSafe).toBe(true))
/** The frame “two” is on the server, and this browser never heard it. The connection is gone now. */
async function unheard() {
  const { id, bob } = await shared(),
    kept = disk(),
    mine = await visit(id, kept)
  mine.edit([box('one')], 'Add one')
  await settled(mine)
  now.losesAnswers = true
  mine.edit([box('two', 300)], 'Add two')
  await vi.waitFor(async () => expect(await saysOf(id)).toEqual(['Add two', 'Add one']))
  now.isOnline = false
  return { id, bob, kept, mine }
}
function online() {
  now.losesAnswers = false
  now.isOnline = true
}
const byBob = (bob: string, id: string, edits: Parameters<LiveBoard['edit']>[0]) =>
  as(bob, async () => {
    const theirs = await visit(id, disk())
    theirs.edit(edits, 'By Bob')
    await settled(theirs)
    theirs.close()
  })

test.each([0, 1, 2, 3])(
  'a change on top of one whose answer was lost is saved, pages in between: %i',
  async (pages) => {
    const { id, kept, mine } = await unheard()
    mine.edit(rename('Second'), 'Write')
    await safe(mine)
    mine.close()
    for (let i = 0; i < pages; i++) {
      const page = await visit(id, kept)
      expect(labels(page)).toEqual(['one', 'Second'])
      page.close()
    }
    online()
    const after = await visit(id, kept)
    await settled(after)
    expect([labels(after), await saysOf(id)]).toEqual([
      ['one', 'Second'],
      ['Write', 'Add two', 'Add one'],
    ])
    expect([says(after).join().includes('was not saved'), await waitsIn(kept)]).toEqual([false, []])
  },
)

test.each([
  ['stays open', false],
  ['is closed, and the next one sends it', true],
])(
  'what a later page writes on such a frame is saved, when that page %s',
  async (_, closes) => {
    const { id, bob, kept, mine } = await unheard()
    mine.edit(rename('Second'), 'Write')
    await safe(mine)
    mine.close()
    const page = await visit(id, kept)
    page.edit(rename('Third'), 'Write more')
    await safe(page)
    if (closes) page.close()
    online()
    // It is about something else, and stands between what this person did.
    await byBob(bob, id, [box('bob', 900)])
    const last = closes ? await visit(id, kept) : page
    await vi.waitFor(() => expect(labels(last).toSorted()).toEqual(['Third', 'bob', 'one']), 10_000)
    await settled(last)
    expect(await saysOf(id)).toEqual(['Write more', 'Write', 'By Bob', 'Add two', 'Add one'])
    expect([says(last).join().includes('meantime'), await waitsIn(kept)]).toEqual([false, []])
    // And it goes on under its own name.
    last.edit(rename('Fourth'), 'Write again')
    await settled(last)
    expect(labels(last)).toContain('Fourth')
  },
  20_000,
)

test.each([
  ['the page that took it over', true],
  ['the one after it', false],
])(
  'what somebody else changed in between is still refused, by %s',
  async (_, stays) => {
    const { id, bob, kept, mine } = await unheard()
    mine.edit(rename('Second'), 'Write')
    await safe(mine)
    mine.close()
    const page = await visit(id, kept)
    if (!stays) page.close()
    online()
    await byBob(bob, id, rename('Of Bob'))
    const last = stays ? page : await visit(id, kept)
    await vi.waitFor(() => expect(labels(last)).toEqual(['one', 'Of Bob']), 10_000)
    await settled(last)
    expect(await saysOf(id)).toEqual(['By Bob', 'Add two', 'Add one'])
    expect(says(last).join()).toMatch(/“Write”.*bob changed/)
    expect(await waitsIn(kept)).toEqual([])
  },
  20_000,
)

test('two pages that are open at once save it once, and both show it', async () => {
  const { id, kept, mine } = await unheard()
  mine.edit(rename('Second'), 'Write')
  await safe(mine)
  mine.close()
  // Without locks a page cannot tell that another one has them already, so both take them over.
  vi.stubGlobal('navigator', { language: 'en' })
  const pages = [await visit(id, kept), await visit(id, kept)]
  expect(pages.map((page) => page.view().waiting)).toEqual([2, 2])
  online()
  for (const page of pages) {
    await settled(page)
    await vi.waitFor(() => expect(labels(page)).toEqual(['one', 'Second']), 10_000)
    expect(says(page).join()).not.toContain('meantime')
  }
  expect(await saysOf(id)).toEqual(['Write', 'Add two', 'Add one'])
  await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]))
}, 20_000)

test.each([
  ['while it is offline', true],
  ['after all is saved', false],
])(
  'a later page takes it back, %s',
  async (_, isOffline) => {
    const { id, kept, mine } = await unheard()
    mine.edit(rename('Second'), 'Write')
    await safe(mine)
    mine.close()
    const page = await visit(id, kept)
    if (!isOffline) {
      online()
      await settled(page)
    }
    // The connection may only just be back. What was pressed then is done as soon as it is.
    await page.undo()
    await vi.waitFor(() => expect(labels(page)).toEqual(['one', 'two']), 10_000)
    // It waits as taken back, and a further page finishes that.
    if (isOffline) {
      await safe(page)
      page.close()
      online()
    }
    const last = isOffline ? await visit(id, kept) : page
    await settled(last)
    await vi.waitFor(() => expect(labels(last)).toEqual(['one', 'two']), 10_000)
    last.edit(rename('Third'), 'Write anew')
    await settled(last)
    expect(labels(last)).toEqual(['one', 'Third'])
    expect((await saysOf(id)).toReversed().slice(0, 2)).toEqual(['Add one', 'Add two'])
    await vi.waitFor(async () => expect(await waitsIn(kept)).toEqual([]))
  },
  20_000,
)

test('what version 0.8.0 took over and wrote down under the name of its own page is saved too', async () => {
  const { id, kept, mine } = await unheard()
  mine.edit(rename('Second'), 'Write')
  await safe(mine)
  mine.close()
  const rows = (await waitsIn(kept)) as { key: string; connection: string; sent: { changeId: string } }[]
  for (const row of rows) {
    const connection = 'page_of_080'
    await kept.remove(row.key)
    await kept.put({
      ...{ ...row, connection, key: `wait#${connection}#change#${row.sent.changeId}` },
      sent: { ...row.sent, connection },
    } as never)
  }
  online()
  const after = await visit(id, kept)
  await settled(after)
  expect([labels(after), await saysOf(id)]).toEqual([
    ['one', 'Second'],
    ['Write', 'Add two', 'Add one'],
  ])
  expect(await waitsIn(kept)).toEqual([])
})
