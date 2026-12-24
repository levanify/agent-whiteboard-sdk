import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, routes, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { insideFace } from '../model/face.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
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
const frame = { edit: 'addFrame', x: 0, y: 0, width: 100, height: 60, clip: true, label: 'Left' } satisfies BoardEdit
function example() {
  const session = boards.create('Plan', host())
  value(
    session.edit([
      frame,
      { ...frame, x: 300, label: 'Right' },
      { ...frame, width: 20, height: 20, label: 'Child' },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_1' },
      { edit: 'connectFrames', from: { id: 'b_1', side: 'right' }, to: { id: 'b_2', side: 'left' }, label: 'Next' },
    ]),
  )
  return session
}

test('remaps frame parents and connector identities in a detached editable copy', () => {
  expect(boards.duplicate).toBeTypeOf('function')
  const original = example()
  const saved = value(original.save())
  const copy = value(boards.duplicate(saved, 'New', host(20)))
  expect(copy.reader?.title).toBe('New')
  expect(scene(copy.reader)).toMatchObject([{ id: 'b_21' }, { id: 'b_23', parent: 'b_21' }, { id: 'b_22' }])
  expect(value(routes(copy.reader)).at(0)).toMatchObject({ id: 'e_24', label: { text: 'Next' } })
  const reopened = value(boards.open(value(copy.save()), host(40)))
  value(reopened.edit([{ edit: 'moveFrame', id: 'b_21', x: -50, y: 20 }]))
  expect(scene(reopened.reader).at(1)).toMatchObject({ x: -50, y: 20 })
  expect(original.save()).toEqual(saved)
  expect(boards.duplicate(saved, 'Collision', host())).toMatchObject({ refused: 'invalid' })
})

test('a copy of a board has its loose lines and its bends in the same places', () => {
  const original = example()
  value(
    original.edit([
      { edit: 'connectFrames', from: { id: 'b_2', side: 'right' }, to: { x: 700, y: 400 }, label: 'one end' },
      { edit: 'connectFrames', from: { x: -90, y: 500 }, to: { x: 80, y: 620 }, label: 'no end', line: 'curved' },
      {
        edit: 'connectFrames',
        from: { id: 'b_1', side: 'bottom' },
        to: { id: 'b_2', side: 'bottom' },
        bends: [
          { x: 60, y: 300 },
          { x: 340, y: 250 },
        ],
        label: 'bends',
      },
    ]),
  )
  const copy = value(boards.duplicate(value(original.save()), 'New', host(20)))
  const drawn = (session: typeof original) => value(routes(session.reader)).map(({ id: _id, ...route }) => route)
  expect(drawn(copy)).toEqual(drawn(original))
  const ids = (session: typeof original) => value(routes(session.reader)).map(({ id }) => id)
  expect(ids(copy).filter((id) => ids(original).includes(id))).toEqual([])
  value(boards.open(value(copy.save()), host(40)))
})

test('selects by sibling stack before and after reordering nested frames', () => {
  expect(board.listed('stackFrame')?.role).toBe('editor')
  const session = example()
  value(session.edit([{ edit: 'moveFrame', id: 'b_2', x: 0, y: 0 }]))
  const hit = () => scene(session.reader).findLast((item) => insideFace(item, { x: 10, y: 10 }))?.id
  expect(hit()).toBe('b_2')
  const before = session.save()
  value(session.edit([{ edit: 'stackFrame', id: 'b_2', relativeTo: 'b_1', position: 'below' }]))
  expect(hit()).toBe('b_3')
  value(session.undo())
  expect(session.save()).toEqual(before)
  expect(hit()).toBe('b_2')
  value(session.redo())
  const reopened = value(boards.open(value(session.save()), host(10)))
  expect(scene(reopened.reader).map((item) => item.id)).toEqual(['b_2', 'b_1', 'b_3'])
  expect(session.edit([{ edit: 'stackFrame', id: 'b_2', relativeTo: 'b_3', position: 'above' }])).toMatchObject({
    refused: 'invalid',
  })
})
