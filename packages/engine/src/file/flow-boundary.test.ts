import { expect, test } from 'vitest'
import { boards } from '../index.ts'

test('rejects steps and arrows without words between their signs before requesting IDs', () => {
  let next = 0
  const session = boards.create('Flow', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  })
  const before = session.save()
  for (const source of ['flowchart TB; A -->|| B', 'flowchart TD; A -->|  | B', 'graph LR; A[   ] --> B']) {
    expect(session.edit([{ edit: 'importFlow', source, x: 0, y: 0 }])).toMatchObject({ refused: 'invalid' })
    expect(session.save()).toEqual(before)
    expect(next).toBe(0)
  }
  expect(
    session.edit([{ edit: 'importFlow', source: 'graph LR;\r\nA -->|yes| B; ;\n', x: 0, y: 0 }]),
  ).not.toHaveProperty('refused')
  expect(next).toBe(3)
})
