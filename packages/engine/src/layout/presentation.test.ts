import { expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  drawnExtent,
  extentOf,
  partsOf,
  routes,
  scene,
  slidesOf,
  stepBack,
  stepOn,
} from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { there } from '../there.testing.ts'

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
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
function setup() {
  const session = boards.create('Brief', host())
  const frame = {
    edit: 'addFrame',
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    label: 'Scene',
    clip: true,
  } satisfies BoardEdit
  value(
    session.edit([
      frame,
      { ...frame, x: 400 },
      { ...frame, width: 40 },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_1' },
    ]),
  )
  return session
}
const slides = (session: ReturnType<typeof setup>) => slidesOf(scene(session.reader)).map((slide) => slide.id)

test('without an order, the slides are the top-level frames as one reads them', () => {
  const session = setup()
  const at = { edit: 'addFrame', width: 200, height: 100, label: '', clip: true } as const
  value(
    session.edit([
      { ...at, id: 'b_below', x: 0, y: 300 },
      { ...at, id: 'b_lower', x: 900, y: 20 },
      { ...at, id: 'b_note', x: 410, y: 10, width: 50, height: 50 },
    ]),
  )
  // The note lies on the second slide, so it is part of that one.
  expect(slides(session)).toEqual(['b_1', 'b_2', 'b_lower', 'b_below'])
  value(session.edit([{ edit: 'hideFrame', id: 'b_2', hidden: true }]))
  expect(slides(session)).toEqual(['b_1', 'b_note', 'b_lower', 'b_below'])
})

test('on a board with sections these are the slides, and a box beside them is not one', () => {
  const session = setup(),
    section = { preset: 'section', fill: '#ffffff', colour: '#192738', size: 20, bold: true, italic: false } as const
  value(
    session.edit([
      { edit: 'styleFrame', id: 'b_2', ...section },
      { edit: 'addFrame', id: 'b_part', x: 0, y: 300, width: 200, height: 100, label: 'Second part', clip: true },
      { edit: 'styleFrame', id: 'b_part', ...section },
    ]),
  )
  expect(slides(session)).toEqual(['b_2', 'b_part'])
  value(session.edit([{ edit: 'arrangeSlides', slides: ['b_1', 'b_part'] }]))
  expect(slides(session)).toEqual(['b_1', 'b_part'])
  value(session.edit([{ edit: 'arrangeSlides', slides: [] }]))
  value(session.edit([{ edit: 'hideFrame', id: 'b_2', hidden: true }]))
  expect(slides(session)).toEqual(['b_part'])
})

test('the chosen order is kept, saved, undone and survives a slide that is deleted and brought back', () => {
  expect(board.listed('arrangeSlides')?.role).toBe('editor')
  const session = setup()
  value(session.edit([{ edit: 'addFrame', id: 'b_c', x: 0, y: 300, width: 9, height: 9, label: '', clip: true }]))
  const before = session.save()
  value(session.edit([{ edit: 'arrangeSlides', slides: ['b_c', 'b_2'] }]))
  expect(slides(session)).toEqual(['b_c', 'b_2'])
  value(session.edit([{ edit: 'arrangeSlides', slides: ['b_2', 'b_1', 'b_c'] }]))
  expect(slides(value(boards.open(value(session.save()), host())))).toEqual(['b_2', 'b_1', 'b_c'])
  value(session.edit([{ edit: 'deleteFrame', id: 'b_c' }]))
  expect(slides(session)).toEqual(['b_2', 'b_1'])
  value(session.undo())
  expect(slides(session)).toEqual(['b_2', 'b_1', 'b_c'])
  value(session.undo())
  expect(slides(session)).toEqual(['b_c', 'b_2'])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'arrangeSlides', slides: ['b_1'] }]))
  value(session.edit([{ edit: 'arrangeSlides', slides: [] }]))
  expect(session.save()).toEqual(before)
  expect(session.edit([{ edit: 'arrangeSlides', slides: ['b_3'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'arrangeSlides', slides: ['b_1', 'b_1'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'arrangeSlides', slides: ['b_gone'] }])).toMatchObject({ refused: 'deleted' })
})

test('notes and staging are kept with the slide and can be undone', () => {
  const session = setup(),
    before = session.save()
  value(session.edit([{ edit: 'setSlide', id: 'b_1', notes: 'Say hello', staged: true }]))
  value(session.edit([{ edit: 'setSlide', id: 'b_1', staged: false }]))
  expect(scene(session.reader)[0]).toMatchObject({ speakerNotes: 'Say hello' })
  value(session.undo())
  expect(scene(session.reader)[0]).toMatchObject({ speakerNotes: 'Say hello', staged: true })
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  value(session.edit([{ edit: 'setSlide', id: 'b_1', notes: ' ', staged: false }]))
  expect(session.save()).toEqual(before)
})

