import { expect, test } from 'vitest'
import { type BoardEdit, boards, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw Error(result.message)
  return result
}
function host(start = 0) {
  let id = start
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
const frame = {
  edit: 'addFrame',
  label: 'Roadmap',
  x: 10,
  y: 20,
  width: 300,
  height: 200,
  clip: true,
} satisfies BoardEdit

test('keeps locks and schedules when duplicating a board', () => {
  const original = boards.create('Private', host())
  value(
    original.edit([
      frame,
      frame,
      {
        edit: 'setCalendar',
        id: 'b_2',
        calendar: {
          kind: 'standalone',
          tasks: [{ id: 'r_1', label: 'Local task', start: '2026-07-01', end: '2026-07-02', lane: 0 }],
          links: [],
        },
      },
      { edit: 'lockFrame', id: 'b_1', locked: true },
    ]),
  )
  const before = value(original.save())
  const copy = value(boards.duplicate(before, 'Copy', host(30)))
  const bytes = value(copy.save())
  const detached = value(boards.open(bytes, host(40)))
  expect(scene(detached.reader)).toHaveLength(2)
  expect(scene(detached.reader)[0]?.locked).toBe(true)
  expect(new TextDecoder().decode(bytes)).toContain('Local task')
  expect(value(original.save())).toEqual(before)
})
