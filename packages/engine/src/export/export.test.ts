import { readFile } from 'node:fs/promises'
import { crc32, deflateSync, inflateRawSync, inflateSync } from 'node:zlib'
import { beforeAll, expect, test } from 'vitest'
import { shapePath } from '../drawing/layout/shape-path.ts'
import {
  type BoardEdit,
  boards,
  type FontBook,
  isRefusal,
  loadFonts,
  loadFormulas,
  onlyFrames,
  pdf,
  pptx,
  type Refusal,
  readBoardFile,
  routes,
  saveBoardFile,
  sheetsOf,
  shownFile,
  vector,
} from '../index.ts'
import { labelMarks } from '../layout/label.ts'
import { attribute, childrenOf, type Element, elementsOf, everyElement, textOf } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'
import { jpegPixels } from './jpeg-read.ts'
import { pathSteps } from './path-steps.ts'
import { pathMarks } from './pdf.ts'
import { pngPixels, readPng } from './pixels.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}

const passes = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const
/** A picture whose dots say where they are, so that a dot in the wrong place shows. */
const dot = (x: number, y: number) => [x * 9, y * 9, 77, x === y ? 90 : 255] as const
function png(across: number, down: number, isInterlaced: boolean): Uint8Array {
  const part = (name: string, data: Uint8Array): Uint8Array => {
    const body = Buffer.concat([Buffer.from(name), data]),
      length = Buffer.alloc(4),
      sum = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(across)
  head.writeUInt32BE(down, 4)
  head.set([8, 6, 0, 0, isInterlaced ? 1 : 0], 8)
  const rows: number[] = []
  for (const [left, top, right, below] of isInterlaced ? passes : [[0, 0, 1, 1] as const])
    for (let y = top; y < down; y += below) {
      if (left >= across) continue
      rows.push(0)
      for (let x = left; x < across; x += right) rows.push(...dot(x, y))
    }
  return Buffer.concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10),
    part('IHDR', head),
    part('IDAT', deflateSync(Uint8Array.from(rows))),
    part('IEND', new Uint8Array()),
  ])
}

function sample() {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => png(20, 10, false),
    }),
  })
  const box = { edit: 'addFrame', x: 0, y: 0, width: 160, height: 80, label: 'Box', clip: true } satisfies BoardEdit
  value(
    session.edit([
      { ...box, id: 'b_room', width: 800, height: 400, label: 'Room' },
      { ...box, id: 'b_a', x: 40, y: 40, label: 'Ask <who> & why' },
      { ...box, id: 'b_b', x: 500, y: 200, label: 'Décide' },
      { ...box, id: 'b_far', x: 1000, y: 100, label: 'Table' },
      { edit: 'reparentFrame', id: 'b_a', parent: 'b_room' },
      { edit: 'reparentFrame', id: 'b_b', parent: 'b_room' },
      { edit: 'insertPicture', upload: 'x', x: 1000, y: 600, width: 100, label: 'Photo' },
      {
        edit: 'setBoardTable',
        id: 'b_far',
        columns: [{ id: 'c_1', label: 'City', width: 100 }],
        rows: [{ id: 'r_1', height: 30, cells: ['East'] }],
      },
      { edit: 'connectFrames', from: { id: 'b_a', side: 'right' }, to: { id: 'b_b', side: 'left' }, label: 'then' },
      { edit: 'connectFrames', from: { id: 'b_a', side: 'bottom' }, to: { id: 'b_b', side: 'left' }, label: '' },
      { edit: 'connectFrames', from: { id: 'b_b', side: 'top' }, to: { id: 'b_a', side: 'bottom' }, label: '' },
      { edit: 'connectFrames', from: { id: 'b_b', side: 'bottom' }, to: { id: 'b_a', side: 'left' }, label: '' },
      { edit: 'connectFrames', from: { id: 'b_b', side: 'right' }, to: { id: 'b_a', side: 'top' }, label: '' },
      { edit: 'connectFrames', from: { id: 'b_room', side: 'right' }, to: { id: 'b_far', side: 'left' }, label: '' },
    ]),
  )
  const reader = session.reader
  if (reader === undefined) throw new Error('Closed')
  return reader
}

/** Follows the table at the end of the file, as a reader does. */
function objectsOf(bytes: Uint8Array): readonly string[] {
  const text = Buffer.from(bytes).toString('latin1'),
    start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1])
  const places = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(([, place]) => Number(place))
  return places.map((place, index) => {
    const head = `${index + 1} 0 obj\n`
    expect(text.slice(place, place + head.length)).toBe(head)
    return text.slice(place + head.length, text.indexOf('\nendobj\n', place))
  })
}
function streamIn(object: string): string {
  const at = object.indexOf('stream\n') + 'stream\n'.length
  return inflateSync(Buffer.from(object.slice(at, object.lastIndexOf('\nendstream')), 'latin1')).toString('latin1')
}

test('a PDF has a page for each frame, text that can be searched and pictures with their clear parts', async () => {
  const drawn = value(await sheetsOf(sample(), {}, 'frames'))
  expect(drawn.sheets.map(({ name }) => name)).toEqual(['Room', 'Table', 'Photo'])
  expect(drawn.leftOut).toEqual(['Lines that are not in one page (1)'])
  const made = value(await pdf(drawn.sheets, 'Plan', fonts)),
    objects = objectsOf(made.bytes)
  expect(made.leftOut).toEqual([])
  expect(objects.filter((one) => one.includes('/Type /Page '))).toHaveLength(3)
  expect(objects.filter((one) => one.includes('/Subtype /Image') && one.includes('/SMask'))).toHaveLength(1)
  const meanings = objects.filter((one) => one.includes('/Filter /FlateDecode')).map(streamIn)
  expect(meanings.some((one) => one.includes('beginbfchar') && one.includes('<00e9>'))).toBe(true)
  // A whole font has 400 KB. A few words need little of it.
  expect(made.bytes.length).toBeLessThan(60_000)
})

test('a PDF of chosen frames shows only them, and a frame that is not there is refused', async () => {
  const state = sample()
  const one = value(await sheetsOf(state, { ids: ['b_b'] }, 'one')).sheets[0]
  expect([...(one?.state.frames.keys() ?? [])]).toEqual(['b_b'])
  expect(one?.area).toEqual({ x: 476, y: 176, width: 208, height: 128 })
  expect(await sheetsOf(state, { ids: ['b_gone'] }, 'one')).toMatchObject({ refused: 'deleted' })
  expect(await pdf([], 'Plan', fonts)).toMatchObject({ refused: 'invalid' })
})

test('curves of every kind that a board draws become the curves of a PDF', () => {
  expect(pathMarks('M0 0H10v5l-10 0Q0 0 3 3Z')).toBe('0 0 m\n10 0 l\n10 5 l\n0 5 l\n0 1.6667 1 1 3 3 c\nh')
  expect(pathMarks('M1 1C1 2 3 4 5 6')).toBe('1 1 m\n1 2 3 4 5 6 c')
  expect(pathMarks('M0 0A5 5 0 0 1 9 9')).toBeUndefined()
})

test('dots of an interlaced PNG are where they belong', async () => {
  const whole = value(await pngPixels(value(readPng(png(13, 9, true)))))
  expect(whole).toEqual(await pngPixels(value(readPng(png(13, 9, false)))))
  expect([...whole.colours.subarray((2 * 13 + 5) * 3, (2 * 13 + 5) * 3 + 3)]).toEqual([45, 18, 77])
  expect(whole.solid[14]).toBe(90)
  const cut = png(13, 9, false).slice(0, 80)
  expect(await pngPixels(value(readPng(cut)))).toBeUndefined()
})

