import { expect, test } from 'vitest'
import { type BoardEdit, boards, deletionOf, isRefusal, type Refusal, scene } from '../../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample() {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const box = { edit: 'addFrame', label: 'Box', x: 0, y: 0, width: 200, height: 100, clip: true } satisfies BoardEdit
  value(session.edit([box, { ...box, x: 20, width: 50 }, { ...box, x: 500 }]))
  value(
    session.edit([
      { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' },
      { edit: 'connectFrames', from: { id: 'b_2', side: 'right' }, to: { id: 'b_3', side: 'left' }, label: '' },
      { edit: 'addComment', at: 'b_2', text: 'Why?' },
    ]),
  )
  return session
}

test('a frame goes with everything in it, in one step that undo brings back', () => {
  const session = sample()
  expect(session.edit([{ edit: 'deleteFrame', id: 'b_1' }])).toMatchObject({ refused: 'invalid' })
  if (session.reader === undefined) throw new Error('Closed')
  value(session.edit([...deletionOf(session.reader, 'b_1')]))
  expect([...(session.reader?.frames.keys() ?? [])]).toEqual(['b_3'])
  expect(session.reader?.edges.size).toBe(0)
  value(session.undo())
  expect(session.reader?.edges.size).toBe(1)
  expect(new Set(session.reader?.frames.keys())).toEqual(new Set(['b_1', 'b_2', 'b_3']))
  expect(session.reader?.margin.comments).toHaveLength(1)
  expect(scene(session.reader).map((frame) => frame.id)).toEqual(['b_1', 'b_2', 'b_3'])
})

test('a plain frame takes any size, and a locked one keeps its size', () => {
  const session = sample()
  value(session.edit([{ edit: 'resizeFrame', id: 'b_3', width: 90, height: 300 }]))
  expect([...(session.reader?.frames.values() ?? [])][2]).toMatchObject({ width: 90, height: 300 })
  value(session.edit([{ edit: 'lockFrame', id: 'b_3', locked: true }]))
  expect(session.edit([{ edit: 'resizeFrame', id: 'b_3', width: 1, height: 1 }])).toMatchObject({ refused: 'locked' })
})
