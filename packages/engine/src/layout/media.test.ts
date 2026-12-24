import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { base64 } from '../drawing/charts/base64.ts'
import { type FontBook, loadFonts } from '../drawing/fonts/font-book.ts'
import { type BoardEdit, board, boards, scene, vector } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { everyElement } from '../xml/element.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { readXml } from '../xml/read.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL('../../fonts/' + file, import.meta.url)))
})
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function bmp() {
  const image = new Uint8Array(62)
  image.set([66, 77, 62])
  image.set([54, 0, 0, 0, 40, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24, 0], 10)
  image.set([0, 0, 255, 255, 0, 0], 54)
  return image
}
function host(bytes?: Uint8Array) {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: (id: string) => (id === 'asset' ? bytes : undefined),
      now: '2026-01-01T00:00:00Z',
    }),
  }
}
const picture = {
  edit: 'insertPicture',
  upload: 'asset',
  x: 100,
  y: 50,
  width: 120,
  label: 'Two dots',
} satisfies BoardEdit
const resize = { edit: 'resizePicture', id: 'b_1', width: 200 } satisfies BoardEdit
const ink = {
  edit: 'drawStroke',
  colour: '#004488',
  width: 8,
  samples: [
    { x: 100, y: 100, pressure: 1 },
    { x: 110, y: 100, pressure: 1 },
    { x: 120, y: 100, pressure: 1 },
    { x: 130, y: 100, pressure: 0.5 },
    { x: 120, y: 100, pressure: 0.5 },
    { x: 120, y: 120, pressure: 0.5 },
  ],
} satisfies BoardEdit

test('resizes a moved picture proportionally and retains independent source bytes', () => {
  expect(board.listed('insertPicture')?.role).toBe('editor')
  const bytes = bmp(),
    session = boards.create('Photos', host(bytes))
  value(session.edit([picture]))
  bytes.fill(0)
  const before = session.save()
  value(session.edit([{ edit: 'moveFrame', id: 'b_1', x: 500, y: -60 }, resize]))
  const saved = value(session.save())
  const restored = value(boards.open(saved, host()))
  const art = value(boards.media(restored.reader, 'b_1'))
  expect(art.instructions).toMatchObject([{ kind: 'picture', frame: { x: 500, y: -60, width: 200, height: 100 } }])
  expect(art.bytes).toEqual(bmp())
  art.bytes?.fill(0)
  expect(value(boards.media(restored.reader, 'b_1')).bytes).toEqual(bmp())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(saved)
})

test('refuses absent and malformed uploads, lane distortion and a broken saved ratio', () => {
  expect(board.listed('resizePicture')?.role).toBe('editor')
  expect(boards.create('Empty', host()).edit([picture])).toMatchObject({ refused: 'invalid' })
  expect(boards.create('Broken', host(new Uint8Array(3))).edit([picture])).toMatchObject({ refused: 'invalid' })
  const session = boards.create('Photo', host(bmp()))
  value(session.edit([picture, { ...picture, x: 220 }]))
  const before = value(session.save())
  expect(
    session.edit([{ edit: 'resizeLane', lanes: ['b_1', 'b_2'], axis: 'x', index: 0, size: 130, minimum: 10 }]),
  ).toMatchObject({ refused: 'invalid' })
  expect(session.save()).toEqual(before)
  const damaged = textOfBytes(before).replace('"height":60', '"height":65')
  expect(boards.open(bytesOfText(damaged), host())).toMatchObject({ refused: 'invalid' })
})

test('keeps six editable points while simplifying only redundant constant pressure segments', () => {
  expect(board.listed('drawStroke')?.role).toBe('editor')
  const session = boards.create('Ink', host())
  const before = session.save()
  value(session.edit([ink]))
  const saved = value(session.save())
  const art = value(boards.media(session.reader, 'b_1'))
  expect(art.samples).toEqual(ink.samples)
  expect(art.instructions).toMatchObject([
    { kind: 'path', stroke: { width: 8 } },
    { kind: 'path', stroke: { width: 6 } },
    { kind: 'path', stroke: { width: 4 } },
    { kind: 'path', stroke: { width: 4 } },
  ])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(saved)
  expect(boards.media(value(boards.open(saved, host())).reader, 'b_1')).toEqual(art)
})

test('moves the ink source, edits local pressure and refuses locked or malformed strokes', () => {
  expect(board.listed('setInkPoint')?.role).toBe('editor')
  const session = boards.create('Ink', host())
  expect(
    session.edit([
      {
        ...ink,
        samples: [
          { x: 1, y: 2, pressure: 0 },
          { x: 2, y: 3, pressure: 1 },
        ],
      },
    ]),
  ).toMatchObject({ refused: 'invalid' })
  expect(
    session.edit([
      {
        ...ink,
        samples: [
          { x: 1, y: 2, pressure: 1 },
          { x: 1, y: 2, pressure: 1 },
        ],
      },
    ]),
  ).toMatchObject({ refused: 'invalid' })
  value(session.edit([ink]))
  const point = { edit: 'setInkPoint', id: 'b_1', index: 1, x: 14, y: 4, pressure: 0.25 } satisfies BoardEdit
  value(session.edit([{ edit: 'moveFrame', id: 'b_1', x: 200, y: 300 }, point]))
  expect(value(boards.media(session.reader, 'b_1')).samples?.at(1)).toEqual({ x: 214, y: 304, pressure: 0.25 })
  expect(session.edit([{ ...point, x: -1 }])).toMatchObject({ refused: 'invalid' })
  value(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }]))
  expect(session.edit([point])).toMatchObject({ refused: 'locked' })
  expect(scene(session.reader)).toHaveLength(1)
})

test('exports original bitmap bytes and rounded pressure paths as SVG', () => {
  expect(board.listed('drawStroke')?.role).toBe('editor')
  const session = boards.create('Media', host(bmp()))
  value(session.edit([picture, ink]))
  const output = value(vector(session.reader, { x: 50, y: 10, width: 300, height: 200 }, fonts))
  const elements = [...everyElement(readXml(textOfBytes(output.bytes)))]
  expect(elements.find((e) => e.name === 'image')?.attributes['href']).toBe('data:image/bmp;base64,' + base64(bmp()))
  expect(elements.filter((e) => e.name === 'path' && e.attributes['stroke-linecap'] === 'round')).toHaveLength(4)
})