/** Reads a zip by the list at its end, as PowerPoint does. */
function unzip(bytes: Uint8Array): ReadonlyMap<string, Buffer> {
  const all = Buffer.from(bytes),
    files = new Map<string, Buffer>(),
    end = all.length - 22
  expect(all.readUInt32LE(end)).toBe(0x06054b50)
  let at = all.readUInt32LE(end + 16)
  for (let i = 0; i < all.readUInt16LE(end + 10); i++) {
    const packed = all.readUInt32LE(at + 20),
      long = all.readUInt16LE(at + 28),
      from = all.readUInt32LE(at + 42)
    const start = from + 30 + all.readUInt16LE(from + 26),
      data = all.subarray(start, start + packed),
      file = all.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data
    expect(crc32(file)).toBe(all.readUInt32LE(at + 16))
    files.set(all.toString('utf8', at + 46, at + 46 + long), file)
    at += 46 + long
  }
  return files
}
const every = (root: Element, name: string) => [...everyElement(root)].filter((one) => one.name === name)

test('slides have shapes with text, tables, pictures and connectors that hold on to their shapes', async () => {
  const drawn = value(await sheetsOf(sample(), {}, 'frames')),
    files = unzip(value(await pptx(drawn.sheets, 'Plan & more', fonts)).bytes)
  const read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
  for (const name of files.keys()) if (/\.(?:xml|rels)$/.test(name)) read(name)
  expect([...files.keys()].filter((name) => name.startsWith('ppt/slides/slide'))).toHaveLength(3)
  const room = read('ppt/slides/slide1.xml'),
    shapes = every(room, 'p:sp')
  expect(shapes.map(textOf).filter((one) => one !== '')).toEqual(['Room', 'Ask <who> & why', 'Décide', 'then'])
  const idOf = (name: string) =>
    attribute(
      every(room, 'p:cNvPr').find((one) => attribute(one, 'name') === name),
      'id',
    )
  const first = every(room, 'p:cxnSp')[0]
  if (first === undefined) throw new Error('No connector')
  expect(every(first, 'a:stCxn')[0]?.attributes).toEqual({ id: idOf('Ask <who> & why'), idx: '3' })
  expect(every(first, 'a:endCxn')[0]?.attributes).toEqual({ id: idOf('Décide'), idx: '1' })
  expect(every(read('ppt/slides/slide2.xml'), 'a:tc').map(textOf)).toEqual(['City', 'East'])
  expect(every(read('ppt/slides/slide3.xml'), 'p:pic')).toHaveLength(1)
  expect(files.get('ppt/media/image1.png')?.equals(png(20, 10, false))).toBe(true)
})

test.each([
  ['a flow', 3, () => sample()],
  [
    'a line around a box between two others of the same height',
    2,
    () =>
      boardOf([
        ...[0, 200, 400].map((x) => frame(`b_${x}`, x, 'Box')),
        { edit: 'connectFrames', from: { id: 'b_0', side: 'right' }, to: { id: 'b_400', side: 'left' } },
        { edit: 'connectFrames', from: { id: 'b_0', side: 'bottom' }, to: { id: 'b_200', side: 'bottom' } },
        { ...frame('b_below', 0, 'Below'), y: 200 },
        { edit: 'connectFrames', from: { id: 'b_0', side: 'left' }, to: { id: 'b_below', side: 'left' } },
      ]),
  ],
])('a connector on a slide turns where it turns on the board: %s', async (_, sorts, made) => {
  const state = made(),
    area = { x: 0, y: 0, width: 1280, height: 720 }
  const files = unzip(value(await pptx([{ state, area, name: 'All', isHidden: false }], 'Plan', fonts)).bytes)
  const slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8')),
    lines = routes(state)
  if (isRefusal(lines)) throw new Error(lines.message)
  const kinds = new Set<string | undefined>()
  for (const [index, connector] of every(slide, 'p:cxnSp').entries()) {
    const n = (name: string, key: string) => Number(attribute(every(connector, name)[0], key) ?? 0) / 9525
    const place = every(connector, 'a:xfrm')[0],
      kind = attribute(every(connector, 'a:prstGeom')[0], 'prst')
    kinds.add(kind)
    const width = n('a:ext', 'cx'),
      height = n('a:ext', 'cy')
    const adjust = Object.fromEntries(
      childrenOf(every(connector, 'a:avLst')[0], 'a:gd').map((one) => [
        attribute(one, 'name') ?? '',
        Number(attribute(one, 'fmla')?.slice(4)),
      ]),
    )
    // The path that the standard gives for this shape, flipped and then turned around its middle.
    const path = value(shapePath(kind ?? '', width, height, adjust)).paths[0]?.path ?? ''
    const turned = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => {
      const u = (Number(x) - width / 2) * (attribute(place, 'flipH') === '1' ? -1 : 1),
        v = (Number(y) - height / 2) * (attribute(place, 'flipV') === '1' ? -1 : 1),
        isTurned = attribute(place, 'rot') === '5400000'
      return {
        x: Math.round(n('a:off', 'x') + width / 2 + (isTurned ? -v : u)),
        y: Math.round(n('a:off', 'y') + height / 2 + (isTurned ? u : v)),
      }
    })
    const corners = lines[index]?.points.filter((point, i, all) => {
      const a = all[i - 1],
        b = all[i + 1]
      return (
        a === undefined ||
        b === undefined ||
        (a.x === b.x) !== (a.x === point.x && b.x === point.x) ||
        (a.x !== b.x && a.y !== b.y)
      )
    })
    expect(turned).toEqual(corners?.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })))
  }
  expect(kinds.size).toBe(sorts)
})

test('a line to a branch of a mind map holds on to both, so that it follows when somebody moves one', async () => {
  const { slide } = await slideOf(
    boardOf([
      { ...frame('b_a', 0, 'Mind'), width: 200 },
      { edit: 'addBranch', id: 'b_a', parent: null, position: 0, label: 'One' },
      { edit: 'addBranch', id: 'b_a', parent: null, position: 1, label: 'Two' },
    ]),
  )
  const lines = every(slide, 'p:cxnSp')
  expect(lines.map((one) => only(one, 'a:prstGeom').prst)).toEqual(['straightConnector1', 'bentConnector3'])
  for (const line of lines) expect([every(line, 'a:stCxn').length, every(line, 'a:endCxn').length]).toEqual([1, 1])
})
test('the heads of a line are about as large on a slide as on the board', async () => {
  const headOn = async (far: number) => {
    const { slide } = await slideOf(
      boardOf([
        frame('b_a', 0, 'A'),
        frame('b_b', far, 'B'),
        { edit: 'connectFrames', from: { id: 'b_a' }, to: { id: 'b_b' } },
      ]),
    )
    return only(slide, 'a:tailEnd')
  }
  expect(await headOn(300)).toEqual({ type: 'triangle', w: 'lg', len: 'lg' })
  expect(await headOn(30_000)).toEqual({ type: 'triangle', w: 'sm', len: 'sm' })
})
test('a large board has a large slide, so that its words can be read and its heads are not too large', async () => {
  const deck = async (far: number) => {
    const drawn = value(await sheetsOf(boardOf([frame('b_a', 0, 'A'), frame('b_b', far, 'B')]), {}, 'one')),
      files = unzip(value(await pptx(drawn.sheets, 'Plan', fonts)).bytes),
      read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
    const { cx, cy } = only(read('ppt/presentation.xml'), 'p:sldSz')
    return {
      cx: Number(cx),
      cy: Number(cy),
      letters: Number(every(read('ppt/slides/slide1.xml'), 'a:rPr')[0]?.attributes['sz']),
    }
  }
  expect(await deck(300)).toMatchObject({ cx: 12_192_000, cy: 6_858_000 })
  const large = await deck(4_000)
  expect(large.cx).toBeGreaterThan(24_000_000)
  expect(large.cx / large.cy).toBeCloseTo(16 / 9, 3)
  expect(large.letters).toBeGreaterThan(700)
  // PowerPoint opens no slide wider than 56 inches.
  expect((await deck(90_000)).cx).toBeLessThanOrEqual(51_206_400)
})
test('a message below its boxes does not hold on to them, or it would jump up when a box moves', async () => {
  let id = 0
  const session = boards.create('Talk', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      {
        edit: 'insertDiagram',
        kind: 'sequence',
        x: 0,
        y: 0,
        participants: [
          { key: 'A', label: 'Ann' },
          { key: 'B', label: 'Bob' },
        ],
        relations: [{ kind: 'message', from: 'A', to: 'B', label: 'Hello' }],
      },
    ]),
  )
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one')),
    files = unzip(value(await pptx(sheets, 'Talk', fonts)).bytes)
  const slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8')),
    message = value(
      every(slide, 'p:cxnSp').find((one) => attribute(value(every(one, 'p:cNvPr')[0]), 'name') === 'Hello'),
    )
  expect(every(message, 'a:stCxn')).toEqual([])
  expect(every(message, 'a:endCxn')).toEqual([])
})

