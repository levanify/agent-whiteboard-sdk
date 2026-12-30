import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { Zip } from '../import/office/unzip.ts'
import {
  type BoardEdit,
  boards,
  describeBoard,
  isRefusal,
  loadFonts,
  type Preset,
  pptx,
  type Refusal,
  readOffice,
  routeEach,
  type ShapeKind,
  scene,
  shapeKinds,
  sheetsOf,
} from '../index.ts'
import { there } from '../there.testing.ts'
import { insideFace } from './face.ts'
import { corners, presets, shapeIn } from './shape.ts'
import { firstStyle } from './style.ts'

function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
const kindOf = (preset: Preset): ShapeKind => shapeKinds[preset]
let id = 0
function open(edits: readonly unknown[]) {
  const session = boards.create('Shapes', {
    context: () => ({
      ids: { next: () => `n${++id}` },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit(edits as BoardEdit[]))
  return { session, reader: () => value(session.reader) }
}
const size = (preset: Preset) =>
  kindOf(preset).isTall ? { width: 60, height: 160 } : { width: 160, height: kindOf(preset).isSquare ? 160 : 100 }
const adding = (preset: Preset, at: number, look: object = {}) => [
  { edit: 'addFrame', id: `b_${preset}`, x: at * 400, y: 0, ...size(preset), label: '', clip: false },
  { edit: 'styleFrame', id: `b_${preset}`, ...firstStyle(preset), ...look },
]
/** How far a point is from the nearest piece of an outline. */
function away(preset: Preset, x: number, y: number): number {
  const { width, height } = size(preset),
    { outlines } = shapeIn({ preset }, width, height)
  let least = Infinity
  for (const { d } of outlines)
    for (const part of corners(d))
      for (const [i, [ax, ay]] of part.entries()) {
        const [bx, by] = part[(i + 1) % part.length] ?? [ax, ay],
          long = (bx - ax) ** 2 + (by - ay) ** 2,
          share = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long))
        least = Math.min(least, Math.hypot(ax + share * (bx - ax) - x, ay + share * (by - ay) - y))
      }
  return least
}

test('a line meets the outline of every shape, on each of its sides', () => {
  const sides = ['left', 'right', 'top', 'bottom'] as const,
    ways = ['straight', 'elbow', 'curved'] as const
  const { reader } = open(
    presets.flatMap((preset, at) => [
      ...adding(preset, at),
      ...sides.map((side, i) => ({
        edit: 'connectFrames',
        id: `e_${preset}${side}`,
        from: { id: `b_${preset}`, side },
        to: { x: at * 400 + there([-200, 350, 80, 80][i]), y: [50, 50, -200, 400][i] },
        line: ways[(at + i) % 3],
      })),
    ]),
  )
  const frames = new Map(scene(reader()).map((frame) => [String(frame.id), frame])),
    floating: string[] = []
  for (const { edge, path } of routeEach(reader().edges.values(), scene(reader()))) {
    if (isRefusal(path) || !('id' in edge.from)) throw new Error('No way')
    const frame = value(frames.get(edge.from.id)),
      preset = value(frame.style?.preset),
      [first] = path.points,
      far = away(preset, value(first).x - frame.x, value(first).y - frame.y)
    expect(path.origin, edge.id).toEqual(first)
    // It ends beside the two bars of an equals sign, between them.
    if (far > (preset === 'equalsSign' ? 12 : 1)) floating.push(`${edge.id} ${far.toFixed(1)}`)
  }
  expect(floating).toEqual([])
})
test('a line stays with a shape that is turned, flipped or made another one', () => {
  const start = (preset: Preset, side: string, look: object = {}) => {
    const { reader } = open([
      ...adding(preset, 0, look),
      { edit: 'connectFrames', from: { id: `b_${preset}`, side }, to: { x: 900, y: 50 }, line: 'elbow' },
    ])
    const [routed] = routeEach(reader().edges.values(), scene(reader()))
    if (routed === undefined || isRefusal(routed.path)) throw new Error('No way')
    return [Math.round(routed.path.origin.x), Math.round(routed.path.origin.y)]
  }
  // The slanted side of this triangle is halfway in at half its height.
  expect(start('rightTriangle', 'right')).toEqual([80, 50])
  expect(start('rightTriangle', 'right', { flipX: true })).toEqual([160, 50])
  expect(start('rightTriangle', 'left', { flipX: true })).toEqual([80, 50])
  expect(start('rightTriangle', 'left', { degrees: 180 })).toEqual([80, 50])
  // On its side, a heart has its notch to the right.
  const [notch] = start('heart', 'top').slice(1)
  expect(notch).toBeGreaterThan(25)
  expect(start('heart', 'right', { degrees: 90 })).toEqual([160 - (notch ?? 0), 80])

  const { session, reader } = open([
      ...adding('rect', 0),
      { edit: 'connectFrames', id: 'e_1', from: { id: 'b_rect', side: 'right' }, to: { x: 900, y: 50 } },
    ]),
    x = () => {
      const [routed] = routeEach(reader().edges.values(), scene(reader()))
      return routed === undefined || isRefusal(routed.path) ? undefined : Math.round(routed.path.origin.x)
    }
  expect(x()).toBe(160)
  value(session.edit([{ edit: 'convertFrames', ids: ['b_rect'], to: 'rightTriangle' }] as unknown as BoardEdit[]))
  expect(x()).toBe(80)
  expect(describeBoard(reader())).toMatchObject({ frames: [{ style: { preset: 'rightTriangle' } }] })
  value(session.undo())
  expect(x()).toBe(160)
})
test('what is empty in the middle can still be pressed there, and a line of a shape has no fill at first', () => {
  const inMiddle = (preset: Preset) =>
    insideFace(value(scene(open(adding(preset, 0)).reader())[0]), { x: size(preset).width / 2, y: 50 })
  for (const preset of ['ring', 'pictureFrame', 'braces', 'arc', 'arrowCircular'] as const)
    expect(inMiddle(preset), preset).toBe(true)
  for (const preset of presets)
    expect(firstStyle(preset).fill === 'none', preset).toBe(preset === 'text' || kindOf(preset).isOpen === true)
})
test('PowerPoint gets every shape as its own, and gives it back', async () => {
  const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url))),
    { reader } = open(
      presets.flatMap((preset, at) =>
        adding(preset, at % 40).map((edit, i) =>
          i === 0 ? { ...edit, y: Math.floor(at / 40) * 400, label: preset } : edit,
        ),
      ),
    ),
    sheets = value(await sheetsOf(reader(), {}, 'one')),
    made = value(await pptx(sheets.sheets, 'Shapes', fonts))
  expect(made.leftOut).toEqual([])
  const slide = new TextDecoder().decode(value(await new Zip(made.bytes).read('ppt/slides/slide1.xml')))
  for (const preset of presets) expect(slide, preset).toContain(`prst="${kindOf(preset).drawn}"`)

  const back = value(
      await readOffice(made.bytes, {}, { fonts, next: () => `n${++id}`, picture: async (picture) => picture }),
    ),
    found = new Map<string, (typeof back.frames)[number]['style']>(
      back.frames.map((frame) => [frame.label, frame.style]),
    )
  const lost = presets.filter((preset) => {
    const { drawn, tall } = kindOf(preset)
    // These are drawn alike, or have their tail inside the frame here and outside it there.
    if (drawn === 'rect' || preset === 'code' || preset === 'section' || tall !== undefined) return false
    return found.get(preset)?.preset !== preset
  })
  expect(lost).toEqual([])
}, 60_000)
