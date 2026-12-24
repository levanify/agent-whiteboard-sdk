import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  boards,
  describeBoard,
  type FontBook,
  inserting,
  isRefusal,
  loadFonts,
  pdf,
  pptx,
  type Refusal,
  readOffice,
  sheetsOf,
  vector,
} from '../index.ts'
import { insideFace } from '../model/face.ts'
import { box, presentation, words, xy } from './office/made-files.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
let id = 0
const next = () => `n${++id}`
/** Brings these shapes onto a new board, on one slide of 960 by 540. */
async function brought(shapes: string | Uint8Array) {
  const file = typeof shapes === 'string' ? await presentation([{ shapes }]) : shapes,
    read = value(await readOffice(file, {}, { fonts, next, picture: async (picture) => picture })),
    session = boards.create('Plan', {
      context: () => ({ ids: { next }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
    }),
    reader = () => value(session.reader)
  value(session.edit(inserting(read, 0, 0)))
  const drawn = () => [...reader().frames.values()].filter(({ style }) => style?.outline !== undefined)
  return { session, reader, drawn, read }
}

const yellow = '<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>',
  red = '<a:ln w="38100"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:ln>',
  at = (x: number, y: number) => `<a:pt x="${x}" y="${y}"/>`,
  square = (a: number, b: number) =>
    `<a:moveTo>${at(a, a)}</a:moveTo><a:lnTo>${at(b, a)}</a:lnTo><a:lnTo>${at(b, b)}</a:lnTo><a:lnTo>${at(a, b)}</a:lnTo><a:close/>`,
  path = (steps: string, about = '') => `<a:path w="100" h="100" ${about}>${steps}</a:path>`,
  free = (paths: string, { about = '', fill = yellow, line = red, body = '', guides = '' } = {}) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="7" name="F"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm ${about}>${xy(100, 100, 200, 100)}</a:xfrm><a:custGeom><a:avLst/><a:gdLst>${guides}</a:gdLst><a:pathLst>${paths}</a:pathLst></a:custGeom>${fill}${line}</p:spPr>${body}</p:sp>`

test('a drawn shape keeps its fill, its line, its text and its hole, and can be changed like any other', async () => {
  // Both squares go the same way round, which PowerPoint shows as a square with a hole.
  const { session, reader, drawn, read } = await brought(
      free(path(square(0, 100) + square(25, 75)), { body: words('Ring') }),
    ),
    [ring] = drawn()
  expect(read.leftOut).toEqual([])
  expect(ring).toMatchObject({
    label: 'Ring',
    style: { preset: 'rect', fill: '#ffcc00', borderColour: '#c00000', borderWidth: 4 },
  })
  const { x, y, width, height } = value(ring)
  // The line goes along the middle of the edge, so the frame is one line wider than the shape.
  expect([width, height]).toEqual([204, 104])
  expect(insideFace(value(ring), { x: x + 20, y: y + 20 })).toBe(true)
  expect(insideFace(value(ring), { x: x + width / 2, y: y + height / 2 })).toBe(false)

  const ids = [value(ring).id],
    before = [...reader().frames.values()]
  value(
    session.edit([
      { edit: 'restyleFrames', ids, set: { fill: '#00aa55', dash: 'dashed' } },
      { edit: 'moveFrame', id: value(ring).id, x: x + 50, y },
    ]),
  )
  expect(drawn()[0]).toMatchObject({
    x: x + 50,
    style: { fill: '#00aa55', dash: 'dashed', outline: ring?.style?.outline },
  })
  value(session.undo())
  expect([...reader().frames.values()]).toEqual(before)

  // Another shape takes the place of the drawn one, and undo brings that back.
  for (const edit of [
    { edit: 'convertFrames', ids, to: 'ellipse' },
    { edit: 'restyleFrames', ids, set: { preset: 'ellipse' } },
  ] as const) {
    value(session.edit([edit]))
    expect(reader().frames.get(value(ring).id)?.style).toMatchObject({ preset: 'ellipse', fill: '#ffcc00' })
    expect(drawn()).toEqual([])
    value(session.undo())
    expect([...reader().frames.values()]).toEqual(before)
  }
})

test('arcs, guides, mirrored paths and paths with fills of their own are drawn as they are', async () => {
  const guides = '<a:gd name="mid" fmla="*/ w 1 2"/>',
    wedge = `<a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo>${at(100, 0)}</a:lnTo><a:lnTo>${at(0, 100)}</a:lnTo><a:close/>`
  const plain = (await brought(free(path(wedge)))).drawn()[0],
    mirrored = (await brought(free(path(wedge), { about: 'flipH="1"' }))).drawn()[0]
  expect(plain?.style?.outline).toBe('M0 0L10000 0L0 10000Z')
  expect(mirrored?.style?.outline).toBe('M10000 0L0 0L10000 10000Z')

  // A round top from an arc, whose place comes from a guide. No size of its own: it counts in the units of the slide.
  const arch = await brought(
    free(
      '<a:path><a:moveTo><a:pt x="l" y="b"/></a:moveTo><a:arcTo wR="mid" hR="h" stAng="cd2" swAng="cd2"/><a:close/></a:path>',
      { guides },
    ),
  )
  const outline = value(arch.drawn()[0]?.style?.outline)
  expect(outline).toMatch(/^M0 10000C.* 5000 0C.* 10000 10000Z$/)

  // A filled part without a line and a line without a fill are two frames that stay together.
  const { drawn } = await brought(
    free(
      path(wedge, 'stroke="0"') +
        path(`<a:moveTo>${at(0, 50)}</a:moveTo><a:lnTo>${at(100, 50)}</a:lnTo>`, 'fill="none"'),
    ),
  )
  expect(drawn()).toMatchObject([
    { style: { fill: '#ffcc00', dash: 'none' } },
    { style: { fill: 'none', borderColour: '#c00000', outline: 'M0 5000L10000 5000' } },
  ])
  expect(new Set(drawn().map(({ group }) => group)).size).toBe(1)
  expect(drawn()[0]?.group).toBeDefined()
})

test('shapes that a board has no name for come as they look', async () => {
  const { read, drawn, reader } = await brought(
    `${box(2, 'Home', 0, 0, 100, 100, yellow, { form: 'actionButtonHome' })}${box(3, 'Sound', 200, 0, 100, 100, yellow, { form: 'actionButtonSound', line: red })}${box(4, 'Box', 400, 0, 100, 100, yellow, { form: 'wibble' })}${box(5, 'Star', 500, 0, 100, 100, yellow, { form: 'star5' })}${box(6, 'Leaning', 600, 0, 100, 50, yellow, { form: 'parallelogram', about: 'flipH="1"' })}`,
  )
  expect(read.leftOut).toEqual(['A shape of an unknown kind became a rectangle: wibble'])
  // The two buttons with their darker pictures, and the mirrored one. A star is a star.
  expect(drawn().length).toBeGreaterThanOrEqual(4)
  expect(new Set(drawn().map(({ style }) => style?.fill))).toContain('#cca300')
  expect([...reader().frames.values()].map(({ style }) => style?.preset)).toContain('star')
})

test('corners that are rounder or sharper than on a board come as they look, and a shadow is named', async () => {
  const round = (id: number, share: number, line = '') =>
    box(id, `R${id}`, id * 100, 20, 90, 60, yellow, {
      form: 'roundRect',
      handles: `<a:gd name="adj" fmla="val ${share}"/>`,
      line,
    })
  const { read, reader } = await brought(
    `${round(1, 16_667)}${round(2, 5_000)}${round(3, 30_000)}${round(4, 0)}${round(5, 50_000)}${round(6, 16_667, '<a:effectLst><a:outerShdw dist="9525"/></a:effectLst>')}`,
  )
  const boxes = [...reader().frames.values()].filter(({ style }) => style?.fill === '#ffcc00')
  expect(boxes.map(({ style }) => (style?.outline === undefined ? style?.preset : 'drawn'))).toEqual([
    ...['rounded', 'drawn', 'drawn', 'rect', 'terminator', 'rounded'],
  ])
  // A corner of 5% of the shorter side is 3 units of 60 high, which is 500 of the 10,000 of an outline.
  expect(boxes[1]?.style?.outline).toMatch(/^M0 500C/)
  expect(read.leftOut).toEqual(['Shadows and other effects are gone'])
})

test('a line that holds on to nothing is part of its slide and moves with it', async () => {
  const line = (more: string, about = '') =>
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="9" name="L"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm ${about}>${xy(100, 100, 200, 100)}</a:xfrm><a:prstGeom prst="line"/><a:ln w="19050"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill>${more}</a:ln></p:spPr></p:cxnSp>`
  const { session, drawn, read, reader } = await brought(line('', 'flipV="1"'))
  expect(read.connectors).toEqual([])
  expect(read.leftOut).toEqual([])
  expect(drawn()).toMatchObject([{ style: { fill: 'none', borderWidth: 2, outline: 'M0 10000L10000 0' } }])
  const slide = value([...reader().frames.values()].find(({ style }) => style?.preset === 'section')),
    here = value(describeBoard(reader()).frames.find(({ id }) => id === drawn()[0]?.id))
  value(session.edit([{ edit: 'moveFrame', id: slide.id, x: slide.x + 300, y: slide.y }]))
  const there = value(describeBoard(reader()).frames.find(({ id }) => id === drawn()[0]?.id))
  expect(there.parent).toBe(slide.id)
  expect([here.x, there.x]).toEqual([99, 399])

  // With a head it is a line of the board, which says so.
  const arrow = await brought(line('<a:tailEnd type="triangle"/>'))
  expect(arrow.read.connectors).toMatchObject([{ toHead: 'triangle' }])
  expect(arrow.read.leftOut).toEqual(['An arrow that holds on to nothing does not move with its slide'])
})

