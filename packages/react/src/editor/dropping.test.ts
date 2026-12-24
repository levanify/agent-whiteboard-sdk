import { type BoardReader, boards, isRefusal, type Refusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { resizing, withLanes } from './changes.ts'
import { besideOriginals, dropping } from './dropping.ts'
import type { Command } from './frame-properties.tsx'
import { inFreeRoom } from './free-room.ts'
import { adding } from './steps.ts'
import { oneMore, stepsOf } from './work-actions.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function board(...edits: readonly Command[]) {
  let id = 0
  const session = boards.create('Work', {
    context: () => ({
      ids: { next: () => `n${++id}` },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  if (edits.length > 0) value(session.edit(edits))
  const at = (key: string) => {
    const found = scene(session.reader).find((frame) => String(frame.id) === key)
    if (found === undefined) throw new Error(`No ${key}`)
    return found
  }
  /** Lets go of frames whose top left corners are at these places. */
  const drop = (places: Readonly<Record<string, readonly [x: number, y: number]>>, blocked: readonly string[] = []) => {
    const found = dropping(
      scene(session.reader),
      new Set(blocked),
      Object.entries(places).map(([id, [x, y]]) => ({ id, x, y })),
    )
    if (found.edits.length > 0) value(session.edit(found.edits))
    return found
  }
  const cardsIn = (column: string) =>
    scene(session.reader)
      .filter((frame) => frame.parent === column)
      .sort((a, b) => a.y - b.y)
      .map((frame) => frame.id)
  return { session, at, drop, cardsIn }
}
const add = (id: string, x: number, y: number, width = 100, height = 100): Command => ({
  edit: 'addFrame',
  id,
  x,
  y,
  width,
  height,
  label: id,
  clip: true,
})
const section = (id: string, x: number, y: number, width = 1200, height = 900): readonly Command[] => [
  add(id, x, y, width, height),
  { edit: 'restyleFrames', ids: [id], set: { preset: 'section' } },
]
const kanban = (x = 0, y = 0): readonly Command[] => [
  {
    edit: 'addKanban',
    id: 'b_k',
    x,
    y,
    title: 'Work',
    columns: [
      { id: 'b_1', title: 'To do' },
      { id: 'b_2', title: 'Done' },
    ],
  },
  { edit: 'addCard', id: 'b_a', column: 'b_1', title: 'Alpha' },
  { edit: 'addCard', id: 'b_b', column: 'b_1', title: 'Beta' },
  { edit: 'addCard', id: 'b_c', column: 'b_1', title: 'Gamma' },
]

test('a card lands above the card that it is let go over, or last in another column', () => {
  const { at, drop, cardsIn } = board(...kanban())
  const above = drop({ b_b: [at('b_b').x + 5, at('b_a').y - 5] })
  expect(above).toMatchObject({ edits: [{ edit: 'moveCard', column: 'b_1', before: 'b_a' }], says: 'Move card' })
  expect(above.mark).toMatchObject({ height: 0 })
  drop({ b_a: [at('b_2').x + 10, 200] })
  expect([cardsIn('b_1'), cardsIn('b_2')]).toEqual([['b_b', 'b_c'], ['b_a']])
})
test('nothing is sent for a card or a column that stays in its place', () => {
  const { at, drop } = board(...kanban())
  expect(drop({ b_a: [at('b_a').x + 4, at('b_a').y + 6] }).edits).toEqual([])
  expect(drop({ b_1: [at('b_1').x + 20, at('b_1').y] }).edits).toEqual([])
})
test('several cards keep their order, and one undo brings all of them back', () => {
  const { session, at, drop, cardsIn } = board(...kanban())
  const x = at('b_2').x + 12
  drop({ b_c: [x, 300], b_a: [x, 100] })
  expect([cardsIn('b_1'), cardsIn('b_2')]).toEqual([['b_b'], ['b_a', 'b_c']])
  value(session.undo())
  expect([cardsIn('b_1'), cardsIn('b_2')]).toEqual([['b_a', 'b_b', 'b_c'], []])
  // The first one stays where it is and the last one goes above the second.
  drop({ b_a: [at('b_a').x, at('b_a').y], b_c: [at('b_c').x, at('b_b').y - 20] })
  expect(cardsIn('b_1')).toEqual(['b_a', 'b_c', 'b_b'])
})
test('a card between two columns goes to the nearest one, and a column changes its place', () => {
  const { at, drop, cardsIn } = board(...kanban())
  drop({ b_a: [at('b_2').x - 6 - at('b_a').width / 2 + 4, 200] })
  expect(cardsIn('b_2')).toEqual(['b_a'])
  drop({ b_1: [at('b_2').x + 40, at('b_1').y] })
  expect(at('b_1').x).toBeGreaterThan(at('b_2').x)
})
test('a card goes from a column to the section around the kanban, back, and to the open board', () => {
  const { at, drop, cardsIn, session } = board(...section('b_s', 0, 0), ...kanban(2000, 0))
  drop({ b_k: [40, 40] })
  expect(at('b_k')).toMatchObject({ parent: 'b_s', x: 40, y: 40 })
  const out = drop({ b_a: [900, 500] })
  expect(at('b_a')).toMatchObject({ parent: 'b_s', x: 900, y: 500, card: { status: 'To do' } })
  expect(out.mark).toMatchObject({ x: 0, y: 0, width: 1200, height: 900 })
  value(session.undo())
  expect(at('b_a').parent).toBe('b_1')
  value(session.redo())
  drop({ b_a: [at('b_2').x + 12, 200] })
  expect(cardsIn('b_2')).toEqual(['b_a'])
  drop({ b_a: [3000, 0] })
  expect(at('b_a')).toMatchObject({ parent: null, x: 3000, y: 0 })
})
test('a note over a kanban goes to the section below it, because a column takes only cards', () => {
  const { at, drop } = board(...section('b_s', 0, 0), ...kanban(2000, 0), add('b_n', 3000, 0))
  drop({ b_k: [40, 40] })
  drop({ b_n: [at('b_1').x + 20, 200] })
  expect(at('b_n').parent).toBe('b_s')
})
test('several frames each go to what is under them, and what they hold goes with them', () => {
  const { at, drop } = board(
    ...section('b_s', 0, 0, 400, 400),
    ...section('b_in', 50, 50, 200, 200),
    add('b_a', 1000, 0),
    add('b_b', 1200, 0),
  )
  drop({ b_in: [50, 60] })
  expect(at('b_in').parent).toBe('b_s')
  drop({ b_a: [60, 70], b_b: [280, 280] })
  expect([at('b_a').parent, at('b_b').parent]).toEqual(['b_in', 'b_s'])
  // b_a is in b_in, so it only follows it.
  expect(drop({ b_in: [1000, 1000], b_a: [1010, 1010] }).edits).toEqual([
    { edit: 'moveFrame', id: 'b_in', x: 1000, y: 1000 },
    { edit: 'reparentFrame', id: 'b_in', parent: null },
  ])
  expect(at('b_a')).toMatchObject({ parent: 'b_in', x: 1010, y: 1010 })
})
test('a section holds what is dropped on it unless it is locked, and an ordinary frame keeps what is in it', () => {
  const made = adding('section', { x: 0, y: 0 }, [])
  const { session, at, drop } = board(...made.edits, add('b_a', 1000, 0), add('b_in', 1010, 10, 20, 20))
  value(session.edit([{ edit: 'reparentFrame', id: 'b_in', parent: 'b_a' }]))
  drop({ b_a: [0, 0] })
  expect(at('b_a')).toMatchObject({ parent: made.id, x: 0, y: 0 })
  expect(drop({ b_a: [20, 20] }).edits).toHaveLength(1)
  drop({ b_in: [200, 25] })
  expect(at('b_in').parent).toBe('b_a')
  drop({ b_a: [2000, 0] })
  expect(at('b_a')).toMatchObject({ parent: null, x: 2000, y: 0 })
  drop({ b_a: [0, 0] }, [made.id])
  expect(at('b_a').parent).toBeNull()
})
test('a frame goes from lane to lane of a pool and out of it', () => {
  const { session, at, drop } = board(
    add('b_pool', 0, 0, 600, 400),
    add('b_top', 0, 0, 600, 200),
    add('b_low', 0, 200, 600, 200),
    add('b_step', 1000, 0, 100, 60),
  )
  value(
    session.edit([
      { edit: 'reparentFrame', id: 'b_top', parent: 'b_pool' },
      { edit: 'reparentFrame', id: 'b_low', parent: 'b_pool' },
    ]),
  )
  drop({ b_step: [50, 50] })
  expect(at('b_step').parent).toBe('b_top')
  drop({ b_step: [50, 250] })
  expect(at('b_step')).toMatchObject({ parent: 'b_low', x: 50, y: 250 })
  drop({ b_step: [1000, 250] })
  expect(at('b_step').parent).toBeNull()
})

const pool: Command = {
  ...{ edit: 'addSwimlanes', id: 'b_pool', x: 0, y: 0, title: 'Orders' },
  lanes: [
    { id: 'b_1', title: 'Customer' },
    { id: 'b_2', title: 'Sales' },
    { id: 'b_3', title: 'Store' },
  ],
}
test('a step dropped on a swimlane belongs to it, however large it is, and leaves it again', () => {
  const { at, drop } = board(pool, add('b_step', 2000, 0, 100, 60), add('b_tall', 2000, 200, 100, 400))
  drop({ b_step: [300, 200] })
  expect(at('b_step')).toMatchObject({ parent: 'b_2', x: 300, y: 200 })
  drop({ b_tall: [500, 0] })
  expect(at('b_tall').parent).toBe('b_2')
  drop({ b_step: [300, 400] })
  expect(at('b_step').parent).toBe('b_3')
  drop({ b_step: [2000, 0] })
  expect(at('b_step').parent).toBeNull()
})
test('a dragged swimlane goes between the others and never out of its frame', () => {
  const { at, drop, cardsIn } = board(pool, add('b_step', 2000, 0, 100, 60))
  drop({ b_step: [300, 360] })
  const { mark, says } = drop({ b_3: [30, -20] })
  expect([mark, says]).toEqual([{ x: 0, y: 0, width: 960, height: 0 }, 'Move lane'])
  expect(cardsIn('b_pool')).toEqual(['b_3', 'b_1', 'b_2'])
  expect(at('b_3')).toMatchObject({ x: 0, y: 0 })
  expect(at('b_step')).toMatchObject({ x: 300, y: 40 })
  drop({ b_3: [3000, 3000] })
  expect(cardsIn('b_pool')).toEqual(['b_1', 'b_2', 'b_3'])
  expect(drop({ b_2: [40, 150] }).edits).toEqual([])
})
test('a copy of a swimlane goes in after the one it was made of', () => {
  const { session, at, cardsIn } = board(pool)
  const frames = scene(session.reader)
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_1'], x: 2000, y: 0 }]))
  const copy = String(scene(session.reader).find(({ id }) => !frames.some((one) => one.id === id))?.id)
  value(session.edit(besideOriginals(frames, [at('b_1')], new Map([['b_1', copy]]))))
  expect(cardsIn('b_pool')).toEqual(['b_1', copy, 'b_2', 'b_3'])
})
test('a swimlane goes up and down with the arrow keys, and one more comes after it', () => {
  const { session, at, cardsIn } = board(pool)
  const frames = () => scene(session.reader)
  const steps = stepsOf(at('b_1'), frames())
  expect(steps.moveUp?.edit).toBeUndefined()
  value(session.edit([steps.moveDown?.edit].flatMap((edit) => edit ?? [])))
  expect(cardsIn('b_pool')).toEqual(['b_2', 'b_1', 'b_3'])
  const more = oneMore(at('b_2'), frames())
  value(session.edit(more?.edits ?? []))
  expect(cardsIn('b_pool')).toEqual(['b_2', more?.id, 'b_1', 'b_3'])
})
test('while a swimlane is resized the ones after it make room, and it stops at what is in it', () => {
  const { session, at, drop } = board(pool, add('b_step', 2000, 0, 100, 60))
  drop({ b_step: [300, 50] })
  const frames = scene(session.reader),
    roots = [at('b_1')],
    to = (height: number) =>
      withLanes(session.reader as BoardReader, roots, new Map([['b_1', { x: 0, y: 0, width: 960, height }]]))
  expect(to(300).get('b_3')).toEqual({ x: 0, y: 460, width: 960, height: 160 })
  const least = to(20)
  expect(least.get('b_1')?.height).toBe(110)
  value(session.edit(resizing(roots, least, frames)))
  expect(at('b_2')).toMatchObject({ y: 110, height: 160 })
  expect(at('b_pool').height).toBe(430)
  const [whole] = [at('b_pool')]
  value(
    session.edit(
      resizing([whole], new Map([['b_pool', { x: 50, y: 0, width: 960, height: 500 }]]), scene(session.reader)),
    ),
  )
  expect(at('b_3')).toMatchObject({ x: 50, y: 270, height: 230 })
})

test('new things stand clear of the branches of a mind map, and a new mind map has room for its own', () => {
  const work = board()
  const put = (kind: 'mindMap' | 'code') => {
    const { edits, box } = adding(kind, { x: 0, y: 0 }, scene(work.session.reader))
    value(work.session.edit(edits))
    return box
  }
  const map = put('mindMap'),
    // The first branch ends 408 from the left side of its map.
    end = map.x + 408
  const code = put('code')
  expect(code.x).toBeGreaterThanOrEqual(end)
  const beside = board(add('b_far', 300, -50))
  const { box } = adding('mindMap', { x: 0, y: 0 }, scene(beside.session.reader))
  expect(box.x + 408 <= 300 || box.x >= 400).toBe(true)
})

test('a diagram or a link stands in free room, and one that cannot be drawn is refused by the board itself', () => {
  const work = board(add('b_here', -200, -100, 400, 200)),
    middle = { x: 0, y: 0 },
    taken = () => scene(work.session.reader)
  for (const step of [
    { edit: 'importFlow', source: 'flowchart LR; A --> B; B --> A', x: 0, y: 0 },
    { edit: 'importDiagram', source: 'classDiagram; A --> B', x: 0, y: 0 },
    { edit: 'insertLink', address: 'https://example.com/plan', title: '', x: 0, y: 0 },
  ] as const) {
    const before = taken(),
      placed = inFreeRoom(step, middle, before)
    value(work.session.edit([placed.step]))
    const made = taken().filter(({ id }) => !before.some((one) => one.id === id))
    expect(made.length).toBeGreaterThan(0)
    for (const one of made)
      for (const other of before)
        expect(
          one.x >= other.x + other.width ||
            other.x >= one.x + one.width ||
            one.y >= other.y + other.height ||
            other.y >= one.y + one.height,
        ).toBe(true)
    expect(placed.box).toMatchObject({ width: expect.any(Number) })
  }
  const wrong = { edit: 'importFlow', source: 'gantt', x: 0, y: 0 } as const
  expect(inFreeRoom(wrong, middle, taken())).toEqual({ step: wrong, box: undefined })
})
