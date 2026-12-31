import { expect, test } from 'vitest'
import { begin, isLooking, shownOf, update } from './home-model.ts'
import type { Listed } from './server.ts'

const board = (id: string, title: string, more: Partial<Listed> = {}): Listed =>
  ({ id, title, updated: `2027-01-0${id}`, created: `2026-01-0${id}`, starred: false, ...more }) as unknown as Listed
const boards = [
  board('1', 'Plan 10', { starred: true }),
  board('2', 'Plan 9', { folder: 'f_1' }),
  board('3', 'Retrospective', { created: '2025-01-01' }),
]
const none = new Map<string, unknown>()
const ids = (change: Partial<Parameters<typeof shownOf>[1]>, hits = none) =>
  shownOf(boards, { ...begin(undefined), ...change }, hits)
    .map(({ id }) => id)
    .join('')

test('boards come in the order that was picked', () => {
  expect([ids({}), ids({ order: 'created' }), ids({ order: 'title' })]).toEqual(['321', '213', '213'])
})
test('a folder has its own boards, and a search goes through all of them', () => {
  expect([ids({ shelf: 'starred' }), ids({ shelf: 'f_1' }), ids({ shelf: 'f_9' })]).toEqual(['1', '2', ''])
  expect(ids({ shelf: 'f_1', text: ' 10  PLAN ' })).toBe('1')
  // The words are on that board, and not in its name.
  expect(ids({ text: 'budget' }, new Map([['3', []]]))).toBe('3')
  expect([isLooking({ text: '  ' }), isLooking({ text: 'a' })]).toEqual([false, true])
})
test('typing looks on the boards as well', () => {
  const [model, commands] = update(begin('o_1'), { _tag: 'Searched', text: 'Plan ' })
  expect([model.text, commands]).toEqual(['Plan ', [{ _tag: 'LookFor', text: 'Plan' }]])
})
test('a board that was thrown away comes back once', () => {
  const [first] = boards
  if (first === undefined) return expect.fail('no board')
  const [thrown, commands] = update(begin(undefined), { _tag: 'ThrownAway', board: first })
  expect(commands).toEqual([{ _tag: 'Throw', id: '1' }])
  const [back, again] = update(thrown, { _tag: 'BroughtBack' })
  expect([back.thrown, again]).toEqual([undefined, [{ _tag: 'BringBack', id: '1' }]])
  expect(update(back, { _tag: 'BroughtBack' })[1]).toEqual([])
  expect(update(thrown, { _tag: 'ThrownDismissed' })).toEqual([begin(undefined), []])
})
