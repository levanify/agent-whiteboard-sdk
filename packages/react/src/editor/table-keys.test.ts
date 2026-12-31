import { expect, test } from 'vitest'
import { cellAfter, tableKey } from './table-keys.ts'
import type { Table } from './table-range.ts'

const key = (name: string, held: Partial<Parameters<typeof tableKey>[0]> = {}, isWriting = false) =>
  tableKey({ key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...held }, isWriting)
test('the keys of a chosen cell, and those that are left while somebody writes in it', () => {
  expect(key('Enter')).toEqual({ does: 'write' })
  expect(key('Enter', {}, true)).toEqual({ does: 'keep' })
  expect(key('Enter', { shiftKey: true }, true)).toBeUndefined()
  expect(key('Tab', { shiftKey: true }, true)).toEqual({ does: 'tab', by: -1 })
  expect([key('Escape'), key('Escape', {}, true)]).toEqual([{ does: 'leave' }, { does: 'stop' }])
  for (const name of ['ArrowUp', 'Delete', 'F2']) expect(key(name, {}, true), name).toBeUndefined()
  expect(key('b', { ctrlKey: true }, true)).toBeUndefined()
})
test('commands work with either key and with capital letters', () => {
  expect(key('B', { metaKey: true })).toEqual({ does: 'look', what: 'bold' })
  expect(key('Z', { ctrlKey: true, shiftKey: true })).toEqual({ does: 'redo' })
  expect(key('z', { ctrlKey: true })).toEqual({ does: 'undo' })
  expect(key('F10', { altKey: true })).toEqual({ does: 'tools' })
  expect(key('ArrowLeft', { shiftKey: true })).toEqual({ does: 'go', down: 0, right: -1 })
  // Letters are for the field.
  expect([key('b'), key('z'), key('a')]).toEqual([undefined, undefined, undefined])
})
test('Tab passes over what a merged cell covers', () => {
  const table = {
    columns: [{ id: 'c_1' }, { id: 'c_2' }],
    rows: [
      { id: 'r_1', cells: ['x', null] },
      { id: 'r_2', cells: [1, 2] },
    ],
    merges: [{ row: 'r_1', column: 'c_1', toRow: 'r_1', toColumn: 'c_2' }],
  } as unknown as Table
  const from = (at: number, by: 1 | -1) => cellAfter(table, { at, by, above: 0, rows: 2 })
  expect([from(0, 1), from(2, -1), from(3, 1), from(0, -1)]).toEqual([2, 0, 4, -1])
})
