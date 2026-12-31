import { expect, test } from 'vitest'
import { begin, update } from './action-model.ts'

test('a second click asks for nothing until the first one is done', () => {
  const work = () => Promise.resolve(),
    [busy, commands] = update(begin(), { _tag: 'Asked', work })
  expect([busy.busy, commands]).toEqual([true, [{ _tag: 'Run', work }]])
  expect(update(busy, { _tag: 'Asked', work })).toEqual([busy, []])
  expect(update(busy, { _tag: 'Done' })[0]).toEqual(begin())
})
test('what went wrong shows until the next try', () => {
  const [failed] = update({ busy: true, error: undefined }, { _tag: 'Failed', error: 'No connection' })
  expect(failed).toEqual({ busy: false, error: 'No connection' })
  expect(update(failed, { _tag: 'Asked', work: () => Promise.resolve() })[0]).toEqual({ busy: true, error: undefined })
})
