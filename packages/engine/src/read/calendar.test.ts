import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, type CalendarInput } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import type { Role } from '../kernel/define/role.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let id = 0
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
const box = { edit: 'addFrame', label: 'Plan', x: 10, y: 20, width: 500, height: 300, clip: true } satisfies BoardEdit
const tasks = [
  { id: 'r_3', label: 'Ship', start: '2024-03-03', end: '2024-03-03', lane: 1 },
  { id: 'r_2', label: 'Test', start: '2024-03-01', end: '2024-03-02', lane: 2 },
  { id: 'r_1', label: 'Build', start: '2024-02-27', end: '2024-02-28', lane: 0 },
]
const links = [
  { from: 'r_2', to: 'r_3', lag: 0 },
  { from: 'r_1', to: 'r_2', lag: 1 },
]
const local = { kind: 'standalone', tasks, links } satisfies CalendarInput
function example(calendar: CalendarInput) {
  expect(board.listed('setCalendar')?.role).toBe('editor')
  const session = boards.create('Timeline', host())
  value(session.edit([box, { edit: 'setCalendar', id: 'b_1', calendar }]))
  return session
}

test('reflows standalone successors across leap day in one reversible board revision', () => {
  const session = example(local)
  const before = session.save()
  const view = boards.schedule(session, 'b_1', () => 'editor')
  expect(view.window('2024-02-28', '2024-03-02')).toEqual([
    { id: 'r_1', lane: 0, offset: 0, days: 1, label: 'Build' },
    { id: 'r_2', lane: 2, offset: 2, days: 2, label: 'Test' },
  ])
  expect(view.resize(1, 'r_1', '2024-02-27', '2024-03-01')).toMatchObject({ revision: 2 })
  const after = value(session.save())
  const copy = value(boards.open(after, host()))
  expect(boards.schedule(copy, 'b_1', () => 'viewer').window('2024-03-01', '2024-03-05')).toMatchObject([
    { id: 'r_1', offset: 0, days: 1 },
    { id: 'r_2', offset: 2, days: 2 },
    { id: 'r_3', offset: 4, days: 1 },
  ])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
})

test('rechecks board authority, ancestor locks, visibility and current revision', () => {
  const session = example(local)
  let role: Role = 'viewer'
  const view = boards.schedule(session, 'b_1', () => role)
  const resize = () => view.resize(session.revision, 'r_1', '2024-02-28', '2024-03-03')
  expect(resize()).toMatchObject({ refused: 'not_allowed' })
  role = 'editor'
  value(
    session.edit([
      box,
      { edit: 'reparentFrame', id: 'b_1', parent: 'b_2' },
      { edit: 'lockFrame', id: 'b_2', locked: true },
    ]),
  )
  expect(resize()).toMatchObject({ refused: 'locked' })
  value(session.undo())
  expect(view.resize(1, 'r_1', '2024-02-28', '2024-03-03')).toMatchObject({ refused: 'changed_since' })
  value(session.edit([{ edit: 'hideFrame', id: 'b_1', hidden: true }]))
  expect(view.window('2024-02-28', '2024-03-01')).toMatchObject({ refused: 'not_allowed' })
})

test('rejects invalid calendar dates, duplicate tasks, dependency cycles and substituted links', () => {
  const session = example(local)
  const bytes = value(session.save())
  const first = tasks.at(0)
  if (first === undefined) throw new Error('Expected tasks')
  for (const calendar of [
    { ...local, tasks: [...tasks, first] },
    { ...local, links: [...links, { from: 'r_3', to: 'r_1', lag: 0 }] },
  ]) {
    expect(session.edit([{ edit: 'setCalendar', id: 'b_1', calendar }])).toMatchObject({ refused: 'invalid' })
  }
  expect(boards.schedule(session, 'b_1', () => 'editor').resize(1, 'r_1', '2024-02-30', '2024-03-10')).toMatchObject({
    refused: 'invalid',
  })
  const invalid = textOfBytes(bytes).replace('"to":"r_3"', '"to":"r_9"')
  expect(boards.open(bytesOfText(invalid), host())).toMatchObject({ refused: 'invalid' })
  expect(session.save()).toEqual(bytes)
})
