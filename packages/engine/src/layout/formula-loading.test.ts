import { expect, test } from 'vitest'
import { areFormulasLoaded, formulaProblem, loadFormulas } from '../index.ts'

test('what sets formulas comes only when it is asked for, and then finds what is wrong with one', async () => {
  expect(areFormulasLoaded()).toBe(false)
  expect(formulaProblem('\\frac{1}{')).toBeUndefined()
  await loadFormulas()
  expect(areFormulasLoaded()).toBe(true)
  expect(formulaProblem('\\frac{1}{')).toBeTypeOf('string')
  expect(formulaProblem('\\frac{1}{2}')).toBeUndefined()
})