function boardOf(edits: readonly BoardEdit[], upload: Uint8Array = new Uint8Array()) {
  let id = 0
  const session = boards.create('Board', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => upload,
    }),
  })
  for (const edit of edits) value(session.edit([edit]))
  return value(session.reader)
}
const frame = (id: string, x: number, label: string) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 100, height: 80, label, clip: true }) satisfies BoardEdit
async function slideOf(state: ReturnType<typeof boardOf>) {
  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    made = value(await pptx(sheets, 'Board', fonts)),
    files = unzip(made.bytes)
  const read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
  return { slide: read('ppt/slides/slide1.xml'), links: read('ppt/slides/_rels/slide1.xml.rels'), files, ...made }
}
const only = (root: Element, name: string) => value(every(root, name)[0]).attributes

/** A JPEG in passes, made by another program: 16 dots of red on the left and 16 of blue on the right. */
const redAndBlue = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wgARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAME/8QAFgEBAQEAAAAAAAAAAAAAAAAABQQG/9oADAMBAAIQAxAAAAHEJm4B/N//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAEFAg//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAEDAQE/AT//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/AT//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAY/Ag//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAE/IQ//2gAMAwEAAgADAAAAEPPP/8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAwEBPxA//8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAgEBPxA//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPxAP/9k=',
  'base64',
)
test('what a crop hides is in no file for other people, and stays in the board file', async () => {
  for (const [upload, isRed] of [
    [redAndBlue, (red: number, blue: number) => red > blue],
    // Its dots count up from the left, from 144 in the half that shows. After 255 they start again at 5.
    [png(32, 16, false), (red: number) => red < 144 && red > 30],
  ] as const) {
    const whole = boardOf([{ edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' }], upload),
      id = value([...whole.frames.keys()][0])
    const state = boardOf(
      [
        { edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' },
        { edit: 'setPicture', id, crop: { x: 16, y: 0, width: 16, height: 16 } },
      ],
      upload,
    )
    const { sheets, leftOut } = value(await sheetsOf(state, {}, 'one')),
      sheet = value(sheets[0]),
      svg = Buffer.from(value(vector(sheet.state, sheet.area, fonts)).bytes).toString()
    expect(leftOut).toEqual([])
    const { files } = await slideOf(state),
      media = [...files].filter(([name]) => name.startsWith('ppt/media/')).map(([, data]) => data)
    const inSvg = [...svg.matchAll(/base64,([^"]+)"/g)].map(([, data]) => Buffer.from(value(data), 'base64')),
      isJpeg = upload === redAndBlue
    expect([...inSvg, ...media]).toHaveLength(2)
    for (const data of [...inSvg, ...media]) {
      const pixels = value(
        isJpeg ? jpegPixels(data, { x: 0, y: 0, width: 16, height: 16 }) : await pngPixels(value(readPng(data))),
      )
      expect([pixels.across, pixels.down]).toEqual([16, 16])
      for (let at = 0; at < 256; at++)
        expect(isRed(pixels.colours[at * 3] ?? 0, pixels.colours[at * 3 + 2] ?? 0)).toBe(false)
    }
    const printed = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
    expect(printed.filter((one) => one.includes('/Width 16 /Height 16') || one.includes('/Width 32'))).toHaveLength(1)
    expect(printed.some((one) => one.includes('/Width 32'))).toBe(false)
    expect(Buffer.from(value(saveBoardFile(state, 'Board'))).toString()).toContain(
      Buffer.from(upload).toString('base64'),
    )
  }
})

test('the hidden part of a picture can be taken off the board, and undo brings it back', async () => {
  const uploads = new Map<string, Uint8Array>([['whole', redAndBlue]])
  const context = () => ({
    ids: { next: () => '1' },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: (id: string) => uploads.get(id),
  })
  const session = boards.create('Board', { context }),
    whole = redAndBlue.toString('base64'),
    look = { corner: 6, alt: 'Blue', crop: { x: 16, y: 0, width: 16, height: 16 } }
  value(session.edit([{ edit: 'insertPicture', upload: 'whole', x: 0, y: 0, width: 320, label: 'Photo' }]))
  value(session.edit([{ edit: 'setPicture', id: 'b_1', ...look }]))
  const saved = () => Buffer.from(value(session.save())).toString(),
    photo = () => value([...value(session.reader).frames.values()][0]),
    before = saved(),
    { artwork: cropped, ...place } = photo()
  if (cropped?.kind !== 'picture') throw new Error('No picture')
  expect(before).toContain(whole)
  uploads.set('shown', value(await shownFile(cropped)))
  value(session.edit([{ edit: 'replacePicture', id: 'b_1', upload: 'shown', alt: 'Blue' }]))
  const { artwork: left, ...same } = photo()
  expect(same).toEqual(place)
  expect(left).toMatchObject({ across: 16, down: 16, corner: 6, alt: 'Blue' })
  expect(saved()).not.toContain('"crop"')
  expect(saved()).not.toContain(whole)
  const pixels = value(jpegPixels(value(uploads.get('shown')), { x: 0, y: 0, width: 16, height: 16 }))
  for (let at = 0; at < 256; at++) expect(pixels.colours[at * 3 + 2]).toBeGreaterThan(pixels.colours[at * 3] ?? 255)
  value(session.undo())
  expect(saved()).toBe(before)
})

test('a picture that cannot be cut is left out and named, because the rest of it may be private', async () => {
  const broken = Uint8Array.from(redAndBlue)
  // A kind of JPEG that almost no program writes.
  broken[broken.indexOf(0xc2, 150)] = 0xc9
  const state = boardOf(
    [
      { edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' },
      { edit: 'setPicture', id: 'b_1', crop: { x: 16, y: 0, width: 16, height: 16 } },
    ],
    broken,
  )
  const drawn = value(await sheetsOf(state, {}, 'one'))
  expect(drawn.leftOut).toEqual([expect.stringMatching(/cropped picture became an empty box/)])
  expect([...value(drawn.sheets[0]).state.frames.values()].map(({ label, artwork }) => [label, artwork])).toEqual([
    ['Photo', undefined],
  ])
})

test('a slide keeps how shapes, words, links and lines look', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One\nTwo'),
    frame('b_b', 300, 'Cloud'),
    { ...frame('b_c', 600, 'Plan'), y: 200 },
    {
      edit: 'restyleFrames',
      ids: ['b_a'],
      set: {
        ...{ preset: 'cylinder', fill: '#ffc9c9', borderColour: '#e03131', borderWidth: 4, dash: 'dashed' },
        ...{ font: 'Cambria', align: 'right', verticalAlign: 'top', underline: true, strike: true, opacity: 0.5 },
      },
    },
    { edit: 'restyleFrames', ids: ['b_b'], set: { preset: 'callout', fill: 'none', dash: 'none', list: 'numbers' } },
    { edit: 'restyleFrames', ids: ['b_c'], set: { preset: 'section' } },
    { edit: 'linkFrame', id: 'b_b', link: 'https://example.com/?a=1&b=2' },
    {
      edit: 'connectFrames',
      from: { id: 'b_a', side: 'right' },
      to: { x: 200, y: 300 },
      ...{ label: 'maybe', colour: '#1971c2', width: 6, dash: 'dotted', fromHead: 'circle', toHead: 'diamondOpen' },
    },
    {
      edit: 'connectFrames',
      ...{ from: { x: 0, y: 400 }, to: { x: 200, y: 400 }, bends: [{ x: 100, y: 500 }], line: 'curved' },
    },
  ])
  const { slide, links, leftOut } = await slideOf(state),
    [cylinder, callout, section, title] = every(slide, 'p:sp').map((one) => value(one))
  if (cylinder === undefined || callout === undefined || section === undefined || title === undefined)
    throw new Error('Shapes are missing')

  expect(only(cylinder, 'a:prstGeom')).toEqual({ prst: 'can' })
  expect(every(cylinder, 'a:srgbClr').map((one) => attribute(one, 'val'))).toEqual([
    'FFC9C9',
    'E03131',
    '192738',
    '192738',
  ])
  expect(every(cylinder, 'a:alpha').map((one) => attribute(one, 'val'))).toEqual(Array(4).fill('50000'))
  expect(only(cylinder, 'a:prstDash')).toEqual({ val: 'dash' })
  expect(only(cylinder, 'a:bodyPr')).toMatchObject({ anchor: 't' })
  expect(only(cylinder, 'a:pPr')).toEqual({ algn: 'r' })
  expect(only(cylinder, 'a:rPr')).toMatchObject({ u: 'sng', strike: 'sngStrike' })
  expect(only(cylinder, 'a:latin')).toEqual({ typeface: 'Cambria' })

  expect(only(callout, 'a:gd')).toEqual({ name: 'adj2', fmla: 'val 75000' })
  expect(every(callout, 'a:srgbClr')).toHaveLength(1)
  expect(only(callout, 'a:buAutoNum')).toEqual({ type: 'arabicPeriod' })
  const link = only(callout, 'a:hlinkClick')['r:id']
  expect(every(links, 'Relationship').find((one) => attribute(one, 'Id') === link)?.attributes).toMatchObject({
    Target: 'https://example.com/?a=1&b=2',
    TargetMode: 'External',
  })

  expect(textOf(section)).toBe('')
  expect(textOf(title)).toBe('Plan')
  expect(Number(only(title, 'a:off').y)).toBeLessThan(Number(only(section, 'a:off').y))

  const line = value(every(slide, 'p:cxnSp')[0])
  expect(only(line, 'a:srgbClr')).toEqual({ val: '1971C2' })
  expect(only(line, 'a:headEnd')).toMatchObject({ type: 'oval' })
  expect(only(line, 'a:tailEnd')).toMatchObject({ type: 'diamond' })
  expect(only(line, 'a:prstDash')).toEqual({ val: 'sysDot' })
  expect([every(line, 'a:stCxn').length, every(line, 'a:endCxn').length]).toEqual([1, 0])
  expect(every(slide, 'a:cubicBezTo')).toHaveLength(2)
  expect(leftOut).toEqual(['The hollow head of a line is filled in PowerPoint'])
})

test('all files break the lines of letters that our fonts do not have where the board does', async () => {
  const label = '我们需要在下个季度之前完成新产品的设计。\nமனிதப் பிறவியினர் சகலரும் சுதந்திரமாகவே',
    state = boardOf([{ ...frame('b_a', 0, label), width: 160, height: 160 }])
  const shown = labelMarks(value([...state.frames.values()][0]), fonts).marks.map(({ text = '' }) => text.trimEnd())
  expect(shown.length).toBeGreaterThan(5)

  const picture = readXml(
    Buffer.from(value(vector(state, { x: 0, y: 0, width: 160, height: 160 }, fonts)).bytes).toString('utf8'),
  )
  expect(every(picture, 'text').map((one) => textOf(one).trimEnd())).toEqual(shown)

  const { slide } = await slideOf(state)
  const paragraphs = every(slide, 'a:p').map((one) =>
    elementsOf(one).flatMap((part) => (part.name === 'a:br' ? ['\n'] : part.name === 'a:r' ? [textOf(part)] : [])),
  )
  expect(paragraphs).toHaveLength(2)
  expect(
    paragraphs
      .map((one) => one.join(''))
      .join('\n')
      .split('\n'),
  ).toEqual(shown)

  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    page = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
      .filter((one) => one.includes('/Filter /FlateDecode'))
      .map(streamIn)
      .find((one) => one.includes(' Tf'))
  expect(value(page).match(/\bBT\b/g)).toHaveLength(shown.length)
})

const written: readonly BoardEdit[] = [
  { ...frame('b_a', 0, ''), width: 300, height: 180 },
  {
    edit: 'writeFrame',
    id: 'b_a',
    runs: [
      { text: 'Ship ' },
      { text: 'now', bold: true, colour: '#c22f2f' },
      { text: '\n\nas in ' },
      { text: 'the plan', link: 'https://example.com/plan' },
      { text: ' or ', italic: true, underline: true },
      { text: 'not', strike: true },
    ],
  },
  { ...frame('b_c', 400, 'if (a) {\n\treturn 1\n}'), width: 300, height: 180 },
  {
    edit: 'restyleFrames',
    ids: ['b_c'],
    set: { preset: 'code', fill: '#f4f6f8', colour: '#192738', language: 'JavaScript' },
  },
]
test('a slide keeps words that look different, links in a text and the colours of code', async () => {
  const { slide, links, leftOut } = await slideOf(boardOf(written)),
    [text, code] = every(slide, 'p:sp').map((one) => value(one))
  const runs = (shape: Element | undefined) =>
    every(value(shape), 'a:r').map((one) => {
      const { b, i, u, strike } = only(one, 'a:rPr')
      return [
        textOf(one),
        only(one, 'a:srgbClr').val,
        [b === '1' && 'b', i === '1' && 'i', u && 'u', strike && 's'].filter(Boolean).join(''),
      ]
    })
  expect(runs(text)).toEqual([
    ['Ship ', '192738', ''],
    ['now', 'C22F2F', 'b'],
    ['as in ', '192738', ''],
    ['the plan', '1F5EFF', 'u'],
    [' or ', '192738', 'iu'],
    ['not', '192738', 's'],
  ])
  // The empty line between them is as high as the others.
  expect(only(value(text), 'a:endParaRPr').sz).toBe(only(value(text), 'a:rPr').sz)
  const link = only(value(text), 'a:hlinkClick')['r:id']
  expect(every(links, 'Relationship').find((one) => attribute(one, 'Id') === link)?.attributes).toMatchObject({
    Target: 'https://example.com/plan',
    TargetMode: 'External',
  })

  expect(runs(code).map(([says, colour]) => [says, colour])).toEqual([
    ['if', '7A3FF2'],
    [' (a) {', '192738'],
    ['    ', '192738'],
    ['return', '7A3FF2'],
    [' ', '192738'],
    ['1', 'B25E09'],
    ['}', '192738'],
  ])
  expect(only(value(code), 'a:latin')).toEqual({ typeface: 'Courier New' })
  expect(only(value(code), 'a:bodyPr').anchor).toBe('t')
  expect(only(value(code), 'a:pPr')).toEqual({ algn: 'l' })
  expect(every(slide, 'a:t').map(textOf)).toContain('JavaScript')
  expect(leftOut).toEqual([])
})

test('tags and reactions are on a slide as shapes over their frame, and turn with it', async () => {
  const { slide, leftOut } = await slideOf(
      boardOf([
        { ...frame('b_a', 0, 'Idea'), width: 200, height: 160 },
        { edit: 'restyleFrames', ids: ['b_a'], set: { degrees: 30 } },
        { edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'Risk', colour: '#c22f2f' }] },
        { edit: 'reactToFrame', id: 'b_a', emoji: '👍', on: true },
      ]),
    ),
    group = value(every(slide, 'p:grpSp')[0])
  expect(every(group, 'a:t').map(textOf)).toEqual(['Risk', '👍', '1'])
  expect(every(group, 'a:srgbClr').map((one) => attribute(one, 'val'))).toContain('C22F2F')
  expect(only(group, 'a:xfrm').rot).toBe(only(slide, 'a:xfrm').rot)
  // The label makes room for the tags, as it does on the board.
  const { tIns, bIns } = only(slide, 'a:bodyPr')
  expect(Number(bIns)).toBeGreaterThan(2 * Number(tIns))
  expect(leftOut).toEqual(['Tags and reactions are shapes of their own in PowerPoint'])
})

test('a PDF keeps the spaces of code and leads to where a word in a text leads', async () => {
  const state = boardOf(written),
    { sheets } = value(await sheetsOf(state, {}, 'one')),
    { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts)),
    page = value(objectsOf(bytes).find((one) => one.includes('/Type /Page ')))
  expect(leftOut).toEqual([])
  const [left = 0, bottom = 0, right = 0, top = 0] = value(/\/Rect \[([^\]]+)\]/.exec(page)?.[1])
    .split(' ')
    .map(Number)
  expect(page).toContain('/URI (https://example.com/plan)')
  // Eight letters of 14 units, somewhere in the first frame.
  expect(right - left).toBeGreaterThan(25)
  expect(right - left).toBeLessThan(60)
  expect(top - bottom).toBeCloseTo(14 * 1.25 * 0.75)
  expect(right).toBeLessThan(18 + 300 * 0.75)
})

