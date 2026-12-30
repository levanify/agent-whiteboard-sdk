import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { base64 } from '../drawing/charts/base64.ts'
import { type FontBook, loadFonts } from '../drawing/fonts/font-book.ts'
import { artworkPaint, type BoardEdit, board, boards, describeBoard, eraser, vector } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { there } from '../there.testing.ts'
import { everyElement, textOf } from '../xml/element.ts'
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
/** Enough of a bitmap for its size to be read. */
function bmp(across: number, down: number) {
  const image = new Uint8Array(62),
    view = new DataView(image.buffer)
  image.set([66, 77, 62])
  image.set([54, 0, 0, 0, 40, 0, 0, 0], 10)
  view.setInt32(18, across, true)
  view.setInt32(22, down, true)
  return image
}
const uploads = new Map([
  ['wide', bmp(400, 200)],
  ['square', bmp(100, 100)],
])
function host() {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: (id: string) => uploads.get(id),
      now: '2026-01-01T00:00:00Z',
    }),
  }
}
const picture = {
  edit: 'insertPicture',
  upload: 'wide',
  x: 100,
  y: 50,
  width: 200,
  label: 'harbour.png',
} satisfies BoardEdit
function withPicture(...more: readonly BoardEdit[]) {
  const session = boards.create('Pictures', host())
  value(session.edit([picture, ...more]))
  return session
}
type Session = ReturnType<typeof withPicture>
/** Does the edit, and checks that undo and redo give the same bytes, and that they open again. */
function done(session: Session, ...edits: readonly BoardEdit[]) {
  const before = session.save()
  value(session.edit(edits))
  const after = value(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
  expect(value(boards.open(after, host())).save()).toEqual(after)
  return there(describeBoard(there(session.reader)).frames.at(-1))
}
const drawing = (session: Session) =>
  readXml(textOfBytes(value(vector(session.reader, { x: 0, y: 0, width: 800, height: 600 }, fonts)).bytes))

test('crops a picture in place, keeps the whole of it, and goes back to it', () => {
  const session = withPicture()
  const crop = { x: 100, y: 50, width: 200, height: 100 }
  expect(done(session, { edit: 'setPicture', id: 'b_1', crop })).toMatchObject({
    x: 150,
    y: 75,
    width: 100,
    height: 50,
    picture: { across: 400, down: 200, crop },
  })
  const shown = [...everyElement(drawing(session))].find(
    (e) => e.name === 'svg' && e.attributes['viewBox'] !== '0 0 800 600',
  )
  expect(shown?.attributes).toMatchObject({ viewBox: '100 50 200 100', width: '100', height: '50' })
  expect(value(boards.media(session.reader, 'b_1'))).toMatchObject({
    bytes: bmp(400, 200),
    instructions: [{ crop: { left: 0.25, top: 0.25, right: 0.25, bottom: 0.25 } }],
  })
  expect(done(session, { edit: 'resizePicture', id: 'b_1', width: 300 })).toMatchObject({ width: 300, height: 150 })
  expect(done(session, { edit: 'setPicture', id: 'b_1', crop: null })).toMatchObject({
    width: 600,
    height: 300,
    x: 0,
    y: 0,
  })
})

test('keeps what still shows in place when a turned picture is cropped', () => {
  const session = withPicture()
  value(
    session.edit([
      {
        edit: 'styleFrame',
        id: 'b_1',
        preset: 'rect',
        fill: '#ffffff',
        colour: '#000000',
        size: 14,
        bold: false,
        italic: false,
        degrees: 90,
      },
    ]),
  )
  // Turned a quarter to the right, the left half of the picture is its upper half on the board.
  const { x, y, width, height } = done(session, {
    edit: 'setPicture',
    id: 'b_1',
    crop: { x: 0, y: 0, width: 200, height: 200 },
  })
  expect([x + width / 2, y + height / 2]).toEqual([200, 50])
})

test('keeps what still shows in place when a flipped picture is cropped', () => {
  const session = withPicture()
  done(session, { edit: 'flipFrames', ids: ['b_1'], axis: 'x' })
  // The left half of the file is what people see on the right.
  const crop = { x: 0, y: 0, width: 200, height: 200 }
  expect(done(session, { edit: 'setPicture', id: 'b_1', crop })).toMatchObject({
    x: 200,
    y: 50,
    width: 100,
    height: 100,
  })
})

test('refuses a crop outside the picture and anything that is not a picture', () => {
  const session = withPicture({ edit: 'addFrame', x: 0, y: 0, width: 10, height: 10, label: '', clip: true })
  const before = session.save()
  expect(
    session.edit([{ edit: 'setPicture', id: 'b_1', crop: { x: 300, y: 0, width: 200, height: 100 } }]),
  ).toMatchObject({
    refused: 'invalid',
    message: 'Crop inside the picture, which is 400 by 200 dots',
  })
  expect(session.edit([{ edit: 'setPicture', id: 'b_2', corner: 4 }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'replacePicture', id: 'b_1', upload: 'nothing' }])).toMatchObject({ refused: 'invalid' })
  value(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }]))
  expect(session.edit([{ edit: 'setPicture', id: 'b_1', corner: 4 }])).toMatchObject({ refused: 'locked' })
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('rounds corners, draws a border and says what a picture shows', () => {
  const session = withPicture()
  const border = { colour: '#102040', width: 6 }
  expect(done(session, { edit: 'setPicture', id: 'b_1', corner: 12, border, alt: ' Boats < at dusk ' })).toMatchObject({
    picture: { corner: 12, border, alt: 'Boats < at dusk' },
  })
  const elements = [...everyElement(drawing(session))]
  expect(elements.find((e) => e.attributes['stroke'] === '#102040')?.attributes).toMatchObject({
    x: '3',
    width: '194',
    rx: '9',
    'stroke-width': '6',
  })
  expect(elements.find((e) => e.name === 'clipPath' && e.attributes['id'] === 'art_b_1')).toBeDefined()
  const image = elements.find((e) => e.name === 'image')
  expect(image?.attributes['aria-label']).toBe('Boats < at dusk')
  expect(image === undefined ? '' : textOf(image)).toBe('Boats < at dusk')
  expect(describeBoard(there(session.reader), { text: 'boats' }).frames).toHaveLength(1)
  const plain = done(session, { edit: 'setPicture', id: 'b_1', corner: 0, border: null, alt: null })
  expect((plain as { picture: object }).picture).toEqual({ type: 'image/bmp', across: 400, down: 200 })
})

