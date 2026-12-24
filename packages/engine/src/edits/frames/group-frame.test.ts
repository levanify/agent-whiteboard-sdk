import { expect, test } from 'vitest'
import { type BoardEdit, boards, deletionOf, isRefusal, type Refusal, scene } from '../../index.ts'
import { textOfBytes } from '../../xml/encoding.ts'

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
const box = { edit: 'addFrame', label: 'Box', x: 0, y: 0, width: 100, height: 50, clip: true } satisfies BoardEdit
function sample() {
  const session = boards.create('Plan', host())
  value(session.edit([box, { ...box, x: 150, y: 10 }, { ...box, x: 400, y: 30 }]))
  return session
}
const group = (id: string, name: string | null) => ({ edit: 'groupFrame', id, group: name }) satisfies BoardEdit

test('frames are put in a group and taken out of it, and both can be undone', () => {
  const session = sample(),
    before = session.save()
  value(session.edit([group('b_1', 'g_1'), group('b_2', 'g_1')]))
  expect(scene(session.reader).map((frame) => frame.group)).toEqual(['g_1', 'g_1', undefined])
  const grouped = session.save()
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(grouped)
  value(session.edit([group('b_1', null)]))
  expect(scene(session.reader)[0]).not.toHaveProperty('group')
  value(session.undo())
  expect(session.save()).toEqual(grouped)
  expect(session.edit([group('b_1', 'my group')])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }, group('b_1', null)])).toMatchObject({
    refused: 'locked',
  })
})

test('a group is lined up as one, and its members among themselves', () => {
  const session = sample()
  value(session.edit([group('b_1', 'g_1'), group('b_2', 'g_1')]))
  const before = session.save()
  const align = { edit: 'arrangeFrames', axis: 'x', mode: 'end', ids: ['b_1', 'b_2', 'b_3'] } satisfies BoardEdit
  value(session.edit([align]))
  expect(scene(session.reader).map((frame) => frame.x)).toEqual([250, 400, 400])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.edit([{ ...align, ids: ['b_1', 'b_2'] }]))
  expect(scene(session.reader).map((frame) => frame.x)).toEqual([150, 150, 400])
  expect(session.edit([{ ...align, mode: 'distribute' }])).toMatchObject({ refused: 'invalid' })
})

test('a board from before there were groups still opens and saves the same', () => {
  const saved = textOfBytes(value(sample().save()))
  expect(saved).not.toContain('group')
  const reopened = value(boards.open(new TextEncoder().encode(saved), host()))
  expect(textOfBytes(value(reopened.save()))).toBe(saved)
})

test('a drawing takes another size with its proportions, and gets its points back', () => {
  const session = boards.create('Ink', host())
  const samples = [
    { x: 0, y: 0, pressure: 1 },
    { x: 33.3, y: 77.7, pressure: 0.4 },
    { x: 96, y: 10, pressure: 1 },
  ]
  value(session.edit([{ edit: 'drawStroke', colour: '#102040', width: 4, samples }]))
  const before = session.save()
  for (const width of [200, 37.5, 1000 / 3]) {
    value(session.edit([{ edit: 'resizePicture', id: 'b_1', width }]))
    const [drawn] = scene(session.reader)
    expect(drawn?.width).toBeCloseTo(width, 6)
    expect(drawn?.height).toBeCloseTo((width * 81.7) / 100, 6)
    expect(drawn?.artwork).toMatchObject({ kind: 'ink', width: expect.closeTo((4 * width) / 100, 6) })
    value(session.undo())
    expect(session.save()).toEqual(before)
  }
  expect(session.edit([{ edit: 'resizePicture', id: 'b_1', width: 1e9 }])).toMatchObject({ refused: 'invalid' })
})

test('several frames are deleted at once, also when one is in another or they are connected', () => {
  const session = sample()
  value(
    session.edit([
      { ...box, width: 10, height: 10 },
      { edit: 'reparentFrame', id: 'b_4', parent: 'b_1' },
      { edit: 'connectFrames', from: { id: 'b_4', side: 'right' }, to: { id: 'b_2', side: 'left' }, label: '' },
    ]),
  )
  const before = scene(session.reader)
  if (session.reader === undefined) throw new Error('Closed')
  value(session.edit([...deletionOf(session.reader, 'b_4', 'b_1', 'b_2')]))
  expect(scene(session.reader).map((frame) => frame.id)).toEqual(['b_3'])
  value(session.undo())
  expect(scene(session.reader)).toEqual(before)
  expect(session.reader?.edges.size).toBe(1)
})
