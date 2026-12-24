import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { firstStyle } from '../model/style.ts'
import { labelMarks } from './label.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
const drawn = (preset: 'diamond' | 'rect' | 'ellipse' | 'code', label: string, width: number, more = {}) =>
  labelMarks(
    { label, width, height: 100, style: { ...firstStyle(preset), ...more } } as Parameters<typeof labelMarks>[0],
    fonts,
  ).marks.map(({ text, at }) => ({ text, size: Number(at['font-size']) }))

test('a long word uses the edges of its shape and then smaller letters before it is broken', () => {
  expect(drawn('diamond', 'Approved', 140)).toEqual([{ text: 'Approved', size: 14 }])
  // The room between the words and the edge is used first.
  expect(drawn('rect', 'Administration', 100)).toEqual([{ text: 'Administration', size: 14 }])
  const [only, more] = drawn('diamond', 'Approved', 100)
  expect(more).toBeUndefined()
  expect(only?.text).toBe('Approved')
  expect(only?.size).toBeLessThan(14)
  expect(only?.size).toBeGreaterThan(8)
  expect(drawn('diamond', 'Is it approved', 100).map(({ text }) => text)).toContain('approved')
})
test('all of a label has one size, and letters never get tiny: what is longer still is broken', () => {
  const sizes = drawn('ellipse', 'Our administration', 100).map(({ size }) => size)
  expect(new Set(sizes).size).toBe(1)
  const address = drawn('rect', 'https://example.com/a-very-long-address/that/nobody/can/read', 100)
  expect(address.length).toBeGreaterThan(2)
  expect(address[0]?.size).toBe(14)
  expect(drawn('rect', 'A'.repeat(40), 100)[0]?.size).toBe(14)
})
test('short words, words that may be broken anywhere, and code stay as large as they were', () => {
  expect(drawn('rect', 'Plan the work for next week', 100).every(({ size }) => size === 14)).toBe(true)
  expect(drawn('diamond', '全部都可以在任何地方断开的一句话', 100).every(({ size }) => size === 14)).toBe(true)
  expect(drawn('code', 'administrationOfEverything', 100).every(({ size }) => size === 13)).toBe(true)
})
