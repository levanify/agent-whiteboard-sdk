import { expect, test } from 'vitest'
import { type BoardEdit, boards, deletionOf, isRefusal, type Refusal, scene } from '../../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let id = 0
const host = {
  context: () => ({
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  }),
}
function sample() {
  id = 0
  const session = boards.create('Plan', host)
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

test('deleteFrames takes a lane away with its steps, lines and comments in one edit, and the others close the gap', () => {
  const session = sample()
  value(
    session.edit([
      {
        ...{ edit: 'addSwimlanes', id: 'b_flow', x: 0, y: 900, title: 'Orders' },
        lanes: [
          { id: 'b_a', title: 'Sales' },
          { id: 'b_b', title: 'Stock' },
          { id: 'b_c', title: 'Post' },
        ],
      },
      {
        edit: 'addFrame',
        id: 'b_step',
        parent: 'b_b',
        preset: 'diamond',
        label: 'There?',
        x: 200,
        y: 1120,
        width: 160,
        height: 80,
      },
      { edit: 'addFrame', id: 'b_next', parent: 'b_c', label: 'Send', x: 500, y: 1300, width: 160, height: 80 },
      { edit: 'connectFrames', from: { id: 'b_step' }, to: { id: 'b_next' } },
      { edit: 'addComment', at: 'b_step', text: 'Who?' },
    ]),
  )
  const step = session.reader?.frames.get('b_step' as never)
  expect(step).toMatchObject({ parent: 'b_b', style: { preset: 'diamond' } })
  expect(scene(session.reader).find(({ label }) => label === 'There?')).toMatchObject({ x: 200, y: 1120 })
  expect(session.edit([{ edit: 'deleteFrame', id: 'b_b' }])).toMatchObject({
    message: expect.stringContaining('use deleteFrames'),
  })
  const before = value(session.save()),
    lane = (id: string) => scene(session.reader).find((one) => one.id === id)
  const { y, height } = lane('b_b') ?? expect.fail('No lane')
  value(session.edit([{ edit: 'deleteFrames', ids: ['b_b'] }]))
  expect(session.reader?.frames.has('b_step' as never)).toBe(false)
  expect(session.reader?.edges.size).toBe(1)
  expect(session.reader?.margin.comments).toHaveLength(1)
  expect(lane('b_c')?.y).toBe(y)
  expect(lane('b_flow')?.height).toBe(height * 2)
  const after = value(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
  expect(value(boards.open(after, host)).save()).toEqual(after)
})

test('deleteFrames leaves what is locked or commented on by others, and says so', () => {
  const session = sample()
  expect(session.edit([{ edit: 'deleteFrames', ids: ['b_1', 'b_9'] }])).toMatchObject({ refused: 'deleted' })
  value(session.edit([{ edit: 'lockFrame', id: 'b_2', locked: true }]))
  expect(session.edit([{ edit: 'deleteFrames', ids: ['b_1'] }])).toMatchObject({
    refused: 'locked',
    message: '"Box" (b_2) is locked. Unlock it first',
  })
  value(session.edit([{ edit: 'lockFrame', id: 'b_2', locked: false }]))
  const other = value(boards.open(value(session.save()), { context: () => ({ ...host.context(), author: 'u_2' }) }))
  expect(other.edit([{ edit: 'deleteFrames', ids: ['b_1'] }])).toMatchObject({
    message: expect.stringContaining('Somebody else has commented on "Box" (b_2)'),
  })
})

test('a new frame can be put in another one, and says what is wrong with the place', () => {
  const session = sample(),
    box = { edit: 'addFrame', label: 'In', x: 530, y: 20, width: 40, height: 40 } as const
  value(session.edit([{ ...box, id: 'b_in', parent: 'b_3', preset: 'section' }]))
  expect(session.reader?.frames.get('b_in' as never)).toMatchObject({ parent: 'b_3', x: 30, y: 20, clip: false })
  expect(session.edit([{ ...box, parent: 'b_gone' }])).toMatchObject({ refused: 'deleted' })
  value(
    session.edit([
      { edit: 'addKanban', id: 'b_k', x: 900, y: 0, title: 'K', columns: [{ id: 'b_todo', title: 'To do' }] },
    ]),
  )
  expect(session.edit([{ ...box, parent: 'b_todo' }])).toMatchObject({ message: expect.stringContaining('addCard') })
})