test('a PDF keeps the spaces at the start of a line of code', async () => {
  const state = boardOf([
      frame('b_a', 0, 'x\n    x'),
      { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'code' } },
    ]),
    { sheets } = value(await sheetsOf(state, {}, 'one'))
  const page = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
    .filter((one) => one.includes('/Filter /FlateDecode'))
    .map(streamIn)
    .find((one) => one.includes(' Tf'))
  const letters = [...value(page).matchAll(/<([0-9a-f]+)> Tj/g)].map(([, codes]) => value(codes).length / 4)
  expect(letters.reduce((all, one) => all + one, 0)).toBe('x'.length + '    x'.length)
})

test('a PDF has links to click, and what is see-through is see-through as a whole', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One'),
    { edit: 'restyleFrames', ids: ['b_a'], set: { opacity: 0.5 } },
    { edit: 'linkFrame', id: 'b_a', link: 'https://example.com/a(b)' },
    { edit: 'insertLink', address: 'https://example.com/plan', title: 'Plan', x: 200, y: 0 },
    { edit: 'connectFrames', from: { x: 20, y: 200 }, to: { x: 300, y: 200 }, label: 'maybe' },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts)),
    objects = objectsOf(bytes)
  expect(leftOut).toEqual([])
  const page = value(objects.find((one) => one.includes('/Type /Page ')))
  expect([...page.matchAll(/\/URI \((.*?[^\\])\) >>/g)].map(([, to]) => to)).toEqual([
    'https://example.com/a\\(b\\)',
    'https://example.com/plan',
  ])
  // The room around everything is 24 units and a unit is 0.75 points.
  expect(/\/Rect \[([^\]]+)\]/.exec(page)?.[1]?.split(' ')[0]).toBe('18')
  expect(objects.filter((one) => one.includes('/S /Transparency'))).toHaveLength(1)
  expect(objects.some((one) => one.includes('<< /ca 0.5 /CA 0.5 >>'))).toBe(true)
})

