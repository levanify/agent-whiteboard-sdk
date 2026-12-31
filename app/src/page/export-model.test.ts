import { expect, test } from 'vitest'
import { begin, idsOf, type Message, update } from './export-model.ts'

const after = (chosen: readonly string[], ...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin(chosen))
test('what is chosen on the board is exported, and otherwise all of it', () => {
  expect(idsOf(begin(['b_a']), ['b_a'])).toEqual(['b_a'])
  expect(idsOf(begin([]), [])).toBeUndefined()
  expect(idsOf(after(['b_a'], { _tag: 'WhatPicked', said: 'all' }), ['b_a'])).toBeUndefined()
})
test('some frames are ticked and taken off, each once', () => {
  const some: Message = { _tag: 'WhatPicked', said: 'some' },
    ticked = (id: string, isOn = true): Message => ({ _tag: 'FrameTurned', id, isOn })
  expect(idsOf(after([], some), [])).toEqual([])
  const model = after([], some, ticked('b_a'), ticked('b_b'), ticked('b_a'), ticked('b_b', false))
  expect(idsOf(model, [])).toEqual(['b_a'])
})
test('the other choices, and nothing that is not in the list', () => {
  expect(after([], { _tag: 'FormatPicked', said: 'pptx' }, { _tag: 'PagesPicked', said: 'frames' })).toMatchObject({
    ...{ format: 'pptx', pages: 'frames' },
  })
  expect(after([], { _tag: 'FormatPicked', said: 'exe' }).format).toBe('png')
  expect(after([], { _tag: 'ScalePicked', scale: 4 }, { _tag: 'ClearTurned', isClear: true })).toMatchObject({
    ...{ scale: 4, isClear: true },
  })
})
test('what the last export said goes away when the next one begins', () => {
  const done = { says: 'Copied.', leftOut: [] },
    model = after([], { _tag: 'Ended', done })
  expect([model.done, update(model, { _tag: 'Began' })[0].done]).toEqual([done, undefined])
})