test('replaces a picture and keeps its place, look and connectors', () => {
  const session = withPicture(
    { edit: 'addFrame', x: 500, y: 50, width: 100, height: 100, label: 'Next', clip: true },
    { edit: 'connectFrames', from: { id: 'b_1', side: 'right' }, to: { id: 'b_2', side: 'left' }, label: '' },
    { edit: 'setPicture', id: 'b_1', corner: 8, crop: { x: 0, y: 0, width: 200, height: 100 }, alt: 'Boats' },
  )
  const edit = { edit: 'replacePicture', id: 'b_1', upload: 'square' } satisfies BoardEdit
  done(session, edit)
  const item = there(there(session.reader).frames.values().next().value)
  expect(item).toMatchObject({ x: 100, y: 50, width: 100, height: 100, label: 'harbour.png' })
  expect(item.artwork).toEqual({
    kind: 'picture',
    type: 'image/bmp',
    across: 100,
    down: 100,
    data: base64(bmp(100, 100)),
    corner: 8,
  })
  expect(there(session.reader).edges.size).toBe(1)
})

test('carries only the new picture in a replacement, and none in a change of its look', () => {
  const session = withPicture()
  const old = base64(bmp(400, 200))
  const { reader } = session
  const context = host().context()
  const recorded = (name: string, input: unknown) => {
    const ready = there(board.listed(name)).prepare(there(reader), input, context)
    if (isRefusal(ready)) throw new Error(ready.message)
    return JSON.stringify(ready.recorded)
  }
  expect(recorded('setPicture', { id: 'b_1', corner: 4 })).not.toContain(old)
  expect(recorded('replacePicture', { id: 'b_1', upload: 'square' })).not.toContain(old)
})

const ink = {
  edit: 'drawStroke',
  colour: '#ffe27a',
  width: 10,
  samples: [
    { x: 100, y: 100, pressure: 1 },
    { x: 200, y: 100, pressure: 1 },
    { x: 200, y: 200, pressure: 1 },
    { x: 100, y: 200, pressure: 0.5 },
  ],
} satisfies BoardEdit

