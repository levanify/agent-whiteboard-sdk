import { type BoardEdit, find, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import type { Action } from './actions.ts'
import { growing, walked } from './along.ts'
import { boxArea, type Picked, type Point, picked, within } from './chosen.ts'
import { placeOf } from './find-bar.tsx'
import { afterReplacing, replacedIn } from './find-model.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { loopArea } from './lasso.tsx'
import { matching } from './palette.tsx'
import { exactly } from './place-controls.tsx'

const add = (id: string, x: number, y: number, more: object = {}) =>
  ({ edit: 'addFrame', id, x, y, width: 100, height: 100, label: id, clip: true, ...more }) satisfies BoardEdit
const line = (from: string, to: string): BoardEdit => ({ edit: 'connectFrames', from: { id: from }, to: { id: to } })
function drawn(...edits: readonly Command[]) {
  const board = new MemoryBoard()
  const edit = (more: readonly Command[] | undefined) => {
    const failure = board.edit(more ?? [])
    if (failure !== undefined) throw new Error(failure.refusal.message)
  }
  edit(edits)
  const frames = () => scene(board.view().reader),
    edges = () => [...board.view().reader.edges.values()]
  const frame = (id: string) => {
    const found = frames().find((one) => String(one.id) === id)
    if (found === undefined) throw new Error(`No ${id}`)
    return found
  }
  const choice = (...ids: string[]): Picked => picked(new Set(ids), frames(), edges())
  const box = (id: string) => {
    const { x, y, width, height } = frame(id)
    return [x, y, width, height]
  }
  return { board, edit, frames, edges, frame, choice, box }
}

test('a lasso chooses what it goes round or touches, whatever its shape and direction', () => {
  const { frames, edges } = drawn(add('b_a', 0, 0), add('b_b', 300, 0), add('b_c', 150, 200), line('b_a', 'b_b'))
  const around = (...points: readonly (readonly [number, number])[]) => {
    const loop: readonly Point[] = points.map(([x, y]) => ({ x, y }))
    const [one, back] = [loop, loop.toReversed()].map((way) =>
      [...within(loopArea(way), frames(), edges(), new Set())].sort(),
    )
    expect(one).toEqual(back)
    return one
  }
  const arrow = edges()[0]?.id
  // A U that goes round both frames at the top and leaves out what is between them.
  const cup = [
    [-20, -20],
    [120, -20],
    [120, 130],
    [280, 130],
    [280, -20],
    [420, -20],
    [420, 160],
    [-20, 160],
  ] as const
  expect(around(...cup)).toEqual(['b_a', 'b_b', arrow])
  expect(around([130, 60], [170, 180], [220, 230], [130, 300])).toEqual(['b_c'])
  expect(around([20, 20], [60, 20], [40, 60])).toEqual(['b_a'])
  expect(around([180, -30], [200, 150])).toEqual([arrow])
  expect(around([500, 500], [600, 500], [550, 600])).toEqual([])
})

test('a frame with others in it is chosen only by a lasso that goes all round it', () => {
  const { frames, edges } = drawn(add('b_a', 0, 0, { width: 400, height: 300 }), add('b_b', 50, 50), {
    edit: 'reparentFrame',
    id: 'b_b',
    parent: 'b_a',
  })
  const by = (area: ReturnType<typeof loopArea>) => [...within(area, frames(), edges(), new Set())]
  const inside = { x: 20, y: 20, width: 200, height: 200 }
  const loop = loopArea([
    { x: 20, y: 20 },
    { x: 220, y: 20 },
    { x: 120, y: 220 },
  ])
  expect(by(loop)).toEqual(['b_b'])
  expect(by(boxArea(inside))).toEqual(['b_b'])
  const whole = [
    { x: -500, y: -500 },
    { x: 900, y: -500 },
    { x: 900, y: 900 },
    { x: -500, y: 900 },
  ]
  expect(by(loopArea(whole))).toEqual(['b_a'])
})

test('typed numbers place and size one frame exactly, and several as one', async () => {
  const { board, edit, frames, choice, box } = drawn(add('b_a', 0, 0), add('b_b', 200, 100), {
    edit: 'connectFrames',
    id: 'e_free',
    from: { x: 300, y: 200 },
    to: { x: 400, y: 300 },
    line: 'straight',
  })
  edit(exactly(choice('b_a'), frames(), 'x', 10.3))
  edit(exactly(choice('b_a'), frames(), 'height', 33.33))
  expect(box('b_a')).toEqual([10.3, 0, 100, 33.33])
  await board.undo()
  await board.undo()
  const both = () => choice('b_a', 'b_b', 'e_free')
  edit(exactly(both(), frames(), 'y', 50))
  expect([box('b_a'), box('b_b')]).toEqual([
    [0, 50, 100, 100],
    [200, 150, 100, 100],
  ])
  const width = exactly({ ...both(), lines: [] }, frames(), 'width', 600)
  edit(width)
  expect([box('b_a'), box('b_b')]).toEqual([
    [0, 50, 200, 100],
    [400, 150, 200, 100],
  ])
  await board.undo()
  await board.undo()
  expect(box('b_b')).toEqual([200, 100, 100, 100])
  for (const wrong of [0, -5, Number.NaN]) expect(exactly(both(), frames(), 'width', wrong)).toBeUndefined()
})

test('the arrow keys go along the lines, and from one branch to the next', () => {
  const { frames, edges, frame } = drawn(
    add('b_a', 0, 0),
    add('b_b', 300, -100),
    add('b_c', 300, 100),
    add('b_far', 150, 0),
    line('b_a', 'b_b'),
    line('b_c', 'b_a'),
  )
  const from = (id: string, ...ways: ('left' | 'right' | 'top' | 'bottom')[]) =>
    ways.reduce<WorldFrame>((at, way) => walked(at, way, frames(), edges()) ?? at, frame(id)).id
  expect(from('b_a', 'right')).toBe('b_b')
  expect(from('b_b', 'bottom')).toBe('b_c')
  expect(from('b_a', 'right', 'bottom', 'left')).toBe('b_a')
  expect(from('b_far', 'left')).toBe('b_far')
})

test('a connected frame looks the same, takes a free place and stays in its section', async () => {
  const { board, edit, frames, edges, frame } = drawn(
    add('b_s', -50, -50, { width: 700, height: 420 }),
    add('b_a', 0, 100),
    { edit: 'reparentFrame', id: 'b_a', parent: 'b_s' },
    { edit: 'restyleFrames', ids: ['b_a'], set: { fill: '#aabbcc' } },
  )
  const places = [1, 2, 3, 4].map(() => {
    const { id, edits } = growing(frame('b_a'), 'right', frames())
    edit(edits)
    const { x, y, parent, style } = frame(id)
    expect(style?.fill).toBe('#aabbcc')
    return [x, y, parent]
  })
  expect(places).toEqual([
    [180, 100, 'b_s'],
    [180, 240, 'b_s'],
    [180, -40, 'b_s'],
    [180, 380, null],
  ])
  expect(edges()).toHaveLength(4)
  await board.undo()
  expect(frames()).toHaveLength(5)
  expect(edges()).toHaveLength(3)
})

test('the palette finds what can be done now by any words of its name', () => {
  const action = (says: string, off = false): Action => ({ id: 'lock', part: 'View', says, off, run: () => {} })
  const all = ['Add text', 'Turn into text', 'Copy style', 'Align top', 'Send to back'].map((says) => action(says))
  const names = (text: string) => matching([...all, action('Text off', true)], text).map(({ says }) => says)
  expect(names('')).toHaveLength(5)
  expect(names('text')).toEqual(['Add text', 'Turn into text'])
  expect(names('  TEXT turn ')).toEqual(['Turn into text'])
  expect(names('s')).toEqual(['Send to back', 'Copy style'])
  expect(names('nothing')).toEqual([])
})

test('the palette also knows the words that other whiteboards use', () => {
  const action = (id: Action['id'], says: string): Action => ({ id, part: 'Arrange', says, run: () => {} })
  const all = [
    action('across', 'Same space across'),
    action('fit', 'Show the whole board'),
    action('note', 'Add a note'),
    action('tidy', 'Tidy up'),
  ]
  const names = (text: string) => matching(all, text).map(({ says }) => says)
  expect(names('distribute')).toEqual(['Same space across'])
  expect(names('zoom to fit')).toEqual(['Show the whole board'])
  expect(names('sticky')).toEqual(['Add a note'])
  // The name that is shown comes before the other words.
  expect(
    matching([action('across', 'Same space across'), action('tidy', 'Distribute all')], 'distribute')[0]?.says,
  ).toBe('Distribute all')
})

test('replacing says what it left as it was, and why', () => {
  const { board } = drawn(add('b_a', 0, 0, { label: 'milk' }), add('b_b', 200, 0, { label: 'milk' }), {
    edit: 'lockFrame',
    id: 'b_b',
    locked: true,
  })
  const found = find(board.view().reader, { text: 'milk', matchCase: false })
  expect(replacedIn(found)).toBe('Replaced in 1 place, and left 1 place alone: It is locked')
  expect(replacedIn(found.slice(0, 1))).toBe('Replaced in 1 place')
})

test('replacing one place goes on to the next that can be replaced, and starts again at the top', () => {
  const { board, edit } = drawn(add('b_milk', 0, 0), add('b_milk2', 300, 0), add('b_milk3', 600, 0)),
    seen = () => find(board.view().reader, { text: 'milk' })
  edit([{ edit: 'lockFrame', id: 'b_milk2', locked: true }])
  const replace = (at: number, by: string) => {
    const before = seen()
    edit([{ edit: 'replaceText', find: 'milk', by, at: before[at]?.key ?? '' }])
    return afterReplacing(before, at, seen())?.key
  }
  // The words that come in its place may hold what is looked for.
  expect(replace(0, 'milk tea')).toBe('b_milk3')
  expect(replace(2, 'milk tea')).toBe('b_milk')
  expect(seen().map(({ text }) => text)).toEqual(['b_milk tea', 'b_milk2', 'b_milk tea3'])
  expect(replace(0, 'tea')).toBe('b_milk3')
  // Only the locked one is left.
  expect(replace(1, 'tea')).toBe('b_milk2')
})
test('the mark of a word in a turned table stands where the cell is seen', () => {
  const box = { x: 0, y: 0, width: 100, height: 20 }
  expect(placeOf({ box })).toEqual(box)
  const { x, y } = placeOf({ box, turn: { degrees: 90, x: 100, y: 50 } })
  expect([Math.round(x), Math.round(y)]).toEqual([90, -10])
})