test('loose lines come along when they lie in what is exported', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One'),
    frame('b_b', 300, 'Two'),
    { edit: 'connectFrames', from: { x: 10, y: 10 }, to: { x: 90, y: 70 }, label: 'in' },
    { edit: 'connectFrames', from: { x: 10, y: 10 }, to: { x: 90, y: 270 }, label: 'out' },
    { edit: 'connectFrames', from: { id: 'b_b', side: 'right' }, to: { x: 500, y: 10 }, label: 'held' },
  ])
  const { sheets, leftOut } = value(await sheetsOf(state, {}, 'frames'))
  expect(sheets.map((sheet) => [...sheet.state.edges.values()].map(({ label }) => label))).toEqual([['in'], ['held']])
  expect(leftOut).toEqual(['Lines that are not in one page (1)'])
})

test('pages go in the order of the slides, and a page has room for the branches of a mind map', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'First on the board') },
    { ...frame('b_2', 500, 'Second') },
    { ...frame('b_3', 1000, 'Map') },
    { edit: 'addBranch', id: 'b_3', parent: null, position: 0, label: 'Branch' },
    { edit: 'arrangeSlides', slides: ['b_3', 'b_2'] },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'frames'))
  expect(sheets.map(({ name }) => name)).toEqual(['Map', 'Second', 'First on the board'])
  const map = value(sheets[0]).area,
    second = value(sheets[1]).area
  expect(map.width).toBeGreaterThan(second.width + 200)
})