test('draws a highlighter as one see-through group of curves', () => {
  const session = boards.create('Ink', host())
  expect(done(session, { ...ink, highlighter: true, smooth: true })).toMatchObject({
    stroke: { colour: '#ffe27a', width: 10, highlighter: true, points: 4 },
  })
  const group = [...everyElement(drawing(session))].find((e) => e.attributes['opacity'] !== undefined)
  expect(group?.attributes['opacity']).toBe('0.4')
  expect(group?.children.map((path) => (typeof path === 'string' ? path : path.attributes))).toMatchObject([
    { d: 'M5 5Q105 5 105 55Q105 105 55 105', 'stroke-width': '10' },
    { d: 'M55 105L5 105', 'stroke-width': '5' },
  ])
  expect(value(boards.media(session.reader, 'b_1')).instructions).toMatchObject([{ kind: 'group', opacity: 0.4 }])
})

test('erases the strokes it passes over in one change, and leaves the ones it may not take', () => {
  const session = boards.create('Ink', host())
  const at = (x: number) => ({ ...ink, samples: ink.samples.map((p) => ({ ...p, x: p.x + x })) })
  value(
    session.edit([
      ink,
      at(200),
      at(400),
      at(600),
      { edit: 'addFrame', x: 90, y: 90, width: 700, height: 200, label: '', clip: true },
    ]),
  )
  value(
    session.edit([
      { edit: 'lockFrame', id: 'b_2', locked: true },
      { edit: 'addComment', at: 'b_3', text: 'Keep this' },
    ]),
  )
  const under = eraser(there(session.reader))
  expect(under({ x: 0, y: 100 }, { x: 900, y: 100 }, 4)).toEqual(['b_1', 'b_4'])
  expect(under({ x: 150, y: 60 }, { x: 150, y: 90 }, 4)).toEqual([])
  expect(under({ x: 150, y: 60 }, { x: 150, y: 92 }, 4)).toEqual(['b_1'])
  // Between the lines of the stroke there is nothing to erase.
  expect(under({ x: 120, y: 140 }, { x: 160, y: 160 }, 4)).toEqual([])
  done(
    session,
    ...under({ x: 0, y: 100 }, { x: 900, y: 100 }, 4).map((id) => ({ edit: 'deleteFrame', id }) satisfies BoardEdit),
  )
  expect([...there(session.reader).frames.keys()]).toEqual(['b_2', 'b_3', 'b_5'])
})

test('erases a turned stroke where it is seen', () => {
  const session = boards.create('Ink', host())
  value(
    session.edit([
      {
        ...ink,
        samples: [
          { x: 0, y: 0, pressure: 1 },
          { x: 200, y: 0, pressure: 1 },
        ],
      },
      {
        edit: 'styleFrame',
        id: 'b_1',
        preset: 'rect',
        fill: '#ffffff',
        colour: '#000000',
        size: 14,
        bold: false,
        italic: false,
        degrees: 90,
      },
    ]),
  )
  const under = eraser(there(session.reader))
  expect(under({ x: 80, y: 90 }, { x: 120, y: 90 }, 1)).toEqual(['b_1'])
  expect(under({ x: 10, y: -10 }, { x: 10, y: 10 }, 1)).toEqual([])
})

