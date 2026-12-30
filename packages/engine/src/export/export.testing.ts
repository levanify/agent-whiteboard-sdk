import { readFile } from 'node:fs/promises'
import { crc32, deflateSync, inflateRawSync, inflateSync } from 'node:zlib'
import { beforeAll, expect } from 'vitest'
import { type BoardEdit, boards, type FontBook, isRefusal, loadFonts, pptx, type Refusal, sheetsOf } from '../index.ts'
import { type Element, everyElement } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'

export let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
export function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}

export const passes = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const
/** A picture whose dots say where they are, so that a dot in the wrong place shows. */
export const dot = (x: number, y: number) => [x * 9, y * 9, 77, x === y ? 90 : 255] as const
export function png(across: number, down: number, isInterlaced: boolean): Uint8Array {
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

export function sample() {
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
export function objectsOf(bytes: Uint8Array): readonly string[] {
  const text = Buffer.from(bytes).toString('latin1'),
    start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1])
  const places = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(([, place]) => Number(place))
  return places.map((place, index) => {
    const head = `${index + 1} 0 obj\n`
    expect(text.slice(place, place + head.length)).toBe(head)
    return text.slice(place + head.length, text.indexOf('\nendobj\n', place))
  })
}
export function streamIn(object: string): string {
  const at = object.indexOf('stream\n') + 'stream\n'.length
  return inflateSync(Buffer.from(object.slice(at, object.lastIndexOf('\nendstream')), 'latin1')).toString('latin1')
}

/** Reads a zip by the list at its end, as PowerPoint does. */
export function unzip(bytes: Uint8Array): ReadonlyMap<string, Buffer> {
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
export const every = (root: Element, name: string) => [...everyElement(root)].filter((one) => one.name === name)

export function boardOf(edits: readonly BoardEdit[], upload: Uint8Array = new Uint8Array()) {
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
export const frame = (id: string, x: number, label: string) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 100, height: 80, label, clip: true }) satisfies BoardEdit
export async function slideOf(state: ReturnType<typeof boardOf>) {
  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    made = value(await pptx(sheets, 'Board', fonts)),
    files = unzip(made.bytes)
  const read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
  return { slide: read('ppt/slides/slide1.xml'), links: read('ppt/slides/_rels/slide1.xml.rels'), files, ...made }
}
export const only = (root: Element, name: string) => value(every(root, name)[0]).attributes

/** A JPEG in passes, made by another program: 16 dots of red on the left and 16 of blue on the right. */
export const redAndBlue = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wgARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAME/8QAFgEBAQEAAAAAAAAAAAAAAAAABQQG/9oADAMBAAIQAxAAAAHEJm4B/N//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAEFAg//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAEDAQE/AT//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/AT//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAY/Ag//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAE/IQ//2gAMAwEAAgADAAAAEPPP/8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAwEBPxA//8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAgEBPxA//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPxAP/9k=',
  'base64',
)
export const written: readonly BoardEdit[] = [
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
export const orders = [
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
export const kinds = [
  ...(['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const),
  ...(['radar', 'funnel', 'waterfall'] as const),
] as const
