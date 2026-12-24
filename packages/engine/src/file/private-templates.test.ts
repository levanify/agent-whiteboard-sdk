import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { expect, test } from 'vitest'
import { boards, scene, type BoardEdit } from '../index.ts'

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
      linked: () => undefined,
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
const entry = { key: 'release', title: 'Planning', tags: ['Seasonal'] }

test('keeps locks and schedules when duplicating or publishing a board', () => {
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
  const library = boards.library()
  value(library.publish(entry, before))
  const saved = value(library.instantiate(entry.key, 'Public', host(20)))
  const copy = value(boards.duplicate(before, 'Copy', host(30)))
  for (const session of [saved, copy]) {
    const bytes = value(session.save())
    const detached = value(boards.open(bytes, host(40)))
    expect(scene(detached.reader)).toHaveLength(2)
    expect(scene(detached.reader)[0]?.locked).toBe(true)
    expect(new TextDecoder().decode(bytes)).toContain('Local task')
  }
  expect(value(original.save())).toEqual(before)
})

test('keeps one library entry immutable across publication, search and key retries', () => {
  const library = boards.library(),
    bytes = value(boards.create('Plan', host()).save())
  const published = value(library.publish(entry, bytes))
  const [match] = library.search('SEASONAL')
  if (!match) throw Error('Missing entry')
  for (const item of [published, match]) {
    Reflect.set(item, 'title', 'Changed')
    Reflect.set(item.tags, '0', 'Changed')
  }
  expect(library.search('plan')).toEqual([entry])
  expect(library.search('seasonal')).toEqual([entry])
  expect(library.publish(entry, bytes)).toEqual(entry)
  expect(library.publish({ ...entry, tags: ['Other'] }, bytes)).toMatchObject({ refused: 'changed_since' })
})