test('a staged slide shows its parts one by one, and going back takes them away again', () => {
  const session = setup()
  const at = { edit: 'addFrame', width: 20, height: 20, label: '', clip: true } as const
  value(
    session.edit([
      { ...at, id: 'b_loose', x: 100, y: 10 },
      { ...at, id: 'b_outside', x: 190, y: 10 },
      { edit: 'setSlide', id: 'b_1', staged: true },
      { edit: 'arrangeSlides', slides: ['b_1', 'b_2'] },
    ]),
  )
  const frames = scene(session.reader),
    counts = slidesOf(frames).map((slide) => partsOf(slide, frames).length)
  expect(partsOf(there(frames.find((one) => String(one.id) === 'b_1')), frames)).toEqual(['b_3', 'b_loose'])
  expect(counts).toEqual([2, 0])
  const walk = [{ at: 0, shown: 0 }]
  for (let next = stepOn(counts, there(walk[0])); next !== undefined; next = stepOn(counts, next)) walk.push(next)
  expect(walk).toEqual([
    { at: 0, shown: 0 },
    { at: 0, shown: 1 },
    { at: 0, shown: 2 },
    { at: 1, shown: 0 },
  ])
  const back = []
  for (let last = stepBack(counts, there(walk.at(-1))); last !== undefined; last = stepBack(counts, last))
    back.push(last)
  expect(back).toEqual(walk.slice(0, -1).reverse())
})

test('a mind map is shown with all of its branches', () => {
  const session = setup()
  value(session.edit([{ edit: 'addBranch', id: 'b_2', parent: null, position: 0, label: 'Far out' }]))
  const map = there(scene(session.reader).find((frame) => String(frame.id) === 'b_2'))
  expect(extentOf(map)).toEqual({ x: 400, y: 0, width: 424, height: 100 })
})

test('a board saved before there were slides opens, saves as it was and can be put in order', () => {
  const box = { parent: null, locked: false, clip: false, y: 0, width: 100, height: 50 }
  const frames = [
    { ...box, id: 'b_1', label: 'Second', x: 200 },
    { ...box, id: 'b_2', label: 'First', x: 0 },
  ]
  const saved = new TextEncoder().encode(JSON.stringify({ version: 1, title: 'Old', frames }))
  const session = value(boards.open(saved, host()))
  const names = () => slidesOf(scene(there(session.reader))).map(({ label }) => label)
  const before = value(session.save())
  expect(new TextDecoder().decode(before)).not.toMatch(/slide|speakerNotes|staged|group/)
  expect(names()).toEqual(['First', 'Second'])
  value(session.edit([{ edit: 'arrangeSlides', slides: ['b_1', 'b_2'] }]))
  expect(names()).toEqual(['Second', 'First'])
  value(session.undo())
  expect(value(session.save())).toEqual(before)
})

test('the extent of a board has the title of a section, the branches of a mind map and loose lines in it', () => {
  const session = boards.create('Plan', host())
  const all = () => drawnExtent(scene(session.reader), value(routes(session.reader)))
  expect(all()).toBeUndefined()
  const style = { fill: '#ffffff', colour: '#192738', size: 20, bold: true, italic: false } as const
  value(
    session.edit([
      { edit: 'addFrame', x: 0, y: 0, width: 200, height: 100, label: 'Topic', clip: true },
      { edit: 'styleFrame', id: 'b_1', preset: 'section', ...style },
    ]),
  )
  expect(all()).toEqual({ x: 0, y: -31, width: 200, height: 131 })
  value(
    session.edit([
      { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'First' },
      { edit: 'addBranch', id: 'b_1', parent: null, position: 1, label: 'Second' },
    ]),
  )
  // The branches stand to the right, 168 wide around 340.
  expect(all()).toMatchObject({ x: 0, y: -31, width: 424 })
  value(session.edit([{ edit: 'connectFrames', from: { x: -300, y: 50 }, to: { x: -100, y: 900 } }]))
  const box = all()
  expect(box?.x).toBeLessThan(-300)
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(900)
})

test('slides are found quickly on a board with thousands of frames', () => {
  const frames = Array.from({ length: 5_000 }, (_, index) => ({
    id: `b_${index}` as `b_${string}`,
    parent: null,
    x: (index % 70) * 300,
    y: Math.floor(index / 70) * 200,
    width: index === 71 ? 20 : 240,
    height: index === 71 ? 20 : 140,
  }))
  const all = [...frames, { ...frames[0], id: 'b_on' as const, x: 310, y: 210, width: 9, height: 9 }]
  const slides = slidesOf(all as unknown as Parameters<typeof slidesOf>[0])
  expect(slides).toHaveLength(5_000)
  expect(slides.map((slide) => String(slide.id))).not.toContain('b_on')
})
