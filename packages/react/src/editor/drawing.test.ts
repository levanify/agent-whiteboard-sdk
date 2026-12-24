import { type Recognised, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import type { Command } from './frame-properties.tsx'
import { firstBrush, penOf, withPen } from './pens.ts'
import { alongSides, cropDragged, cropped, cropping, inBatches, pictureDragged, placing } from './picture-steps.ts'
import { shapeSteps } from './shape-steps.ts'

const box = (id: string, x: number): Command => ({
  edit: 'addFrame',
  id,
  x,
  y: 0,
  width: 100,
  height: 60,
  label: id,
  clip: true,
})
function drawn(found: Recognised, ...first: readonly Command[]) {
  return drawnWith(penOf(firstBrush), found, ...first)
}
function drawnWith(pen: ReturnType<typeof penOf>, found: Recognised, ...first: readonly Command[]) {
  const board = new MemoryBoard()
  if (first.length > 0) expect(board.edit(first)).toBeUndefined()
  const before = scene(board.view().reader).length
  const grounds = { frames: scene(board.view().reader), blocked: new Set<string>(), omitted: new Set<string>() }
  expect(board.edit(shapeSteps(found, pen, grounds, 1, board.view().reader.theme))).toBeUndefined()
  return { board, made: scene(board.view().reader).slice(before) }
}

test('a sketched shape keeps the colour and the width of a pen that somebody chose, also on a board with a theme', () => {
  const found = { kind: 'ellipse', x: 0, y: 0, width: 200, height: 100 } as const,
    marker = penOf(withPen(firstBrush, { colour: '#c92a3b', width: 8 }))
  expect(drawnWith(marker, found).made[0]?.style).toMatchObject({ borderColour: '#c92a3b', borderWidth: 8 })
  const ocean = { edit: 'setTheme', theme: 'ocean' } as const,
    themed = drawnWith(marker, found, ocean).made[0]?.style
  expect(themed).toMatchObject({ borderColour: '#c92a3b', borderWidth: 8, fill: '#cbe6f3' })
  // Nobody chose anything about the first pen, so the shape looks as new shapes do.
  expect(drawnWith(penOf(firstBrush), found, ocean).made[0]?.style).toMatchObject({ borderColour: '#1d6a8c' })
  expect(drawn(found).made[0]?.style?.borderColour).toBeUndefined()
})
test('puts a drawn rectangle, diamond, triangle or ellipse on the board as a frame, in one step', () => {
  for (const [kind, preset] of [
    ['rectangle', 'rect'],
    ['diamond', 'diamond'],
    ['triangle', 'triangle'],
    ['ellipse', 'ellipse'],
  ] as const) {
    const { board, made } = drawn({ kind, x: 10.123, y: 20, width: 200, height: 100 })
    expect(made).toMatchObject([{ x: 10.12, y: 20, width: 200, height: 100, style: { preset } }])
    void board.undo()
    expect(board.view().reader.frames.size).toBe(0)
  }
})

test('connects two frames when an arrow is drawn from one to the other', () => {
  const found: Recognised = { kind: 'arrow', from: { x: 108, y: 30 }, to: { x: 296, y: 34 } }
  const { board, made } = drawn(found, box('b_one', 0), box('b_two', 300))
  expect(made).toEqual([])
  expect([...board.view().reader.edges.values()]).toMatchObject([
    { from: { id: 'b_one', side: 'right' }, to: { id: 'b_two', side: 'left' }, line: 'straight' },
  ])
})

test('makes a drawn line or arrow a connector like the pen, held by a frame only where one is', () => {
  const [from, to] = [
    { x: 50, y: 40 },
    { x: 300, y: 200 },
  ]
  const { colour, width } = penOf(firstBrush)
  const edges = ({ board, made }: ReturnType<typeof drawn>) => {
    expect(made).toEqual([])
    return [...board.view().reader.edges.values()]
  }
  const arrow = drawn({ kind: 'arrow', from, to }, box('b_one', 0))
  expect(edges(arrow)).toMatchObject([{ from: { id: 'b_one', side: 'auto' }, to, colour, width }])
  expect(edges(arrow)[0]).not.toHaveProperty('toHead')
  void arrow.board.undo()
  expect(arrow.board.view().reader.edges.size).toBe(0)
  expect(edges(drawn({ kind: 'line', from, to }))).toMatchObject([{ from, to, colour, width, toHead: 'none' }])
  const inside = drawn({ kind: 'arrow', from: { x: 20, y: 20 }, to: { x: 80, y: 40 } }, box('b_one', 0))
  expect(edges(inside)).toMatchObject([{ from: { id: 'b_one' }, to: { x: 80, y: 40 } }])
})

test('keeps the colour and width of each pen apart', () => {
  const marker = withPen({ ...firstBrush, chosen: 1 }, { colour: '#11734a', width: 16 })
  expect(penOf(marker)).toMatchObject({ colour: '#11734a', width: 16 })
  expect(penOf({ ...marker, chosen: 0 })).toEqual(penOf(firstBrush))
  expect(penOf({ ...marker, chosen: 2 }).highlighter).toBe(true)
})

test('places several pictures in rows around a point without overlap', () => {
  const sizes = [
    [400, 200],
    [100, 400],
    [300, 300],
    [50, 50],
    [900, 100],
  ] as const
  const pictures = sizes.map(([across, down], i) => ({ name: `${i}.png`, upload: `u${i}`, across, down }))
  const boxes = placing(pictures, { x: 0, y: 0 }).flatMap((edit, i) => {
    const size = sizes[i]
    return edit.edit !== 'insertPicture' || size === undefined
      ? []
      : [{ x: edit.x, y: edit.y, width: edit.width, height: (edit.width * size[1]) / size[0] }]
  })
  expect(boxes).toHaveLength(5)
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
  expect(placing(pictures.slice(0, 1), { x: 10, y: 20 })).toMatchObject([{ x: -110, y: -40, width: 240 }])
  const table = { id: 'b_table', x: -180, y: -60, width: 360, height: 120 }
  const beside = placing(pictures, { x: 0, y: 0 }, [table]).flatMap((edit) =>
    edit.edit === 'insertPicture' ? [edit.x] : [],
  )
  expect(Math.min(...beside)).toBeGreaterThanOrEqual(180)
})

test('sends large pictures in batches that the server takes', () => {
  const picture = (bytes: number) => ({ name: '', upload: '', across: 1, down: 1, bytes })
  expect(inBatches([picture(10), picture(10), picture(10)])).toEqual([3])
  expect(inBatches(Array.from({ length: 7 }, () => picture(2 * 1024 * 1024)))).toEqual([3, 3, 1])
})

const photo = { kind: 'picture', type: 'image/png', data: 'AAAA', across: 400, down: 200 } as unknown as Parameters<
  typeof cropping
>[1]
const onBoard = { id: 'b_p', x: 100, y: 50, width: 200, height: 100 } as unknown as Parameters<typeof cropped>[0]
test('a side of a crop moves alone, and stops at the edge of the picture', () => {
  const whole = { x: 0, y: 0, width: 400, height: 200 }
  expect(cropDragged(whole, 'w', { x: 50, y: 99 }, whole)).toEqual({ x: 50, y: 0, width: 350, height: 200 })
  expect(cropDragged({ ...whole, height: 100 }, 's', { x: 99, y: 500 }, whole)).toEqual(whole)
  expect(cropDragged(whole, 'n', { x: 0, y: 900 }, whole)).toEqual({ x: 0, y: 192, width: 400, height: 8 })
})
test('keeping a crop only crops, and a crop that changed nothing changes nothing on the board', () => {
  const start = cropping('b_p', photo)
  expect(cropped(onBoard, start)).toEqual([])
  const part = { x: 100, y: 0, width: 300, height: 200 }
  expect(cropped(onBoard, { ...start, part })).toEqual([{ edit: 'setPicture', id: 'b_p', crop: part }])
})
test('a picture that is dragged behind its frame leaves the frame where it is', () => {
  const picture = { ...photo, crop: { x: 100, y: 50, width: 200, height: 100 } } as typeof photo
  const dragged = pictureDragged(cropping('b_p', picture), { x: 40, y: 900 })
  expect(dragged.part).toEqual({ x: 60, y: 0, width: 200, height: 100 })
  for (const style of [undefined, { degrees: 90 }, { flipX: true, degrees: 30 }])
    expect(cropped({ ...onBoard, style } as typeof onBoard, dragged)).toEqual([
      { edit: 'setPicture', id: 'b_p', crop: dragged.part },
      { edit: 'moveFrame', id: 'b_p', x: 100, y: 50 },
    ])
})
test('a drag on a turned or flipped picture goes the way of the finger', () => {
  const flipped = alongSides({ style: { flipX: true } } as typeof onBoard, { x: 10, y: 4 })
  expect(flipped).toEqual({ x: -10, y: 4 })
  const turned = alongSides({ style: { degrees: 90 } } as typeof onBoard, { x: 0, y: 10 })
  expect(turned.x).toBeCloseTo(10)
  expect(turned.y).toBeCloseTo(0)
})
test('keeps a crop inside the picture', () => {
  const whole = { x: 0, y: 0, width: 400, height: 200 }
  expect(cropDragged(whole, 'nw', { x: 50.4, y: 20 }, whole)).toEqual({ x: 50, y: 20, width: 350, height: 180 })
  expect(cropDragged(whole, 'se', { x: 900, y: -900 }, whole)).toEqual({ x: 0, y: 0, width: 400, height: 8 })
  const part = { x: 100, y: 50, width: 100, height: 100 }
  expect(cropDragged(part, 'nw', { x: 500, y: 500 }, whole)).toEqual({ x: 192, y: 142, width: 8, height: 8 })
  expect(cropDragged(part, undefined, { x: 900, y: -900 }, whole)).toEqual({ x: 300, y: 0, width: 100, height: 100 })
  const tiny = { x: 0, y: 0, width: 3, height: 3 }
  expect(cropDragged(tiny, 'se', { x: -2, y: -2 }, tiny)).toEqual(tiny)
})
