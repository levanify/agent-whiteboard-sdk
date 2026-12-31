import { expect, test } from 'vitest'
import { begin, update } from './work-model.ts'

test('a second press starts nothing until the work has ended', () => {
  const work = () => Promise.resolve(),
    [busy, commands] = update(begin(), { _tag: 'Asked', work })
  expect([busy.isBusy, commands]).toEqual([true, [{ _tag: 'Start', work }]])
  expect(update(busy, { _tag: 'Asked', work })).toEqual([busy, []])
  const [done] = update(busy, { _tag: 'Ended' })
  expect(update(done, { _tag: 'Asked', work })[1]).toHaveLength(1)
})