test('drawn shapes are in every export, and come back from PowerPoint as they were', async () => {
  const { reader, drawn } = await brought(free(path(square(0, 100) + square(25, 75)), { body: words('Ring') })),
    { sheets } = value(await sheetsOf(reader(), {}, 'frames')),
    [sheet] = sheets
  const { state, area } = value(sheet)
  expect(new TextDecoder().decode(value(vector(state, area, fonts)).bytes)).toMatch(/<path[^>]*fill="#ffcc00"/)
  expect(value(await pdf(sheets, 'Plan', fonts)).leftOut).toEqual([])
  const slides = value(await pptx(sheets, 'Plan', fonts)),
    [again] = (await brought(slides.bytes)).drawn(),
    [first] = drawn()
  expect(slides.leftOut).toEqual([])
  expect(again).toMatchObject({ label: 'Ring', style: { fill: '#ffcc00', borderColour: '#c00000' } })
  const { x, y, width, height } = value(again)
  expect(width / height).toBeCloseTo(value(first).width / value(first).height, 1)
  expect(insideFace(value(again), { x: x + width / 10, y: y + height / 10 })).toBe(true)
  expect(insideFace(value(again), { x: x + width / 2, y: y + height / 2 })).toBe(false)
})

test('an agent draws a shape of its own, reads it back, and hears what is wrong with it', async () => {
  const { session, reader } = await brought(box(2, 'A', 0, 0, 100, 100)),
    target = value([...reader().frames.values()].find(({ style }) => style?.preset === 'rect')).id,
    draw = (outline: string | null) => session.edit([{ edit: 'restyleFrames', ids: [target], set: { outline } }]),
    seen = (ids?: string[]) => value(describeBoard(reader(), ids && { ids }).frames.find(({ id }) => id === target))
  value(draw('M0 10000L5000 0L10000 10000Z'))
  expect(seen().style?.outline).toBe('M0 10000L5000 0L10000 10000Z')
  const long = `M0 0${'L10000 5000L0 9000'.repeat(40)}Z`
  value(draw(long))
  expect(seen().style?.outline).toBeUndefined()
  expect(seen()).toMatchObject({ ownOutline: expect.stringContaining('Ask for this frame by its ID') })
  expect(seen([target]).style?.outline).toBe(long)
  for (const wrong of ['', 'L0 0', 'M0 0', 'M0,0 L5,5', 'M0 0A1 1 0 0 0 5 5', 'M0 0L"/><script>'])
    expect(draw(wrong)).toMatchObject({ refused: 'invalid', message: expect.stringContaining('M0 10000L5000 0') })
  value(draw(null))
  expect(seen().style).not.toHaveProperty('outline')
})

test('a drawn shape that hangs out of its box, such as the tail of a callout, is not cut off', async () => {
  const drawing = (low: number) =>
    path(
      `<a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo>${at(100, 0)}</a:lnTo><a:lnTo>${at(0, low)}</a:lnTo><a:close/>`,
    )
  expect((await brought(free(drawing(100)))).drawn()[0]?.clip).toBe(true)
  expect((await brought(free(drawing(150)))).drawn()[0]?.clip).toBe(false)
})
