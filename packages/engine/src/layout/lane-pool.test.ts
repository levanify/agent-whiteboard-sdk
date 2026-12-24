import { expect, test } from 'vitest'
import { boards, scene, type BoardEdit } from '../index.ts'

const lane = { edit: 'addFrame', label: 'First', clip: true, x: 0, y: 0, width: 100, height: 120 } satisfies BoardEdit
const resize = {
  edit: 'resizeLane',
  lanes: ['b_1', 'b_2', 'b_3'],
  axis: 'x',
  index: 0,
  size: 110,
  minimum: 40,
} satisfies BoardEdit
function pool() {
  let next = 0
  const file = boards.create('Pool', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  })
  expect(
    file.edit([
      lane,
      { ...lane, x: 100, label: 'Second' },
      { ...lane, x: 200, label: 'Third' },
      { ...lane, x: 400, label: 'Gap' },
    ]),
  ).toMatchObject({ revision: 1 })
  return file
}

test('refuses a missing lane beyond the selected pair before changing any divider', () => {
  const file = pool()
  const before = file.save()
  expect(file.edit([{ ...resize, lanes: ['b_1', 'b_2', 'b_absent'] }])).toHaveProperty('refused', 'deleted')
  expect(file.save()).toEqual(before)
  expect(file.revision).toBe(1)
  file.dispose()
})

test('rejects gaps and unrelated siblings on either side of a Board divider', () => {
  const file = pool()
  const before = file.save()
  expect(file.edit([{ ...resize, lanes: ['b_1', 'b_2', 'b_4'] }])).toHaveProperty('refused', 'invalid')
  expect(file.edit([{ ...resize, index: 1, lanes: ['b_4', 'b_2', 'b_3'] }])).toHaveProperty('refused', 'invalid')
  expect(file.edit([{ edit: 'reparentFrame', id: 'b_3', parent: 'b_4' }, resize])).toHaveProperty('refused', 'invalid')
  expect(file.save()).toEqual(before)
  expect(file.edit([{ ...resize, index: 1 }])).toMatchObject({ revision: 2 })
  expect(scene(file.reader).map((row) => [row.x, row.width])).toEqual([
    [0, 100],
    [100, 110],
    [210, 90],
    [400, 100],
  ])
  expect(file.undo()).toMatchObject({ revision: 3 })
  expect(file.save()).toEqual(before)
  file.dispose()
})
