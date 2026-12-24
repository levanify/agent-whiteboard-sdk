import { boards, scene, type BoardEdit } from '../index.ts'
import { expect, test } from 'vitest'

test('refuses stacking a Board group relative to a locked sibling without disturbing its subtree', () => {
  let next = 0
  const file = boards.create('Layers', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  })
  const box = { edit: 'addFrame', label: 'First', x: 0, y: 0, width: 40, height: 40, clip: true } satisfies BoardEdit
  expect(
    file.edit([
      box,
      { ...box, label: 'Second' },
      { ...box, label: 'Child' },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_2' },
      { edit: 'lockFrame', id: 'b_1', locked: true },
    ]),
  ).toHaveProperty('revision', 1)
  const before = file.save()
  const move = { edit: 'stackFrame', id: 'b_2', relativeTo: 'b_1', position: 'below' } satisfies BoardEdit
  expect(file.edit([move])).toHaveProperty('refused', 'locked')
  expect(file.save()).toEqual(before)
  expect(file.edit([{ edit: 'lockFrame', id: 'b_1', locked: false }, move])).toHaveProperty('revision', 2)
  expect(scene(file.reader).map((row) => row.id)).toEqual(['b_2', 'b_3', 'b_1'])
  expect(file.undo()).toHaveProperty('revision', 3)
  expect(file.save()).toEqual(before)
  file.dispose()
})
