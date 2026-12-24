import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, routes, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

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
const lane = { edit: 'addFrame', x: 20, y: 10, width: 150, height: 80, clip: true, label: 'Plan' } satisfies BoardEdit
const resize = {
  edit: 'resizeLane',
  lanes: ['b_1', 'b_2'],
  index: 0,
  axis: 'y',
  size: 100,
  minimum: 32,
} satisfies BoardEdit
function sample() {
  expect(board.listed('resizeLane')?.role).toBe('editor')
  const session = boards.create('Lanes', host())
  value(
    session.edit([
      lane,
      { ...lane, y: 90 },
      { ...lane, x: 30, y: 100, width: 50, height: 30 },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_2' },
      { ...lane, x: 300, y: 10 },
      { edit: 'connectFrames', from: { id: 'b_1', side: 'right' }, to: { id: 'b_4', side: 'left' }, label: 'Move' },
    ]),
  )
  return session
}

test('moves the divider and contents together and reroutes an attached arrow on redo', () => {
  const session = sample()
  const original = session.save()
  expect(value(routes(session.reader)).at(0)?.points.at(0)).toEqual({ x: 170, y: 50 })
  value(session.edit([resize]))
  expect(scene(session.reader).slice(0, 3)).toMatchObject([
    { id: 'b_1', y: 10, height: 100 },
    { id: 'b_2', y: 110, height: 60 },
    { id: 'b_3', y: 120, parent: 'b_2' },
  ])
  const reopened = value(boards.open(value(session.save()), host()))
  expect(scene(reopened.reader)).toEqual(scene(session.reader))
  value(session.undo())
  expect(session.save()).toEqual(original)
  value(session.redo())
  expect(value(routes(session.reader)).at(0)?.points.at(0)).toEqual({ x: 170, y: 60 })
})

test('rejects a clipped member, undersized lane, invalid divider and locked sibling', () => {
  const session = sample()
  const before = session.save()
  for (const edit of [
    { ...resize, size: 121 },
    { ...resize, size: 31 },
    { ...resize, index: 1 },
    { ...resize, lanes: ['b_1', 'b_1'] },
    { ...resize, lanes: ['b_1', 'b_4'] },
  ]) {
    expect(session.edit([edit])).toMatchObject({ refused: 'invalid' })
  }
  expect(session.edit([{ edit: 'lockFrame', id: 'b_2', locked: true }, resize])).toMatchObject({ refused: 'locked' })
  expect(session.save()).toEqual(before)
})

test('saves horizontal lane dimensions and keeps outer edges fixed', () => {
  const session = sample()
  value(
    session.edit([
      { edit: 'moveFrame', id: 'b_4', x: 170, y: 10 },
      { ...resize, axis: 'x', lanes: ['b_1', 'b_4'], size: 220 },
    ]),
  )
  const reopened = value(boards.open(value(session.save()), host()))
  expect(scene(reopened.reader).filter((item) => item.y === 10)).toMatchObject([
    { x: 20, width: 220 },
    { x: 240, width: 80 },
  ])
})
