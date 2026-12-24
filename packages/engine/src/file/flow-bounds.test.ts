import { expect, test } from 'vitest'
import { boards, scene } from '../index.ts'

test('refuses unrepresentable flow placement and oversized labels before allocating object IDs', () => {
  let allocated = 0
  const session = boards.create('Bounds', {
    context: () => ({
      ids: { next: () => String(++allocated) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  })
  const badLabel = 'a'.repeat(32768)
  expect(
    session.edit([{ edit: 'importFlow', source: 'graph LR; A --> B', x: 17_592_186_044_415, y: 0 }]),
  ).toMatchObject({ refused: 'invalid' })
  for (const source of ['graph LR; A[' + badLabel + ']', 'graph LR; A -->|' + badLabel + '| B']) {
    expect(session.edit([{ edit: 'importFlow', source, x: 0, y: 0 }])).toMatchObject({ refused: 'invalid' })
  }
  expect(session.revision).toBe(0)
  expect(allocated).toBe(0)
  expect(session.edit([{ edit: 'importFlow', source: 'graph LR; A', x: 0, y: 0 }])).toMatchObject({ revision: 1 })
  expect(scene(session.reader)).toMatchObject([{ id: 'b_1', label: 'A' }])
})
