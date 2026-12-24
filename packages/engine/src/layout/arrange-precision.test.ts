import { expect, test } from 'vitest'
import { boards, scene, type BoardEdit } from '../index.ts'

test('refuses aligning to a world edge lost at the selected group’s parent offset', () => {
  let next = 0
  const file = boards.create('Offsets', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  })
  const item = { edit: 'addFrame', x: 1e12, y: 0, width: 20, height: 20, clip: false, label: 'Box' } satisfies BoardEdit
  expect(
    file.edit([
      item,
      { ...item, x: 0 },
      { ...item, x: 0.000001, y: 30 },
      { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' },
    ]),
  ).toMatchObject({ revision: 1 })
  const before = file.save()
  const align = { edit: 'arrangeFrames', axis: 'x', mode: 'end', ids: ['b_2', 'b_3'] } satisfies BoardEdit
  expect(file.edit([align])).toHaveProperty('refused', 'invalid')
  expect(file.save()).toEqual(before)
  expect(file.edit([{ edit: 'moveFrame', id: 'b_3', x: 1 / 8192, y: 30 }, align])).toMatchObject({ revision: 2 })
  expect(scene(file.reader).map((o) => o.x)).toEqual([1e12, 1 / 8192, 1 / 8192])
  expect(file.undo()).toMatchObject({ revision: 3 })
  expect(file.save()).toEqual(before)
  file.dispose()
})
