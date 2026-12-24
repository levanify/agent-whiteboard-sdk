import { expect, test } from 'vitest'
import { boards, scene, type BoardEdit } from '../index.ts'

const distant = {
  edit: 'addFrame',
  x: 1e12,
  y: -1e12,
  width: 100,
  height: 60,
  clip: false,
  label: 'Root',
} satisfies BoardEdit
const attach = { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' } satisfies BoardEdit
function fixture(x: number, y: number) {
  let next = 0
  const session = boards.create('Offsets', {
    context: () => ({
      now: '2026-12-01T00:00:00Z',
      author: 'u_1',
      ids: { next: () => String(++next) },
      linked: () => undefined,
      upload: () => undefined,
    }),
  })
  expect(session.edit([distant, { ...distant, x, y, label: 'Detail' }])).toMatchObject({ revision: 1 })
  return session
}

test('refuses an attachment that would erase a world coordinate', () => {
  const file = fixture(0.000001, 20)
  const saved = file.save()
  expect(file.edit([attach])).toHaveProperty('refused', 'invalid')
  expect(file.revision).toBe(1)
  expect(file.save()).toEqual(saved)
  expect(file.undo()).toMatchObject({ revision: 2 })
  expect(scene(file.reader)).toEqual([])
  file.dispose()
})

test('moves to a representable offset and refuses silent vertical drift', () => {
  const file = fixture(10, 20)
  expect(file.edit([attach])).toMatchObject({ revision: 2 })
  const saved = file.save()
  const move = { edit: 'moveFrame', id: 'b_2', x: 10, y: 0.000001 } satisfies BoardEdit
  expect(file.edit([move])).toHaveProperty('refused', 'invalid')
  expect(file.revision).toBe(2)
  expect(file.save()).toEqual(saved)
  expect(file.edit([{ ...move, y: 1 / 8192 }])).toMatchObject({ revision: 3 })
  expect(scene(file.reader).at(-1)).toMatchObject({ parent: 'b_1', x: 10, y: 1 / 8192 })
  expect(file.undo()).toMatchObject({ revision: 4 })
  expect(file.save()).toEqual(saved)
  file.dispose()
})

test('retains subpixel local offsets when assigning the same parent again', () => {
  const file = fixture(0.000001, 0)
  expect(file.edit([{ edit: 'moveFrame', id: 'b_1', x: 0, y: 0 }, attach])).toMatchObject({ revision: 2 })
  expect(file.edit([{ edit: 'moveFrame', id: 'b_1', x: 1e12, y: 0 }])).toMatchObject({ revision: 3 })
  const saved = file.save()
  expect(file.edit([attach])).toMatchObject({ revision: 4 })
  expect(file.save()).toEqual(saved)
  file.dispose()
})
