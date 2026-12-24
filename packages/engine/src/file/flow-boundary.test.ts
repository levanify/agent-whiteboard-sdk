import { expect, test } from 'vitest'
import { boards } from '../index.ts'

test('rejects empty flow statements and empty or markup link labels before requesting IDs', () => {
  let next = 0
  const session = boards.create('Flow', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      linked: () => undefined,
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  })
  const before = session.save()
  for (const source of [
    'graph LR; A; ; B',
    'flowchart TB; A -->|| B',
    'flowchart TD; A -->|  | B',
    'graph LR; A -->|<b>hi</b>| B',
    'graph LR; A[   ] --> B',
  ]) {
    expect(session.edit([{ edit: 'importFlow', source, x: 0, y: 0 }])).toMatchObject({ refused: 'invalid' })
    expect(session.save()).toEqual(before)
    expect(next).toBe(0)
  }
  expect(session.edit([{ edit: 'importFlow', source: 'graph LR;\r\nA -->|yes| B;\n', x: 0, y: 0 }])).not.toHaveProperty(
    'refused',
  )
  expect(next).toBe(3)
})
