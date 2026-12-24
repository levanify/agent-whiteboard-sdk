import { expect, test } from 'vitest'
import { wordsWritten } from './cells-lost.ts'

test('a change of cells that is taken back tells what was written in them', () => {
  const columns = [{ id: 'c_1' }, { id: 'c_2' }],
    table = (...cells: readonly unknown[]) => ({ columns, rows: [{ id: 'r_1', cells }] }),
    lost = (before: unknown, after: unknown) => wordsWritten([{ recorded: { kind: 'matrix', before, after } }])
  expect(lost(table('East', 12), table('West', 12))).toBe('West')
  expect(lost(table('East', null), table('East', { formula: '=SUM({c_1 r_1}:{c_2 r_1})' }))).toBe('=SUM(A1:B1)')
  expect(lost(table('East', 12), table(null, 12))).toBeUndefined()
  expect(lost({ x: 1 }, { x: 2 })).toBeUndefined()
  expect(wordsWritten([{}])).toBeUndefined()
})

test('a label, a branch and a task that are taken back tell what they said, and a move says nothing', () => {
  const lost = (kind: string, before: unknown, after: unknown) => wordsWritten([{ recorded: { kind, before, after } }]),
    paint = { id: 'n_1', parent: null, label: 'Paint' }
  expect(lost('label', 'Plan', 'Plan for May')).toBe('Plan for May')
  expect(lost('branches', [paint], [{ ...paint, label: 'Paint green' }])).toBe('Paint green')
  expect(lost('branches', null, [paint])).toBe('Paint')
  expect(lost('branches', [paint], [{ ...paint, parent: 'n_2' }])).toBeUndefined()
  expect(lost('branches', [paint], null)).toBeUndefined()
  expect(lost('calendar', { tasks: [paint] }, { tasks: [paint, { ...paint, id: 'r_2', label: 'Dry' }] })).toBe('Dry')
})
