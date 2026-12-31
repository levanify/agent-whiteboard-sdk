import { expect, test } from 'vitest'
import { areFormulasLoaded, formulaProblem, formulasOf, loadFormulas } from '../index.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { formula } from '../model/formula.ts'

test('what sets formulas comes only when it is asked for, and then finds what is wrong with one', async () => {
  expect(areFormulasLoaded()).toBe(false)
  expect(formulaProblem('\\frac{1}{')).toBeUndefined()
  await formulasOf([{}])
  expect(areFormulasLoaded()).toBe(false)
  await formulasOf([{}, { formula: mustBe(formula, 'x') }])
  expect(areFormulasLoaded()).toBe(true)
  expect(formulaProblem('\\frac{1}{')).toBeTypeOf('string')
  expect(formulaProblem('\\frac{1}{2}')).toBeUndefined()
})
test('asking for it again gives the same', () => {
  expect(loadFormulas()).toBe(loadFormulas())
})
