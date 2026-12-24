import { expect, test } from 'vitest'
import { cellOf, copiedCells, pastedCells } from './cells.ts'

test('only what is clearly a number becomes one', () => {
  expect(['12', '-3.5', '1e3', '1,234,567.5', '0'].map(cellOf)).toEqual([12, -3.5, 1000, 1234567.5, 0])
  expect(['007', '1,5', '12,34', '12 kg', '2026-07-01', '1234567890123456'].map(cellOf)).toEqual([
    '007',
    '1,5',
    '12,34',
    '12 kg',
    '2026-07-01',
    '1234567890123456',
  ])
  expect(cellOf('  ')).toBeNull()
})

test('a range from a spreadsheet keeps its empty cells, quotes and line breaks', () => {
  expect(pastedCells('City\tOrders\r\nEast\t12\r\n\t\r\n')).toEqual([
    ['City', 'Orders'],
    ['East', 12],
    [null, null],
  ])
  expect(pastedCells('"two\nlines"\t"say ""hi"""\nx\t')).toEqual([
    ['two\nlines', 'say "hi"'],
    ['x', null],
  ])
  expect(pastedCells('one')).toEqual([['one']])
  expect(pastedCells('6" pipe\t5')).toEqual([['6" pipe', 5]])
})

test('what is copied can be pasted', () => {
  const cells = [
    ['two\nlines', 3, null],
    ['"quoted"', 'a\tb', -1.5],
  ]
  expect(pastedCells(copiedCells(cells))).toEqual(cells)
})
