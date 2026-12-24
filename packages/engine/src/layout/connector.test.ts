import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, routes } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  }
}

const box = { edit: 'addFrame', x: 0, y: 0, width: 50, height: 40, clip: false, label: 'A' } satisfies BoardEdit
const edge = {
  edit: 'connectFrames',
  from: { id: 'b_1', side: 'right' },
  to: { id: 'b_2', side: 'left' },
  label: 'Review',
} satisfies BoardEdit
function sample() {
  expect(board.listed('connectFrames')?.role).toBe('editor')
  const session = boards.create('Route', host())
  value(session.edit([box, { ...box, x: 250 }, { ...box, x: 110 }, edge]))
  return session
}

test('detours around an obstacle and recomputes the labeled arrow after a move', () => {
  const session = sample()
  const before = value(routes(session.reader))
  const first = before.at(0)
  if (first === undefined) throw new Error('Expected an arrow')
  expect(first.points.at(0)).toEqual({ x: 50, y: 20 })
  expect(first.points.at(-1)).toEqual({ x: 250, y: 20 })
  expect(first.label.text).toBe('Review')
  expect(first.arrow.heads).toHaveLength(1)
  for (const [i, point] of first.points.entries()) {
    const next = first.points[i + 1]
    if (next === undefined) continue
    expect(next.x === point.x || next.y === point.y).toBe(true)
    expect(
      Math.max(next.x, point.x) <= 110 ||
        Math.min(next.x, point.x) >= 160 ||
        Math.max(next.y, point.y) <= 0 ||
        Math.min(next.y, point.y) >= 40,
    ).toBe(true)
  }
  value(session.edit([{ edit: 'moveFrame', id: 'b_2', x: 300, y: 100 }]))
  const after = value(routes(session.reader))
  expect(after.at(0)?.points.at(-1)).toEqual({ x: 300, y: 120 })
  value(session.undo())
  expect(routes(session.reader)).toEqual(before)
  value(session.redo())
  expect(routes(session.reader)).toEqual(after)
})

test('reconnects a saved edge and rejects dangling snapshot references', () => {
  const session = sample()
  const saved = value(session.save())
  const reopened = value(boards.open(saved, host()))
  value(reopened.edit([{ edit: 'reconnectFrames', id: 'e_4', from: edge.from, to: { id: 'b_3', side: 'left' } }]))
  expect(value(routes(reopened.reader)).at(0)?.points.at(-1)).toEqual({ x: 110, y: 20 })
  value(reopened.undo())
  expect(reopened.save()).toEqual(saved)
  const broken = textOfBytes(saved).replace('"to":{"id":"b_2"', '"to":{"id":"b_9"')
  expect(boards.open(bytesOfText(broken), host())).toMatchObject({ refused: 'invalid' })
})

test('rolls back a connector batch for self links, locks and missing targets', () => {
  const session = sample()
  const saved = session.save()
  expect(session.edit([{ ...edge, to: edge.from }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ ...edge, to: { id: 'b_9', side: 'top' } }])).toMatchObject({ refused: 'deleted' })
  expect(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }, edge])).toMatchObject({ refused: 'locked' })
  expect(session.save()).toEqual(saved)
})
