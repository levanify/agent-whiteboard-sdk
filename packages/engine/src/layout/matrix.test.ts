import { expect, test } from 'vitest'
import { type BoardEdit, board, boards } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  }
}
const grid = {
  edit: 'setBoardTable',
  id: 'b_1',
  columns: [
    { id: 'c_A', label: 'City', width: 80 },
    { id: 'c_B', label: 'Orders', width: 110 },
    { id: 'c_C', label: 'Notes', width: 70 },
  ],
  rows: [
    { id: 'r_A', height: 35, cells: ['East', 12, ''] },
    { id: 'r_B', height: 25, cells: ['West', 20, null] },
  ],
} satisfies BoardEdit
const patch = { edit: 'setBoardCell', id: 'b_1', row: 'r_A', column: 'c_B', value: 0 } satisfies BoardEdit
const plot = { edit: 'plotBoardTable', id: 'b_1', kind: 'column', labels: 'c_A', values: 'c_B' } satisfies BoardEdit
const first = { row: 'r_A', column: 'c_B' },
  last = { row: 'r_B', column: 'c_C' }
function sample() {
  expect(board.listed('setBoardTable')?.role).toBe('editor')
  const session = boards.create('Data', host())
  value(
    session.edit([{ edit: 'addFrame', label: 'Deliveries', x: 100, y: 20, width: 500, height: 300, clip: true }, grid]),
  )
  return session
}

test('edits a native cell and resizes one row in world units with one undo', () => {
  const session = sample()
  const before = session.save()
  value(session.edit([patch, { edit: 'resizeBoardRow', id: 'b_1', row: 'r_A', height: 48 }]))
  const range = value(boards.range(session.reader, 'b_1', first, last))
  expect(range).toMatchObject([
    [
      { x: 180, y: 48, width: 110, height: 48, value: 0 },
      { x: 290, value: '' },
    ],
    [
      { x: 180, y: 96, height: 25, value: 20 },
      { x: 290, value: null },
    ],
  ])
  const bytes = value(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(bytes)
  expect(boards.range(value(boards.open(bytes, host())).reader, 'b_1', first, last)).toEqual(range)
})

test('rejects incomplete rows, duplicate keys, stale corners and locked edits', () => {
  const session = sample()
  const before = session.save()
  expect(session.edit([patch, { ...grid, rows: [{ id: 'r_X', height: 2, cells: ['short'] }] }])).toMatchObject({
    refused: 'invalid',
  })
  expect(session.edit([{ ...grid, rows: [...grid.rows, ...grid.rows] }])).toMatchObject({ refused: 'invalid' })
  expect(boards.range(session.reader, 'b_1', first, { ...last, row: 'r_X' })).toMatchObject({ refused: 'deleted' })
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }]))
  expect(session.edit([patch])).toMatchObject({ refused: 'locked' })
})

test('refuses to plot columns without numbers, and keeps text that is written in a plotted column', () => {
  const session = sample()
  expect(session.edit([{ ...plot, values: 'c_A' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ ...plot, values: 'c_C' }])).toMatchObject({ refused: 'invalid' })
  value(session.edit([plot]))
  value(session.edit([{ ...patch, value: 'not a number' }]))
  expect(session.reader?.frames.values().next().value?.matrix?.rows[0]?.cells).toEqual(['East', 'not a number', ''])
})