const orders = [
  { ...frame('b_table', 0, 'Orders'), width: 200, height: 118 },
  {
    edit: 'setBoardTable',
    id: 'b_table',
    columns: ['City', 'Plan'].map((label, at) => ({ id: `c_${at}`, label, width: 100 })),
    rows: [
      ['East', 30],
      ['West', 50],
      ['A long name for a city', 20],
    ].map((cells, at) => ({ id: `r_${at}`, height: 30, cells })),
  },
] satisfies readonly BoardEdit[]
const kinds = [
  ...(['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const),
  ...(['radar', 'funnel', 'waterfall'] as const),
] as const

test('a chart that is exported without its table keeps its numbers, also in a board file', async () => {
  const state = boardOf([
    ...orders,
    { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'pie', labels: 'c_0', values: 'c_1' },
  ])
  const pictureOf = async (ids?: readonly string[]) => {
    const sheet = value(value(await sheetsOf(state, { ids }, 'frames')).sheets.at(-1))
    return Buffer.from(value(vector(sheet.state, sheet.area, fonts)).bytes).toString()
  }
  const alone = await pictureOf(['b_chart'])
  expect(alone).toContain('50 · 50%')
  expect(alone).toBe(await pictureOf())
  const part = value(onlyFrames(state, ['b_chart'])),
    file = value(readBoardFile(Buffer.from(value(saveBoardFile(part, 'Part'))).toString()))
  expect(file.frameCount).toBe(1)
  expect(Buffer.from(file.bytes).toString()).toContain('"kind":"pie"')
  expect([...part.frames.values()][0]?.matrix?.rows[1]?.cells).toEqual(['West', 50])
})

test('charts of every kind, a schedule and a kanban are drawn completely in a PDF and on a slide', async () => {
  const state = boardOf([
    ...orders,
    { edit: 'insertBoardColumn', id: 'b_table', column: 'c_2', label: 'Actual', cells: [8, 9, 7] },
    ...kinds.map((kind, at) => {
      const columns =
        kind === 'scatter' ? { labels: 'c_1', values: ['c_2'] } : { labels: 'c_0', values: ['c_1'], yTitle: 'Upright' }
      return { edit: 'addChart', table: 'b_table', kind, ...columns, x: at * 520, y: 300 } as const
    }),
    { ...frame('b_plan', 600, 'Plan'), width: 500, height: 160 },
    { edit: 'addTask', id: 'b_plan', task: 'r_1', label: 'Design', start: '2026-07-01', end: '2026-07-08' },
    { edit: 'addTask', id: 'b_plan', label: 'Build', start: '2026-07-09', end: '2026-07-20', after: ['r_1'] },
    { edit: 'addKanban', x: 0, y: 700, title: 'Launch', columns: [{ id: 'b_todo', title: 'To do' }] },
    { edit: 'addCard', column: 'b_todo', title: 'Alpha', person: 'Ana', due: '2026-07-03' },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'one'))
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  const { slide, leftOut } = await slideOf(state)
  expect(leftOut).toEqual([
    'Text that a table cell cuts off on the board makes its row higher in PowerPoint',
    'Charts and schedules are groups of shapes in PowerPoint, not charts with data',
  ])
  const texts = every(slide, 'p:sp').map(textOf)
  expect(texts).toEqual(
    expect.arrayContaining(['Launch', 'To do', 'Alpha', 'Ana', 'Due 3 Jul 2026', 'Build', '50 · 50%']),
  )
  // The names of upright axes are turned, and slices and the links of a schedule keep their form.
  expect(every(slide, 'a:xfrm').filter((one) => attribute(one, 'rot') === '-5400000')).toHaveLength(5)
  expect(every(slide, 'a:pathLst').filter((one) => every(one, 'a:cubicBezTo').length > 0)).toHaveLength(6)
  expect(every(slide, 'a:pathLst').every((one) => every(one, 'a:pt').length > 1)).toBe(true)
  // The fillings of an area, a radar and a funnel let the lines behind them through.
  expect(every(slide, 'a:alpha').map((one) => attribute(one, 'val'))).toEqual([
    '14000',
    '12000',
    '12000',
    '18000',
    '18000',
  ])
})

test('swimlanes are in every export with their names in the headings', async () => {
  const lanes = [
    { id: 'b_sales', title: 'Sales' },
    { id: 'b_store', title: 'Store' },
  ]
  const state = boardOf([{ edit: 'addSwimlanes', id: 'b_pool', x: 0, y: 0, title: 'Orders', lanes }])
  const { sheets } = value(await sheetsOf(state, {}, 'one'))
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  const { slide, leftOut } = await slideOf(state)
  expect(leftOut).toEqual([])
  const shapes = every(slide, 'p:sp').map((one) => {
    const [size] = every(one, 'a:ext').filter((ext) => ext.attributes.cx !== undefined)
    return [textOf(one), Math.round((Number(size?.attributes.cx) / Number(size?.attributes.cy)) * 100) / 100]
  })
  expect(shapes).toEqual(
    expect.arrayContaining([
      ['Orders', expect.any(Number)],
      ['Sales', 0.75],
      ['Store', 0.75],
      ['', 3.01],
    ]),
  )
  const drawn = Buffer.from(value(vector(state, { x: 0, y: -40, width: 1000, height: 400 }, fonts)).bytes).toString()
  for (const name of ['Orders', 'Sales', 'Store']) expect(drawn).toContain(name)
})

test('a table on a slide has the fill, bold text and alignment of its cells', async () => {
  const cells = { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_0', column: 'c_0' } } as const
  const { slide } = await slideOf(boardOf([...orders, { ...cells, fill: '#ffe27a', bold: true, align: 'center' }]))
  const [city, , east, plan] = every(slide, 'a:tc')
  const lookOf = (cell: Element | undefined) => ({
    fill: childrenOf(childrenOf(cell, 'a:tcPr')[0], 'a:solidFill').flatMap((one) => every(one, 'a:srgbClr'))[0]
      ?.attributes.val,
    bold: only(value(cell), 'a:rPr').b,
    align: only(value(cell), 'a:pPr').algn,
  })
  expect([city, east, plan].map(lookOf)).toEqual([
    { fill: 'EEF2F7', bold: '1', align: 'l' },
    { fill: 'FFE27A', bold: '1', align: 'ctr' },
    { fill: undefined, bold: '0', align: 'r' },
  ])
})

test('a table on a slide has the letters, borders and names of its cells', async () => {
  const first = { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_0', column: 'c_0' } } as const
  const { slide } = await slideOf(
    boardOf([
      ...orders,
      { ...first, colour: '#b42318', italic: true, underline: true, size: 18, vertical: 'top' },
      { ...first, borders: 'outer', borderColour: '#1c4fa8' },
      { edit: 'setBoardTable', id: 'b_table', headingColumn: true, footer: true, stripes: true },
    ]),
  )
  expect(only(slide, 'a:tblPr')).toMatchObject({ firstRow: '1', firstCol: '1', lastRow: '1', bandRow: '1' })
  const [, , east, plan] = every(slide, 'a:tc')
  const letters = only(value(east), 'a:rPr'),
    sides = childrenOf(value(east), 'a:tcPr')[0]
  expect(letters).toMatchObject({ i: '1', u: 'sng', b: '1' })
  expect(every(value(east), 'a:srgbClr').map(({ attributes }) => attributes.val)).toContain('B42318')
  expect(sides?.attributes.anchor).toBe('t')
  const colourOf = (cell: Element | undefined, side: string) =>
    every(value(childrenOf(childrenOf(cell, 'a:tcPr')[0], side)[0]), 'a:srgbClr')[0]?.attributes.val
  expect(['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'].map((side) => colourOf(east, side))).toEqual(Array(4).fill('1C4FA8'))
  // The cell beside it has the same line on that side.
  expect(colourOf(plan, 'a:lnL')).toBe('1C4FA8')
  expect(colourOf(plan, 'a:lnR')).not.toBe('1C4FA8')
})

test('the strip under a filtered table is inside the border of its frame', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([...orders, { edit: 'filterBoardTable', id: 'b_table', column: 'c_0', test: 'is', value: 'nothing here' }]),
  )
  const line = (cell: Element | undefined, side: string) =>
    attribute(value(childrenOf(childrenOf(cell, 'a:tcPr')[0], side)[0]), 'w')
  const cells = every(slide, 'a:tc'),
    strip = every(value(every(slide, 'a:tr').at(-1)), 'a:tc')[0]
  expect(every(value(strip), 'a:t').length).toBeGreaterThan(0)
  expect(line(strip, 'a:lnB')).toBe(line(cells[0], 'a:lnT'))
  expect(line(strip, 'a:lnR')).toBe(line(strip, 'a:lnL'))
  expect(leftOut.join()).toContain('Rows that a filter takes out of sight')
})

test('a turned chart is turned on a slide too, and nothing says otherwise', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([
      ...orders,
      { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'bar', labels: 'c_0', values: 'c_1' },
      { edit: 'restyleFrames', ids: ['b_chart'], set: { degrees: 20 } },
    ]),
  )
  expect(
    every(slide, 'p:grpSpPr')
      .flatMap((one) => every(one, 'a:xfrm'))
      .map((one) => attribute(one, 'rot')),
  ).toContain('1200000')
  expect(leftOut.join()).not.toContain('stands straight')
})

test('a slide breaks the lines of letters that our fonts do not have, and keeps the bold words in them', async () => {
  const state = boardOf([
    { ...frame('b_a', 0, ''), width: 160, height: 200 },
    {
      edit: 'writeFrame',
      id: 'b_a',
      runs: [{ text: '我们需要在下个季度' }, { text: '之前完成新产品的设计', bold: true }, { text: '\n好' }],
    },
  ])
  const shown = labelMarks(value([...state.frames.values()][0]), fonts).marks
  const { slide } = await slideOf(state),
    parts = every(slide, 'a:p').flatMap(elementsOf)
  expect(every(slide, 'a:p')).toHaveLength(2)
  expect(parts.filter(({ name }) => name === 'a:br')).toHaveLength(new Set(shown.map(({ at }) => at.y)).size - 2)
  const bold = every(slide, 'a:r').filter((one) => only(one, 'a:rPr').b === '1')
  expect(bold.map(textOf).join('')).toBe('之前完成新产品的设计')
})

test('an address that is not written as addresses are does not spoil a PowerPoint file', async () => {
  const state = boardOf([
    frame('b_a', 0, 'Broken'),
    { edit: 'linkFrame', id: 'b_a', link: 'https://example.com:99999/' },
    frame('b_b', 300, 'Odd'),
    { edit: 'linkFrame', id: 'b_b', link: 'https://example.com/a">b' },
  ])
  const { links, leftOut } = await slideOf(state),
    targets = every(links, 'Relationship').flatMap((one) => attribute(one, 'Target') ?? [])
  expect(targets).toContain('https://example.com/a%22%3Eb')
  expect(targets.join()).not.toContain('99999')
  expect(leftOut).toContain('A link does not work in PowerPoint')
})

