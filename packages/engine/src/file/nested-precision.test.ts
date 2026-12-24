import { expect, test } from 'vitest'
import { boards } from '../index.ts'

test('aborts a move that would make a descendant unrepresentable after reopening', () => {
  let next = 0
  const session = boards.create('Scale', {
    context: () => ({
      now: '2026-12-01T00:00:00Z',
      author: 'u_1',
      ids: { next: () => String(++next) },
      upload: () => undefined,
    }),
  })
  const root = {
    edit: 'addFrame',
    x: 0,
    y: 0,
    width: 100,
    height: 60,
    clip: true,
    label: 'Root',
  } satisfies import('../index.ts').BoardEdit
  expect(
    session.edit([root, { ...root, width: 0.000001 }, { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' }]),
  ).toMatchObject({ revision: 1 })
  const saved = session.save()
  expect(session.edit([{ edit: 'moveFrame', id: 'b_1', x: 1e12, y: 0 }])).toMatchObject({ refused: 'invalid' })
  expect(session.save()).toEqual(saved)
})
