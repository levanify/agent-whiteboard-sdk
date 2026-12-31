import type { Member } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { begin, type Message, offeredIn, update } from './mention-model.ts'

const members = ['Ana Lim', 'Anders', 'Ben Ode'].map((name) => ({ id: name, name })) as unknown as readonly Member[]
const typed = (text: string, cursor = text.length): Message => ({ _tag: 'Typed', text, cursor })
const after = (...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin(''))
const names = (...messages: readonly Message[]) =>
  offeredIn(after(...messages), members).offered.map(({ name }) => name)

test('people are offered for the word after an @ just before the cursor', () => {
  expect(names(typed('Ask @an'))).toEqual(['Ana Lim', 'Anders'])
  expect(names(typed('@'))).toHaveLength(3)
  expect(names(typed('mail@an'))).toEqual([])
  expect(names(typed('@an and more'))).toEqual([])
  expect(names(typed('@an and more'), { _tag: 'CursorMoved', cursor: 3 })).toHaveLength(2)
})
test('the arrows go round the list, and typing begins at its top again', () => {
  const step = (by: 1 | -1): Message => ({ _tag: 'Stepped', by, members })
  const chosen = (...messages: readonly Message[]) => offeredIn(after(typed('@an'), ...messages), members).chosen?.name
  expect([chosen(), chosen(step(1)), chosen(step(1), step(1)), chosen(step(-1))]).toEqual([
    'Ana Lim',
    'Anders',
    'Ana Lim',
    'Anders',
  ])
  expect(chosen(step(1), typed('@a'))).toBe('Ana Lim')
  const nobody = after(typed('no one'))
  expect(update(nobody, step(1))[0]).toBe(nobody)
})
test('a name takes the place of what was begun, and the cursor goes behind it', () => {
  const [model, commands] = update(after(typed('Ask @an now', 7)), { _tag: 'Mentioned', name: 'Ana Lim' })
  expect(model).toMatchObject({ text: 'Ask @Ana Lim  now', cursor: 13, at: 0 })
  expect(commands).toEqual([{ _tag: 'PutCursor', at: 13 }])
})
test('a list that was closed stays closed until the next letter', () => {
  expect(names(typed('@an'), { _tag: 'ListShut' })).toEqual([])
  expect(names(typed('@an'), { _tag: 'ListShut' }, typed('@ana'))).toEqual(['Ana Lim'])
  expect(after(typed('Hello'), { _tag: 'Sent' }).text).toBe('')
})
