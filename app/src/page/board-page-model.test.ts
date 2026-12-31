import { expect, test } from 'vitest'
import { begin, type Message, update } from './board-page-model.ts'
import type { ImportWork } from './import-work.ts'
import type { Changed } from './server.ts'

const change = { id: 'c_1', revision: 7 } as unknown as Changed
const after = (...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin())

test('a restored version closes History, and is undone once', () => {
  const open = after({ _tag: 'HistoryOpened' }),
    [restored, commands] = update(open, { _tag: 'Restored', change, says: 'As it was' })
  expect([restored.showsHistory, restored.restored?.says, commands]).toEqual([
    ...[false, 'As it was'],
    [{ _tag: 'Adopt', change: 'c_1' }],
  ])
  const [undone, undo] = update(restored, { _tag: 'RestoreUndone' })
  expect(undo).toEqual([{ _tag: 'Undo', change: 'c_1' }])
  expect(update(undone, { _tag: 'RestoreUndone' })[1]).toEqual([])
  expect(update(restored, { _tag: 'RestoreDismissed' })).toMatchObject([{ restored: undefined }, []])
  expect(update(open, { _tag: 'HistoryClosed' })[0]).toEqual(begin())
})
test('the menu of a phone opens and closes, and a press in the bar of a desk draws nothing again', () => {
  const open = after({ _tag: 'RestTurned' })
  expect([open.showsRest, update(open, { _tag: 'RestTurned' })[0].showsRest]).toEqual([true, false])
  expect(update(open, { _tag: 'RestClosed' })[0].showsRest).toBe(false)
  const closed = begin()
  expect(update(closed, { _tag: 'RestClosed' })[0]).toBe(closed)
})
test('one import is open at a time, and what is chosen is known for an export', () => {
  const work = {} as ImportWork,
    open = after({ _tag: 'ImportBegan', work }, { _tag: 'Chose', ids: ['b_a'] })
  expect([open.work, open.chosen]).toEqual([work, ['b_a']])
  expect(update(open, { _tag: 'ImportEnded' })[0].work).toBeUndefined()
})