test('a table on a slide has its merged cells and the results of its formulas', async () => {
  const { slide } = await slideOf(
    boardOf([
      frame('b_t', 0, 'Sums'),
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: [
          { id: 'c_1', label: 'A', width: 60 },
          { id: 'c_2', label: 'B', width: 60 },
        ],
        rows: [
          { id: 'r_1', height: 24, cells: ['=2+3', null] },
          { id: 'r_2', height: 24, cells: [null, null] },
        ],
        merges: [{ row: 'r_1', column: 'c_1', toRow: 'r_2', toColumn: 'c_2' }],
      },
    ]),
  )
  const cells = every(slide, 'a:tc').slice(2)
  expect(cells.map(({ attributes }) => attributes)).toEqual([
    { gridSpan: '2', rowSpan: '2' },
    { rowSpan: '2', hMerge: '1' },
    { gridSpan: '2', vMerge: '1' },
    { hMerge: '1', vMerge: '1' },
  ])
  expect(every(slide, 'a:t').map((one) => one.children.join(''))).toContain('5')
})

test('a PDF has the shapes of the Chinese, Korean, Tamil and emoji that it shows, and names only what is rarer', async () => {
  const pdfOf = async (label: string) => {
    const { sheets } = value(await sheetsOf(boardOf([frame('b_a', 0, label)]), {}, 'one')),
      { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts))
    return { size: bytes.length, leftOut, objects: objectsOf(bytes) }
  }
  const { size, leftOut, objects } = await pdfOf('设计 한국\nமணி 🚀')
  expect(leftOut).toEqual(['Emoji have no colours in a PDF'])
  expect(size).toBeLessThan(60_000)
  const meant = objects.filter((one) => one.includes('/FlateDecode')).map(streamIn),
    found = meant.flatMap((one) => [...one.matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)]).map(([, , code]) => code)
  for (const letter of '设计한국🚀')
    expect(found).toContain(
      Array.from({ length: letter.length }, (_, i) => letter.charCodeAt(i).toString(16).padStart(4, '0')).join(''),
    )

  const hb = await import('harfbuzzjs'),
    face = (await fonts.toDraw('设')).shape('设', { family: 'Arial', bold: false, italic: false })[0],
    glyph = value(face?.glyphs[0]).id,
    file = value(objects.find((one) => /\/FontFile2/.test(one) && one.includes('NotoSansSC'))),
    inside = streamIn(value(objects[Number(/\/FontFile2 (\d+)/.exec(file)?.[1]) - 1])),
    font = new hb.Font(new hb.Face(new hb.Blob(new Uint8Array(Buffer.from(inside, 'latin1')))))
  const sides = (path: string) => {
    const at = value(pathSteps(path)).flatMap((step) => step.at.slice(-2))
    const [xs, ys] = [at.filter((_, i) => i % 2 === 0), at.filter((_, i) => i % 2 === 1)]
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  }
  const drawn = sides(font.glyphToPath(glyph))
  for (const [i, side] of sides(value(face).face.outline(glyph)).entries())
    expect(Math.abs((drawn[i] ?? 0) - side)).toBeLessThan(3)
  expect(font.glyphHAdvance(glyph)).toBe(1000)

  expect((await pdfOf('Tea 茶 \u{20bb7} \u{20bb7}\n\u1780')).leftOut).toEqual([
    'The fonts here lack \u{20bb7} \u1780, so they show as empty boxes',
  ])
  const bold = boardOf([frame('b_a', 0, '茶 Tea'), { edit: 'restyleFrames', ids: ['b_a'], set: { bold: true } }])
  expect(value(await pdf(value(await sheetsOf(bold, {}, 'one')).sheets, 'Board', fonts)).leftOut).toEqual([
    'Bold and italic do not show on Chinese, Japanese, Korean and Tamil letters in a PDF',
  ])
  // An SVG has the words themselves, and a computer draws them with its own fonts.
  const svg = vector(boardOf([frame('b_a', 0, '茶 \u{20bb7}')]), { x: 0, y: 0, width: 200, height: 100 }, fonts)
  expect(value(svg).warnings).toEqual([])
})

test('a flipped shape is flipped on a slide too, its words stay upright, and lines hold on to it', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([
      { ...frame('b_a', 0, 'Go'), width: 100, height: 60 },
      { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'arrowRight' } },
      { ...frame('b_b', 300, 'Down'), width: 100, height: 100 },
      { edit: 'restyleFrames', ids: ['b_b'], set: { preset: 'triangle' } },
      { edit: 'connectFrames', from: { id: 'b_a', side: 'left' }, to: { id: 'b_b', side: 'bottom' } },
      { edit: 'flipFrames', ids: ['b_a'], axis: 'x' },
      { edit: 'flipFrames', ids: ['b_b'], axis: 'y' },
    ]),
  )
  const shapes = every(slide, 'p:sp').map((one) => ({
    flips: every(one, 'a:xfrm').map((at) => [attribute(at, 'flipH'), attribute(at, 'flipV')]),
    says: every(one, 'a:t').map(textOf).join(''),
  }))
  expect(shapes).toEqual([
    { flips: [['1', undefined]], says: 'Go' },
    { flips: [[undefined, '1']], says: '' },
    { flips: [[undefined, undefined]], says: 'Down' },
  ])
  expect(['a:stCxn', 'a:endCxn'].map((name) => every(slide, name).length)).toEqual([1, 1])
  expect(leftOut).toEqual([])
})

test('a formula is one shape of curves on a slide, and its LaTeX is what a screen reader says', async () => {
  await loadFormulas()
  const { slide, leftOut } = await slideOf(boardOf([{ edit: 'addFormula', source: '\\frac{a}{b}', x: 0, y: 0 }]))
  const [shape] = every(slide, 'p:sp').filter((one) => every(one, 'a:custGeom').length > 0)
  expect(attribute(value(every(value(shape), 'p:cNvPr')[0]), 'descr')).toBe('\\frac{a}{b}')
  // Two letters and the bar between them.
  expect(every(value(shape), 'a:path')).toHaveLength(3)
  expect(leftOut).toEqual([])
})

test('a table, a chart, a schedule and a mind map in the colours of a theme are in these colours in PowerPoint', async () => {
  const state = boardOf([
    { edit: 'setTheme', theme: 'forest' },
    frame('b_1', 0, 'Orders'),
    {
      ...{ edit: 'setBoardTable', id: 'b_1', rows: [{ id: 'r_1', height: 24, cells: ['East', 3] }] },
      columns: [
        { id: 'c_1', label: 'City', width: 60 },
        { id: 'c_2', label: 'Orders', width: 60 },
      ],
    } as BoardEdit,
    { edit: 'addChart', id: 'b_2', table: 'b_1', kind: 'column', x: 300, y: 0 },
    frame('b_3', 900, 'Ideas'),
    { edit: 'addBranch', id: 'b_3', parent: null, position: 0, label: 'Task' },
  ])
  const { slide } = await slideOf(state),
    colours = new Set(every(slide, 'a:srgbClr').map(({ attributes }) => String(attributes['val']).toLowerCase()))
  expect([...colours]).toEqual(expect.arrayContaining(['3f7a47', '1f3322', 'f7faf2']))
  for (const usual of ['192738', 'eef2f7', 'd5dce4', '496581', 'e3eef7', '257de0']) expect(colours).not.toContain(usual)
  expect(every(slide, 'a:latin').every(({ attributes }) => attributes['typeface'] === 'Cambria')).toBe(true)
})

test('lines that share a side of a frame stay fastened to it in PowerPoint', async () => {
  const state = boardOf([
    frame('b_1', 0, 'Draft'),
    { ...frame('b_2', 300, 'Review'), y: 300 } as BoardEdit,
    { ...frame('b_3', 600, 'Ship') } as BoardEdit,
    { edit: 'connectFrames', from: { id: 'b_1' }, to: { id: 'b_3' }, label: '' },
    { edit: 'connectFrames', from: { id: 'b_1' }, to: { id: 'b_3' }, label: 'yes' },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'a:stCxn')).toHaveLength(2)
  expect(every(slide, 'a:endCxn')).toHaveLength(2)
})

