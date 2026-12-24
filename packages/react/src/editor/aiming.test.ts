import { extentOf, isRefusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { readied } from './aiming.ts'
import type { Command } from './frame-properties.tsx'
import { placing as pictures, sizeTogether } from './picture-steps.ts'
import { aimed, placing } from './placing.ts'
import type { Kind } from './steps.ts'

const free = { others: [], reach: 7, grid: false }
function board() {
  const made = new MemoryBoard(),
    frames = () => scene(made.view().reader)
  const send = (edits: readonly Command[]): boolean => {
    const failure = made.edit(edits)
    if (failure !== undefined) throw new Error(failure.refusal.message)
    return true
  }
  /** Drags from one place to another with the tool of this kind out. */
  const draw = (kind: Kind, width: number, height: number) => {
    const stroke = { from: { x: 100, y: 200 }, to: { x: 100 + width, y: 200 + height } },
      { box } = aimed(kind, { ...stroke, isEven: false, fromMiddle: false }, free)
    const { id, edits } = placing(kind, box, { frames: frames(), blocked: new Set() })
    send(edits)
    return { id, box, frame: frames().find((frame) => frame.id === id) }
  }
  return { made, frames, send, draw }
}

test('a table, a schedule, a mind map, code and swimlanes get the size that somebody draws', () => {
  for (const kind of ['table', 'schedule', 'mindMap', 'code', 'swimlanes', 'swimlanesDown'] as const) {
    const { frame } = board().draw(kind, 700, 500)
    expect(frame, kind).toMatchObject({ x: 100, y: 200, width: 700, height: 500 })
  }
})
test('the columns and rows of a drawn table fill it, and lanes are as wide as each other', () => {
  const { frame } = board().draw('table', 600, 328)
  expect(frame?.matrix?.columns.map(({ width }) => width)).toEqual([200, 200, 200])
  expect(frame?.matrix?.rows.map(({ height }) => height)).toEqual([100, 100, 100])
  const lanes = board()
  lanes.draw('swimlanes', 700, 540)
  const sizes = lanes.frames().flatMap(({ lane, height }) => (lane === undefined ? [] : [height]))
  expect(new Set(sizes).size).toBe(1)
  expect(sizes).toHaveLength(3)
})
test('a drawn chart and its numbers fill the box together', () => {
  const here = board(),
    { frame } = here.draw('chart', 1840, 450),
    numbers = here.frames().find((one) => one.matrix !== undefined)
  expect(numbers).toMatchObject({ x: 100, y: 200, width: 720, height: 234 })
  expect(frame).toMatchObject({ x: 900, y: 200, width: 1040, height: 450 })
})
test('nobody draws a table too small to read, and a click still gives the usual size', () => {
  for (const kind of ['table', 'schedule', 'mindMap', 'chart', 'swimlanes', 'swimlanesDown'] as const) {
    const { box, frame } = board().draw(kind, 5, 5)
    expect(Math.min(box.width, box.height), kind).toBeGreaterThanOrEqual(40)
    expect(frame, kind).toBeDefined()
  }
  const click = { from: undefined, to: { x: 500, y: 500 }, isEven: false, fromMiddle: false }
  expect(aimed('table', click, free).box).toMatchObject({ width: 360, height: 124 })
})
test('a diagram and a link go where somebody points, and to the middle without a pointer', () => {
  const steps = {
    Diagram: { edit: 'importFlow', x: 0, y: 0, source: 'flowchart LR; A[Draft] --> B[Ready]' },
    Link: { edit: 'insertLink', x: 0, y: 0, address: 'https://example.com', title: 'Plan' },
  } as const
  for (const [name, step] of Object.entries(steps)) {
    for (const isPointed of [true, false]) {
      const { frames, send } = board(),
        looked: unknown[] = []
      const ready = readied(name, `Add ${name}`, step, {
        center: { x: 1000, y: 1000 },
        frames: [],
        send,
        look: (box) => looked.push(box),
      })
      if (ready === undefined) throw new Error('It can be added')
      expect(isPointed ? ready.put({ x: -300, y: 40 }) : ready.middle()).toBe(true)
      const boxes = frames().map(extentOf),
        [left, top] = [Math.min(...boxes.map(({ x }) => x)), Math.min(...boxes.map(({ y }) => y))]
      const right = Math.max(...boxes.map(({ x, width }) => x + width))
      if (isPointed) expect([Math.round(left), Math.round(top)]).toEqual([-300, 40])
      else expect(Math.abs((left + right) / 2 - 1000)).toBeLessThan(2)
      expect(looked).toHaveLength(isPointed ? 0 : 1)
      expect(ready.size.width).toBeCloseTo(right - left, 0)
    }
  }
})
test('what the board does not take is not ready, so that the board says why', () => {
  const step = { edit: 'importFlow', x: 0, y: 0, source: 'no diagram' } as const,
    center = { x: 0, y: 0 }
  expect(readied('Diagram', 'Import', step, { center, frames: [], send: () => true, look: () => {} })).toBeUndefined()
})
test('pictures have one size together, whose corner goes where somebody points', () => {
  const three = [1, 2, 3].map((n) => ({ name: `${n}`, upload: `u_${n}`, across: 400, down: 200 })),
    { width, height } = sizeTogether(three),
    edits = pictures(three, { x: 50 + width / 2, y: 70 + height / 2 })
  const at = edits.map((edit) => (edit.edit === 'insertPicture' ? [edit.x, edit.y] : []))
  expect(at[0]).toEqual([50, 70])
  expect(isRefusal(at)).toBe(false)
})
