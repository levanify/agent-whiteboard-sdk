import { expect, test } from 'vitest'
import { sheet } from '../../edits/tables/sheet.testing.ts'
import { triedFormula } from '../../index.ts'

test('a formula shows its result while it is written, and the table stays as it is', () => {
  const { table: read, seen } = sheet([[2, 3, null]]),
    table = read()
  const at = { row: 'r_1', column: 'c_C' }
  expect(triedFormula(table, at, '=A1*B1')).toEqual({ value: 6 })
  expect(triedFormula(table, at, '=A1/0')).toHaveProperty('fault')
  expect(triedFormula(table, at, 'only words')).toBeUndefined()
  expect(triedFormula(table, { ...at, column: 'c_gone' }, '=A1')).toBeUndefined()
  expect(seen()).toEqual([[2, 3, null]])
})
