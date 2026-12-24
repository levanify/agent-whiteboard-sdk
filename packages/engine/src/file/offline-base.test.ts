import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { type Context } from '../kernel/define/edit.ts'
import { expect, test } from 'vitest'
import { board, boards, type BoardEdit } from '../index.ts'

function value<T>(input: T | Refusal) {
  if (isRefusal(input)) throw new Error(input.message)
  return input
}

test('keeps independent requests on the current base while dependent requests retain the earlier revision', () => {
  let next = 0
  const context = (): Context => ({ ids: { next: () => String(++next) }, author: 'u_1', now: '2026-01-01T00:00:00Z', linked: () => undefined, upload: () => undefined })
  const access = () => ({ artifact: 'a_1', subject: 'u_1', role: 'editor' })
  const initial = board.empty('Private')
  const add = { edit: 'addFrame', label: 'Plan', x: 0, y: 0, width: 300, height: 200, clip: true } satisfies BoardEdit
  const local = value(boards.offline(initial, 3, { context }, access))
  value(local.edit('q_A', [add]))
  expect(local.reload(initial, 5, [])).toEqual([])
  const resumed = value(boards.resume(value(local.checkpoint()), { context }, access))
  for (const session of [local, resumed]) {
    expect(session.edit('q_B', [{ edit: 'renameFrame', id: 'b_1', label: 'Note' }])).toMatchObject({ base: 3 })
    expect(session.edit('q_C', [add])).toMatchObject({ base: 5 })
    expect(session.edit('q_D', [{ edit: 'renameFrame', id: 'b_1', label: 'Updated' }])).toMatchObject({ base: 3 })
  }
})
