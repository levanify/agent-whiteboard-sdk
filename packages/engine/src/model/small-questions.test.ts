import { expect, test } from 'vitest'
import { sheet } from '../edits/tables/sheet.testing.ts'
import { isDeep, isSingle, nextSlide, plotKind } from '../index.ts'

test('light things show better on deep colours, and dark things on light ones', () => {
  expect(['#000000', '#1f3a5f', '#7a1f1f'].map(isDeep)).toEqual([true, true, true])
  expect(['#ffffff', '#fff3bf', '#9ad1ff'].map(isDeep)).toEqual([false, false, false])
})
test('four kinds of charts draw one series only', () => {
  expect(plotKind.literals.filter(isSingle).sort()).toEqual(['doughnut', 'funnel', 'pie', 'waterfall'])
})
test('slides that are brought in come after those of the board', () => {
  const { reader, edit } = sheet([[1]])
  expect(nextSlide(reader())).toBe(1)
  edit({ edit: 'arrangeSlides', slides: ['b_t'] })
  expect(nextSlide(reader())).toBe(2)
})
