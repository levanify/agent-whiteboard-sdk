import { expect, test } from 'vitest'
import { lostOf, stateOf } from './board-words.ts'

const view = { closed: undefined, connected: true, waiting: 0 }
test('the word beside the name says whether changes are safe', () => {
  expect([stateOf(view, true), stateOf({ ...view, waiting: 2 }, true)]).toEqual(['Saved', 'Saving'])
  const offline = { ...view, connected: false }
  expect(stateOf(offline, true)).toBe('Offline')
  expect(stateOf({ ...offline, waiting: 2 }, true)).toContain('kept in this browser')
  expect(stateOf({ ...offline, waiting: 2 }, false)).toContain('leave this page open')
  expect(stateOf({ ...offline, closed: 'deleted' }, true)).toBe('Closed')
})
test('a closed board says what becomes of changes that were not sent', () => {
  expect(lostOf(view, true)).toBeUndefined()
  expect(lostOf({ closed: 'deleted', waiting: 0 }, true)).toBe('This board was deleted.')
  expect(lostOf({ closed: 'deleted', waiting: 1 }, true)).toContain('could not be saved')
  expect(lostOf({ closed: 'newer', waiting: 2 }, true)).toContain('sends them when you open')
  expect(lostOf({ closed: 'newer', waiting: 2 }, false)).toContain('cannot keep them')
})