test('puts a link on the board as a card, changes where it leads, and refuses an unsafe one', () => {
  const session = boards.create('Links', host())
  const link = { edit: 'insertLink', address: 'example.com/plan', title: 'The plan', x: 10, y: 10 } satisfies BoardEdit
  expect(done(session, link)).toMatchObject({
    label: 'The plan',
    width: 320,
    card: { address: 'https://example.com/plan' },
  })
  expect(textOf(drawing(session))).toBe('EThe planexample.com/plan')
  const address = 'https://youtu.be/dQw4w9WgXcQ'
  expect(done(session, { edit: 'setLink', id: 'b_1', address })).toMatchObject({ card: { address, live: 'YouTube' } })
  expect(done(session, { edit: 'resizeFrame', id: 'b_1', width: 480, height: 300 })).toMatchObject({ height: 300 })
  expect(textOf(drawing(session))).toContain('YouTube')
  expect([...everyElement(drawing(session))].some((e) => e.name === 'iframe' || e.name === 'image')).toBe(false)
  expect(describeBoard(there(session.reader), { text: 'youtu.be' }).frames).toHaveLength(1)
  for (const address of ['javascript:alert(1)', 'https://www.youtube.com@evil.example/', 'nowhere']) {
    expect(session.edit([{ ...link, address }])).toMatchObject({ refused: 'invalid' })
    expect(session.edit([{ edit: 'setLink', id: 'b_1', address }])).toMatchObject({ refused: 'invalid' })
  }
  const saved = textOfBytes(value(session.save()))
  expect(boards.open(bytesOfText(saved.replace(address, 'javascript:alert(1)')), host())).toMatchObject({
    refused: 'invalid',
  })
})

test('a card and the link of its frame are apart, and each can be undone and done again', () => {
  const session = boards.create('Links', host())
  const [card, link, next] = ['https://example.com/card', 'mailto:ann@example.com', 'https://example.com/next']
  value(session.edit([{ edit: 'insertLink', address: card, title: 'The plan', x: 0, y: 0 }]))
  expect(done(session, { edit: 'linkFrame', id: 'b_1', link })).toMatchObject({ link, card: { address: card } })
  expect(done(session, { edit: 'setLink', id: 'b_1', address: next })).toMatchObject({ link, card: { address: next } })
  for (const text of ['ann@', '/next']) expect(describeBoard(there(session.reader), { text }).frames).toHaveLength(1)
  const both = done(
    session,
    { edit: 'linkFrame', id: 'b_1', link: null },
    { edit: 'setLink', id: 'b_1', address: card },
  )
  expect(both).toMatchObject({ card: { address: card } })
  expect(both).not.toHaveProperty('link')
  value(session.undo())
  expect(describeBoard(there(session.reader)).frames).toMatchObject([{ link, card: { address: next } }])
})

test('turns and fades a picture, a stroke and a card as it does a shape', () => {
  const session = withPicture(
    { edit: 'drawStroke', colour: '#214263', width: 4, samples: [0, 50].map((x) => ({ x, y: 300, pressure: 1 })) },
    { edit: 'insertLink', address: 'example.com', title: 'A page', x: 0, y: 400 },
  )
  const ids = [...there(session.reader).frames.keys()]
  value(session.edit([{ edit: 'restyleFrames', ids, set: { degrees: 30, opacity: 0.5 } }]))
  const drawn = [...everyElement(drawing(session))]
  expect(drawn.filter((e) => e.attributes['opacity'] === '0.5')).toHaveLength(3)
  expect(drawn.filter((e) => e.attributes['transform']?.startsWith('rotate(30 '))).toHaveLength(3)
})

test('opens a board that was saved before pictures could be cropped, and shows it as it was', () => {
  const old = {
    version: 1,
    title: 'Older',
    frames: [
      {
        id: 'b_1',
        parent: null,
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        label: 'Photo',
        clip: true,
        locked: false,
        artwork: { kind: 'picture', type: 'image/bmp', across: 400, down: 200, data: base64(bmp(400, 200)) },
      },
      {
        id: 'b_2',
        parent: null,
        x: 0,
        y: 200,
        width: 14,
        height: 4,
        label: '',
        clip: true,
        locked: false,
        artwork: {
          kind: 'ink',
          colour: '#214263',
          width: 4,
          samples: [
            { x: 2, y: 2, pressure: 1 },
            { x: 12, y: 2, pressure: 1 },
          ],
        },
      },
    ],
  }
  const session = value(boards.open(bytesOfText(JSON.stringify(old)), host()))
  expect(JSON.parse(textOfBytes(value(session.save())))).toEqual(old)
  const [photo, line] = [...there(session.reader).frames.values()]
  expect(artworkPaint(there(photo))).toMatchObject([{ name: 'image', attributes: { width: '200', height: '100' } }])
  expect(artworkPaint(there(line))).toMatchObject([{ name: 'path', attributes: { d: 'M2 2L12 2' } }])
  value(session.edit([{ edit: 'setPicture', id: 'b_1', alt: 'Boats' }]))
})
