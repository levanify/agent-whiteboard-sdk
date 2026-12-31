import { expect, test } from 'vitest'
import { begin, type Message, type Shown, update } from './gallery-model.ts'

const one = (id: string) => ({ id, title: id, content: { frames: [], edges: [] } }) as unknown as Shown
const after = (...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin())

test('a slow reading does not bring back what is gone', () => {
  const [first, commands] = update(begin(), { _tag: 'Opened' })
  expect(commands).toEqual([{ _tag: 'Read', turn: 1 }])
  const [second, again] = update(first, { _tag: 'Changed', gone: 't_1' })
  expect(again).toEqual([{ _tag: 'Read', turn: 2 }])
  const [newest] = update(second, { _tag: 'Arrived', turn: 2, items: [one('t_2')] })
  expect(update(newest, { _tag: 'Arrived', turn: 1, items: [one('t_1'), one('t_2')] })[0]).toBe(newest)
  expect(update(newest, { _tag: 'ReadFailed', turn: 1, error: 'Slow' })[0]).toBe(newest)
})
test('what was read stays when a later reading fails, and an error goes with the next good one', () => {
  const [failed] = update(after({ _tag: 'Opened' }, { _tag: 'Arrived', turn: 1, items: [one('t_1')] }), {
    ...{ _tag: 'ReadFailed', turn: 2, error: 'Not there' },
  })
  expect(failed).toMatchObject({ error: 'Not there', items: [{ id: 't_1' }] })
  expect(update(failed, { _tag: 'Arrived', turn: 3, items: [] })[0]).toMatchObject({ error: undefined, items: [] })
})
test('a template is deleted once, and can be tried again if that failed', () => {
  const asked: Message = { _tag: 'Removed', id: 't_1' },
    [leaves, commands] = update(begin(), asked)
  expect(commands).toEqual([{ _tag: 'Remove', id: 't_1' }])
  expect(update(leaves, asked)[1]).toEqual([])
  const [failed] = update(leaves, { _tag: 'ChangeFailed', gone: 't_1', error: 'No' })
  expect([failed.error, update(failed, asked)[1].length]).toEqual(['No', 1])
})
test('a template needs a name', () => {
  expect(update(begin(), { _tag: 'Saved', title: '' })[1]).toEqual([])
  expect(update(begin(), { _tag: 'Saved', title: 'Plan' })[1]).toEqual([{ _tag: 'Save', title: 'Plan' }])
  expect(after({ _tag: 'Searched', search: 'plan' }).search).toBe('plan')
})
