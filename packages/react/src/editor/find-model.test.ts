import type { Found } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { begin, type Message, update } from './find-model.ts'

const one = (key: string, keeps?: string): Found =>
  ({ key, on: key, kind: 'label', text: key, keeps }) as unknown as Found
const found = [one('b_1'), one('b_2', 'Locked'), one('b_3')]
const searched: Message = { _tag: 'Searched', text: 'x', matchCase: false, found }
const [first] = update(begin(), searched)
const keysOf = (commands: ReturnType<typeof update>[1]) =>
  commands.map((command) => (command._tag === 'Show' ? command.one.key : command.current?.key))

test('searching shows the first one, and stays with the one that is shown while more is typed', () => {
  expect(keysOf(update(begin(), searched)[1])).toEqual(['b_1'])
  const [second] = update(first, { _tag: 'Stepped', by: 1, found })
  expect(keysOf(update(second, { ...searched, text: 'xy' })[1])).toEqual(['b_2'])
  expect(update(second, { ...searched, text: 'z', found: [] })).toMatchObject([{ key: undefined, text: 'z' }, []])
})
test('the steps go round, and begin at the top when the shown one is gone', () => {
  expect(keysOf(update(first, { _tag: 'Stepped', by: -1, found })[1])).toEqual(['b_3'])
  const last = { ...first, key: 'b_3' }
  expect(keysOf(update(last, { _tag: 'Stepped', by: 1, found })[1])).toEqual(['b_1'])
  expect(keysOf(update({ ...first, key: 'b_9' }, { _tag: 'Stepped', by: -1, found })[1])).toEqual(['b_1'])
  expect(update(first, { _tag: 'Stepped', by: 1, found: [] })[1]).toEqual([])
})
test('only what can be changed is replaced, and then the next one is shown', () => {
  const [asked, commands] = update(first, { _tag: 'ReplaceAsked', found })
  expect(keysOf(commands)).toEqual(['b_1'])
  const [replaced, next] = update(asked, { _tag: 'Replaced', current: found[0], found, now: found.slice(1) })
  expect([replaced.key, keysOf(next), replaced.said]).toEqual(['b_3', ['b_3'], 'Replaced in 1 place'])
  expect(update({ ...first, key: 'b_2' }, { _tag: 'ReplaceAsked', found })[1]).toEqual([])
  expect(update({ ...first, key: undefined }, { _tag: 'ReplaceAsked', found })[1]).toEqual([])
  // What was done is not said about the next search.
  expect(update(replaced, searched)[0].said).toBeUndefined()
})
test('replacing all says what it left alone, and does nothing where all is left alone', () => {
  expect(update(first, { _tag: 'ReplaceAllAsked', found })[1]).toEqual([{ _tag: 'Replace', current: undefined }])
  expect(update(first, { _tag: 'ReplaceAllAsked', found: [one('b_2', 'Locked')] })[1]).toEqual([])
  const [model, commands] = update(first, { _tag: 'Replaced', current: undefined, found, now: [] })
  expect([model.said, commands]).toEqual([expect.stringContaining('left 1 place alone'), []])
  expect(update(first, { _tag: 'ByWritten', by: 'y' })[0].by).toBe('y')
})
