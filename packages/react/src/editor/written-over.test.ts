import { expect, test } from 'vitest'
import { askToReplace, endOf } from './written-over.ts'

test('nobody writes over the words of somebody else without knowing', () => {
  expect(endOf({ opened: 'Milk', now: 'Milk', mine: 'Tea' })).toBe('write')
  expect(endOf({ opened: 'Milk', now: 'Of Ben', mine: 'Of Ann' })).toBe('ask')
  // Whoever only looked must not bring back the old words.
  expect(endOf({ opened: 'Milk', now: 'Of Ben', mine: 'Milk' })).toBe('nothing')
  expect(endOf({ opened: 'Milk', now: 'Tea', mine: 'Tea' })).toBe('nothing')
  expect(askToReplace('Of Ben')).toContain('“Of Ben”')
  expect(askToReplace('')).toContain('emptied')
})

test('words outlive the note that somebody else deleted', () => {
  expect(endOf({ opened: 'Milk', now: undefined, mine: 'Precious' })).toBe('ask')
  expect(askToReplace(undefined)).toContain('new note')
  // They know now, and still want to keep them.
  expect(endOf({ opened: undefined, now: undefined, mine: 'Precious' })).toBe('write')
  // It came back in the meantime.
  expect(endOf({ opened: undefined, now: 'Milk', mine: 'Precious' })).toBe('ask')
  expect(endOf({ opened: 'Milk', now: undefined, mine: 'Milk' })).toBe('nothing')
})
