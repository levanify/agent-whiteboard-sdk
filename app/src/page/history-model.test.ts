import { expect, test } from 'vitest'
import { begin, queryOf, update } from './history-model.ts'
import type { Moment } from './server.ts'

const moment = (revision: number): Moment => ({ id: `c_${revision}`, revision }) as unknown as Moment
test('a moment is shown, compared with the same one as before', () => {
  const [compared, commands] = update(begin(9), { _tag: 'Wished', wanted: { at: 9, with: 4 } })
  expect(commands).toEqual([{ _tag: 'Show', wanted: { at: 9, with: 4 } }])
  expect(update(compared, { _tag: 'MomentChosen', at: 6 })[0].wanted).toEqual({ at: 6, with: 4 })
  // Nothing is compared with itself.
  expect(update(compared, { _tag: 'MomentChosen', at: 4 })[0].wanted).toEqual({ at: 4, with: undefined })
})
test('older changes come behind the others, until there are none', () => {
  const [some] = update(begin(9), { _tag: 'OlderCame', turn: 0, moments: [moment(3), moment(2)] }),
    [more] = update(some, { _tag: 'OlderCame', turn: 0, moments: [moment(1)] })
  expect([more.older.map(({ revision }) => revision), more.isEnd]).toEqual([[3, 2, 1], false])
  expect(update(more, { _tag: 'OlderCame', turn: 0, moments: [] })[0]).toMatchObject({ isEnd: true })
})
test('another author starts a new list, and a late answer for the old one is left out', () => {
  const [some] = update(begin(9), { _tag: 'OlderCame', turn: 0, moments: [moment(3)] }),
    [ana, commands] = update(some, { _tag: 'AuthorPicked', author: '1' })
  expect(ana).toMatchObject({ author: '1', older: [], isEnd: false })
  expect(commands).toEqual([{ _tag: 'Load', author: '1' }])
  expect(update(ana, { _tag: 'OlderCame', turn: 0, moments: [moment(2)] })[0]).toBe(ana)
})
test('the question for the server', () => {
  expect(queryOf(undefined)).toBe('')
  expect(queryOf({ by: 'u 1', byName: 'Ana & Co' }, 5)).toBe('by=u+1&byName=Ana+%26+Co&before=5')
})
