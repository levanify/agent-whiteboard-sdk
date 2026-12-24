import { boards, drawnExtent, framesOf, isRefusal, type Refusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { roughLines } from './drawn-line.tsx'
import { seenOnMap } from './minimap.tsx'
import { before, isNear, lookAt, mapScale, moveFrom, sightOf, slideSight } from './sight.ts'
import { aboveOf, rowsOf } from './tree.ts'

const size = { width: 1000, height: 600 }
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

test('a slide fills the screen and keeps its middle in the middle', () => {
  const box = { x: 100, y: 50, width: 400, height: 100 }
  expect(sightOf(box, size, 8, 100)).toEqual({ center: { x: 300, y: 100 }, zoom: 2.25 })
  expect(sightOf({ ...box, width: 10, height: 10 }, size, 8, 100).zoom).toBe(8)
})
test('a slide has room above and below for the bars, and on a phone uses nearly the whole width', () => {
  const wide = { x: 0, y: 0, width: 1600, height: 900 }
  expect(slideSight(wide, { width: 375, height: 812 }).zoom * 1600).toBeGreaterThan(330)
  expect(slideSight(wide, { width: 1440, height: 900 }).zoom * 1600).toBeCloseTo(1320)
  expect(slideSight({ ...wide, width: 900 }, { width: 1440, height: 900 }).zoom * 900).toBeCloseTo(772)
})

test('going to a frame keeps the zoom, unless the frame is too large or too small to read', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 }
  expect(lookAt(box, size, 1.5)).toEqual({ center: { x: 50, y: 50 }, zoom: 1.5 })
  expect(lookAt(box, size, 0.1).zoom).toBe(1)
  expect(lookAt({ ...box, width: 9200 }, size, 1.5).zoom).toBe(0.1)
})

test('a move between two slides starts where the last one stood', () => {
  const last = { center: { x: 0, y: 0 }, zoom: 1 },
    now = { center: { x: 300, y: 40 }, zoom: 2 }
  const move = moveFrom(last, now)
  // A point seen from the new place, then moved, is where it was seen from the old place.
  const seen = { x: (310 - now.center.x) * now.zoom, y: (45 - now.center.y) * now.zoom }
  expect({ x: seen.x * move.scale + move.x, y: seen.y * move.scale + move.y }).toEqual({ x: 310, y: 45 })
})

test('during a move, what the last slide showed is still drawn', () => {
  const last = { center: { x: 0, y: 0 }, zoom: 1 },
    now = { center: { x: 3000, y: 40 }, zoom: 2 },
    // What a screen of 1000 by 600 shows from there.
    end = { left: 2750, top: -110, right: 3250, bottom: 190 }
  const start = before(end, now.zoom, moveFrom(last, now))
  expect(start).toEqual({ left: -500, top: -300, right: 500, bottom: 300 })
  const box = { left: -100, top: 0, right: 100, bottom: 50 }
  expect([isNear(box, end), isNear(box, start)]).toEqual([false, true])
  expect(isNear({ ...box, left: 1600, right: 1700 }, start)).toBe(false)
})

test('the map has the whole board in its middle', () => {
  const { from, by } = mapScale({ x: -100, y: 0, width: 1000, height: 100 }, { width: 220, height: 110 })
  expect(by).toBeCloseTo(0.2)
  expect((400 - from.x) * by).toBeCloseTo(110)
  expect((50 - from.y) * by).toBeCloseTo(55)
})

test('the outline nests frames, names those without a label and shows only what is open', () => {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const frame = { edit: 'addFrame', x: 0, y: 0, width: 200, height: 100, label: '', clip: false } as const
  value(
    session.edit([
      { ...frame, id: 'b_right', x: 400, label: 'Right' },
      { ...frame, id: 'b_left' },
      { ...frame, id: 'b_title', height: 20, label: ' Sprint\nplan ' },
      { ...frame, id: 'b_deep', height: 10, label: 'Deep' },
      { edit: 'reparentFrame', id: 'b_title', parent: 'b_left' },
      { edit: 'reparentFrame', id: 'b_deep', parent: 'b_title' },
    ]),
  )
  const frames = scene(session.reader),
    listed = (...open: string[]) => rowsOf(frames, new Set(open)).map(({ name, depth }) => `${depth} ${name}`)
  expect(listed()).toEqual(['0 Sprint plan', '0 Right'])
  expect(listed('b_left')).toEqual(['0 Sprint plan', '1 Sprint plan', '0 Right'])
  expect(listed(...aboveOf(frames, 'b_deep'))).toEqual(['0 Sprint plan', '1 Sprint plan', '2 Deep', '0 Right'])
})

test('the outline has a name for shapes, link cards and lines that are not between two frames', () => {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const style = { fill: 'none', colour: '#192738', size: 14, bold: false, italic: false } as const
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_shape', x: 0, y: 0, width: 200, height: 100, label: '', clip: false },
      { edit: 'styleFrame', id: 'b_shape', preset: 'cylinder', ...style },
      { edit: 'insertLink', address: 'https://example.com/a/plan', title: '', x: 0, y: 500 },
      { edit: 'connectFrames', id: 'e_named', from: { x: 0, y: 900 }, to: { x: 90, y: 900 }, label: 'This\nway' },
      { edit: 'connectFrames', id: 'e_half', from: { id: 'b_shape', side: 'right' }, to: { x: 600, y: 300 } },
      { edit: 'connectFrames', id: 'e_whole', from: { id: 'b_shape' }, to: { id: 'b_1' }, label: 'Between' },
    ]),
  )
  const frames = scene(session.reader),
    loose = [...(session.reader?.edges.values() ?? [])].filter((edge) => framesOf(edge).length < 2)
  const rows = rowsOf(frames, new Set(), roughLines(loose, frames))
  expect(rows.map(({ id, name }) => `${id} ${name}`)).toEqual([
    'b_shape Database',
    'e_half Line',
    'b_1 example.com',
    'e_named This way',
  ])
})
test('the map and the view of the whole board follow how far a frame is turned', () => {
  const board = new MemoryBoard()
  board.edit([
    { edit: 'addFrame', id: 'b_holder', x: 1000, y: 0, width: 100, height: 100, label: '', clip: true },
    { edit: 'addFrame', id: 'b_turned', x: 0, y: 0, width: 400, height: 40, label: '', clip: false },
    { edit: 'addFrame', id: 'b_cut', x: 850, y: 30, width: 400, height: 40, label: '', clip: false },
    { edit: 'reparentFrame', id: 'b_cut', parent: 'b_holder' },
    { edit: 'restyleFrames', ids: ['b_turned', 'b_cut'], set: { degrees: 90 } },
  ])
  const frames = scene(board.view().reader),
    on = (id: string) => frames.filter((frame) => frame.id === id)
  expect(drawnExtent(on('b_turned'))).toEqual({ x: 180, y: -180, width: 40, height: 400 })
  expect(on('b_turned').map(seenOnMap)).toEqual([{ x: 0, y: 0, width: 400, height: 40, degrees: 90 }])
  // Of a frame that is cut off, the map shows what is left.
  expect(on('b_cut').map(seenOnMap)).toEqual([{ x: 1030, y: 0, width: 40, height: 100, degrees: 0 }])
})
