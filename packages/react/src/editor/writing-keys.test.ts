import { expect, test } from 'vitest'
import { writingKey } from './keys.ts'

const key = (name: string, held: Partial<Record<'shiftKey' | 'ctrlKey' | 'metaKey', boolean>> = {}) => ({
  key: name,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...held,
})

test('Escape keeps what was written on the board, as Enter does', () => {
  expect(writingKey(key('Escape'))).toBe('keep')
  expect(writingKey(key('Enter'))).toBe('keep')
  expect(writingKey(key('Escape'), { isCode: true, touches: true })).toBe('keep')
})

test('Shift and Enter start a line, and so does Enter by touch and in code', () => {
  expect(writingKey(key('Enter', { shiftKey: true }))).toBe('line')
  expect(writingKey(key('Enter'), { isCode: false, touches: true })).toBe('line')
  expect(writingKey(key('Enter'), { isCode: true, touches: false })).toBe('line')
  expect(writingKey(key('Enter', { metaKey: true }), { isCode: true, touches: false })).toBe('keep')
})

test('Tab writes a tab in code only, and letters are left to the field', () => {
  expect(writingKey(key('Tab'), { isCode: true, touches: false })).toBe('tab')
  expect(writingKey(key('Tab', { shiftKey: true }), { isCode: true, touches: false })).toBeUndefined()
  expect(writingKey(key('Tab'))).toBeUndefined()
  expect(writingKey(key('a'))).toBeUndefined()
})
