import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, interact, routes, scene, viewport } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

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

test('publishes once to a local library and instantiates isolated searchable templates', () => {
  expect(boards.library).toBeTypeOf('function')
  const library = boards.library(),
    other = boards.library()
  const session = example(),
    bytes = value(session.save())
  const entry = { key: 'plan', title: 'Project plan', tags: ['Team'] }
  value(library.publish(entry, bytes))
  value(library.publish(entry, bytes))
  bytes.fill(0)
  expect(library.search('TEAM')).toEqual([entry])
  expect(other.search('team')).toEqual([])
  const copy = value(library.instantiate('plan', 'Review', host(10)))
  expect(scene(copy.reader)).toHaveLength(3)
  value(session.edit([{ edit: 'renameFrame', id: 'b_1', label: 'Changed' }]))
  expect(library.publish(entry, value(session.save()))).toMatchObject({ refused: 'changed_since' })
})

test('selects by sibling stack before and after reordering nested frames', () => {
  expect(board.listed('stackFrame')?.role).toBe('editor')
  const session = example()
  value(session.edit([{ edit: 'moveFrame', id: 'b_2', x: 0, y: 0 }]))
  const camera = value(viewport({ center: { x: 0, y: 0 }, zoom: 1, width: 100, height: 100 }))
  const editor = interact(session, camera, 'local')
  const hit = () => value(editor.drag({ space: 'pixel', x: 60, y: 60 })).id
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