test('the slices of a pie have the colours that somebody gave them in every export', async () => {
  const state = boardOf([
    frame('b_1', 0, 'Orders'),
    {
      ...{ edit: 'setBoardTable', id: 'b_1' },
      rows: [
        { id: 'r_1', height: 24, cells: ['East', 3] },
        { id: 'r_2', height: 24, cells: ['West', 5] },
      ],
      columns: [
        { id: 'c_1', label: 'City', width: 60 },
        { id: 'c_2', label: 'Orders', width: 60 },
      ],
    } as BoardEdit,
    { edit: 'addChart', id: 'b_2', table: 'b_1', kind: 'pie', x: 300, y: 0 },
    { edit: 'setChart', id: 'b_2', slices: [{ row: 'r_2', colour: '#7a1fa2' }] },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'a:srgbClr').map(({ attributes }) => String(attributes['val']).toLowerCase())).toContain('7a1fa2')
  const drawn = value(vector(state, { x: -20, y: -20, width: 900, height: 500 }, fonts))
  expect(new TextDecoder().decode(drawn.bytes)).toContain('fill="#7a1fa2"')
})

test('the lines of a mind map hold on to its branches in PowerPoint, so that they move along', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'One', branch: 'n_1' },
    { edit: 'addBranch', id: 'b_1', parent: 'n_1', position: 0, label: 'Two', branch: 'n_2' },
  ])
  const { slide } = await slideOf(state),
    idOf = (name: string) =>
      attribute(value(every(slide, 'p:cNvPr').find((one) => attribute(one, 'name') === name)), 'id')
  expect(every(slide, 'a:stCxn').map(({ attributes }) => attributes)).toEqual([
    { id: idOf('Map'), idx: '3' },
    { id: idOf('One'), idx: '3' },
  ])
  expect(every(slide, 'a:endCxn').map(({ attributes }) => attributes)).toEqual([
    { id: idOf('One'), idx: '1' },
    { id: idOf('Two'), idx: '1' },
  ])
})

test('a folded mind map with curves that grows to the left is that in PowerPoint too', async () => {
  const add = (branch: string, parent: string | null, label: string) =>
    ({ edit: 'addBranch', id: 'b_1', parent, position: 0, label, branch }) as const
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    ...[add('n_1', null, 'One'), add('n_2', 'n_1', 'Two'), add('n_3', 'n_2', 'Three')],
    { edit: 'setMindMap', id: 'b_1', layout: 'left', line: 'curved' },
    { edit: 'styleBranch', id: 'b_1', branch: 'n_2', collapsed: true, colour: '#c22f2f', bold: true },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'p:sp').map((one) => every(one, 'a:t').map(textOf).join(''))).toEqual(['Map', 'One', 'Two', '1'])
  expect(every(slide, 'p:cxnSp').map((one) => only(one, 'a:prstGeom')['prst'])).toEqual([
    'curvedConnector3',
    'curvedConnector3',
  ])
  expect(every(slide, 'a:stCxn').map(({ attributes }) => attributes['idx'])).toEqual(['1', '1'])
  expect(every(slide, 'a:endCxn').map(({ attributes }) => attributes['idx'])).toEqual(['3', '3'])
  expect(
    every(slide, 'p:sp').filter((one) => every(one, 'a:rPr').some(({ attributes }) => attributes['b'] === '1')),
  ).toHaveLength(1)
})

test('branches lie above the other things in every export, as they do on the screen', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'Branch', branch: 'n_1' },
    { ...frame('b_2', 160, 'Later') },
  ])
  const drawn = value(vector(state, { x: -50, y: -50, width: 600, height: 400 }, fonts)),
    svg = Buffer.from(drawn.bytes).toString()
  expect(svg.indexOf('>Branch<')).toBeGreaterThan(svg.indexOf('>Later<'))
  const { slide } = await slideOf(state)
  expect(every(slide, 'p:sp').map((one) => every(one, 'a:t').map(textOf).join(''))).toEqual(['Map', 'Later', 'Branch'])
})

test('pages and slides carry what frames are said to show, a table on the table itself', async () => {
  const session = boards.create('Shop', {
    context: () => ({
      ids: { next: () => 'x1' },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      frame('b_a', 0, 'Orders'),
      frame('b_t', 300, 'Table'),
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: [{ id: 'c_1', label: 'City', width: 100 }],
        rows: [{ id: 'r_1', height: 30, cells: ['East'] }],
      },
      { edit: 'describeFrame', id: 'b_a', alt: 'Orders & returns' },
      { edit: 'describeFrame', id: 'b_t', alt: 'One city' },
    ]),
  )
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one')),
    pages = objectsOf(value(await pdf(sheets, 'Shop', fonts)).bytes)
  const alt = `/Span << /Alt <feff${[...'One city'].map((one) => one.charCodeAt(0).toString(16).padStart(4, '0')).join('')}> >> BDC`
  expect(pages.filter((one) => one.includes('/Filter /FlateDecode')).some((one) => streamIn(one).includes(alt))).toBe(
    true,
  )
  const files = unzip(value(await pptx(sheets, 'Shop', fonts)).bytes),
    slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8'))
  const said = (name: string) => every(slide, name).flatMap((one) => attribute(one, 'descr') ?? [])
  expect(said('p:cNvPr')).toEqual(['Orders & returns', 'One city'])
  expect(
    every(slide, 'p:graphicFrame').flatMap((one) => every(one, 'p:cNvPr').map((at) => attribute(at, 'descr'))),
  ).toEqual(['One city'])
})
test('a table on a slide has the border of its frame around it, also when a row grows', async () => {
  const { slide } = await slideOf(
    boardOf([
      frame('b_t', 0, 'Sums'),
      { edit: 'restyleFrames', ids: ['b_t'], set: { borderColour: '#c0392b', borderWidth: 2 } },
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: ['A', 'B', 'C'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 60 })),
        rows: [1, 2].map((at) => ({ id: `r_${at}`, height: 24, cells: ['x', null, 'Words that need a second line'] })),
      },
    ]),
  )
  const colours = (cell: Element) =>
    ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'].map((side) => only(value(every(cell, side)[0]), 'a:srgbClr').val === 'C0392B')
  expect(every(slide, 'a:tc').map(colours)).toEqual([
    [true, false, true, false],
    [false, false, true, false],
    [false, true, true, false],
    [true, false, false, false],
    [false, false, false, false],
    [false, true, false, false],
    [true, false, false, true],
    [false, false, false, true],
    [false, true, false, true],
  ])
  // The shape below has no border of its own, or it would run through the row that grew.
  expect(every(value(every(slide, 'p:sp')[0]), 'a:ln').flatMap((line) => every(line, 'a:srgbClr'))).toEqual([])
})

test('says that comments are not in a picture or on pages', async () => {
  let id = 0
  const ids = { next: () => String(++id) },
    context = () => ({ ids, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
    session = boards.create('Talk', { context }),
    box = { edit: 'addFrame', y: 0, width: 160, height: 80, clip: true } satisfies Partial<BoardEdit>
  value(
    session.edit([
      { ...box, id: 'b_a', x: 0, label: 'A' },
      { ...box, id: 'b_b', x: 300, label: 'B' },
    ]),
  )
  const said = async (each: 'one' | 'frames', ids?: readonly string[]) =>
    value(await sheetsOf(value(session.reader), { ids }, each)).leftOut
  expect(await said('one')).toEqual([])
  value(session.edit([{ edit: 'addComment', at: 'b_a', text: 'Is this right?' }]))
  expect(await said('one')).toEqual(['Comments'])
  expect(await said('frames')).toEqual(['Comments'])
  expect(await said('one', ['b_b'])).toEqual([])
})
