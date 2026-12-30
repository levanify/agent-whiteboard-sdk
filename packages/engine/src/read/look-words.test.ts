import { expect, test } from 'vitest'
import {
  type Board,
  type BoardReader,
  board,
  differences,
  OpenArtifact,
  preview,
  type RawEdit,
  shapeIn,
  wordsOn,
} from '../index.ts'
import { colourName } from './look-words.ts'

let next = 0
const image = new Uint8Array(62),
  view = new DataView(image.buffer)
image.set([66, 77, 62])
image.set([54, 0, 0, 0, 40, 0, 0, 0], 10)
view.setInt32(18, 400, true)
view.setInt32(22, 200, true)
const other = Uint8Array.from(image)
other[61] = 255
const uploads = new Map([
  ['one', image],
  ['other', other],
])
const context = {
  ids: { next: () => String(++next) },
  author: 'u_1',
  authorName: 'Ann',
  isOwner: true,
  now: '2026-01-01T00:00:00Z',
  upload: (id: string) => uploads.get(id),
}
const settle = { now: context.now, fresh: 'no' } as const
function edit(file: OpenArtifact<BoardReader, Board>, ...edits: readonly RawEdit[]) {
  const result = file.request(edits, context, settle)
  if ('refusal' in result) throw new Error(JSON.stringify(result.refusal))
}
const box = (id: string, x: number) => ({
  edit: 'addFrame',
  id: `b_${id}`,
  x,
  y: 0,
  width: 100,
  height: 60,
  label: id,
  clip: true,
})
const [link, picture, arrow] = ['b_1', 'b_2', 'e_arrow']
function start() {
  next = 0
  const file = new OpenArtifact(board, board.empty('Plan'))
  edit(
    file,
    box('Pay', 0),
    box('Ship', 300),
    box('Rest', 600),
    { edit: 'insertLink', address: 'https://example.com/plan', title: 'The plan', x: 0, y: 200 },
    { edit: 'insertPicture', upload: 'one', x: 400, y: 200, width: 200, label: 'harbour.png' },
    {
      edit: 'connectFrames',
      id: arrow,
      from: { id: 'b_Pay', side: 'right' },
      to: { id: 'b_Ship', side: 'left' },
      label: 'then',
    },
  )
  return file
}
/** What is said about one step, in place of the whole list of edits. */
function said(...edits: readonly RawEdit[]): readonly string[] {
  const file = start(),
    before = new OpenArtifact(board, file.save())
  edit(file, ...edits)
  return differences(before.reader, file.reader).map((one) => one.says)
}

const restyle = (set: object) => ({ edit: 'restyleFrames', ids: ['b_Pay'], set })
const look = (more: object) => ({ edit: 'styleConnectors', ids: [arrow], ...more })
const line = 'the connector from “Pay” to “Ship”'
test.each<[string, RawEdit]>([
  ['Coloured “Pay” yellow', restyle({ fill: '#ffe27a' })],
  ['Took the colour out of “Pay”', restyle({ fill: 'none' })],
  ['Made “Pay” a decision shape, coloured it light blue', restyle({ preset: 'diamond' })],
  ['Made the text of “Pay” red, made the text of it larger', restyle({ colour: '#cc2222', size: 30 })],
  ['Made the text of “Pay” underlined', restyle({ underline: true })],
  ['Made the text of “Pay” a list with bullets', restyle({ list: 'bullets' })],
  ['Put the text of “Pay” to the left', restyle({ align: 'left' })],
  ['Made the border of “Pay” dotted', restyle({ dash: 'dotted' })],
  ['Made “Pay” more see-through', restyle({ opacity: 0.5 })],
  ['Turned “Pay”', restyle({ degrees: 30 })],
  [
    'Changed the look of “Pay”: colour, see-through, text size, bold',
    restyle({ fill: '#ffe27a', size: 30, bold: true, opacity: 0.4 }),
  ],
  [`Made ${line} red`, look({ colour: '#cc2222' })],
  [`Made ${line} dashed`, look({ dash: 'dashed' })],
  [`Made ${line} dashed and dotted`, look({ dash: 'dashDot' })],
  [`Made ${line} more see-through`, look({ opacity: 0.5 })],
  [
    `Made ${line} start with a crow’s foot, for many, made it end with two bars`,
    look({ fromHead: 'many', toHead: 'bars' }),
  ],
  [`Put yellow behind the label of ${line}`, look({ labelFill: '#ffe27a' })],
  [`Put nothing behind the label of ${line}`, { edit: 'labelConnector', id: arrow, labelFill: 'none' }],
  [
    'Turned the connector from “Pay” to “Ship” round, so that it goes from “Ship” to “Pay”',
    { edit: 'turnConnectors', ids: [arrow] },
  ],
  [`Made ${line} curved`, look({ line: 'curved' })],
  [`Made ${line} start with an arrow, made it end with no head`, look({ toHead: 'none', fromHead: 'arrow' })],
  [`Made the label of ${line} larger`, look({ labelSize: 30 })],
  [`Changed the text “then” to “after” on ${line}`, { edit: 'labelConnector', id: arrow, label: 'after' }],
  [`Moved the label of ${line}`, { edit: 'labelConnector', id: arrow, labelAt: 0.2 }],
  [`Bent ${line}`, { edit: 'bendConnector', id: arrow, bends: [{ x: 200, y: 300 }] }],
  [
    'Moved the connector from “Pay” to “Ship”, so that it goes from “Pay” to “Rest”',
    { edit: 'reconnectFrames', id: arrow, to: { id: 'b_Rest', side: 'left' } },
  ],
  [
    'Moved the connector from “Pay” to “Ship”, so that it goes from “Pay” to a place on the board',
    { edit: 'reconnectFrames', id: arrow, to: { x: 400, y: 500 } },
  ],
  ['Linked “Pay” to example.com/pay', { edit: 'linkFrame', id: 'b_Pay', link: 'https://example.com/pay' }],
  ['Pointed “The plan” to example.com/other', { edit: 'setLink', id: link, address: 'https://example.com/other' }],
  [
    'Resized “harbour.png”, cropped it',
    { edit: 'setPicture', id: picture, crop: { x: 0, y: 0, width: 100, height: 100 } },
  ],
  ['Described what is on “harbour.png”', { edit: 'setPicture', id: picture, alt: 'The harbour' }],
  ['Put another picture in the place of “harbour.png”', { edit: 'replacePicture', id: picture, upload: 'other' }],
])('%s', (says, step) => {
  expect(said(step)).toEqual([says])
})

test('colours have the names people give them', () => {
  expect(['#ffe27a', '#ffffff', '#111111', '#cc2222', '#d7f5dc', '#f5a13d'].map(colourName)).toEqual([
    'yellow',
    'white',
    'black',
    'red',
    'light green',
    'orange',
  ])
})

test('the small picture shows shapes, lines, link cards and small pictures as they are, and stays small', () => {
  const file = start()
  edit(file, restyle({ preset: 'diamond', degrees: 30, opacity: 0.5 }), look({ dash: 'dashed', line: 'curved' }), {
    edit: 'connectFrames',
    from: { x: -900, y: 40 },
    to: { id: 'b_Rest', side: 'auto' },
    label: '',
  })
  const small = preview(file.reader)
  expect(small).toMatch(/rotate\(30 50 30\)" opacity="0.5"/)
  expect(small).toContain('stroke-dasharray')
  expect(small).toContain('The plan')
  expect(small).toContain('data:image/bmp')
  // The loose end is inside the picture, which is 320 wide.
  const [, scale, left] = /scale\(([\d.]+)\) translate\((-?[\d.]+) /.exec(small) ?? []
  expect((-900 + Number(left)) * Number(scale) + 160).toBeGreaterThan(0)

  const heavy = Uint8Array.from({ length: 300_000 }, (_, at) => image[at] ?? 7)
  uploads.set('heavy', heavy)
  edit(file, { edit: 'insertPicture', upload: 'heavy', x: 0, y: 400, width: 300, label: 'big.png' })
  expect(preview(file.reader).length).toBeLessThan(20_000)
})

test('a search finds the address of a link and the description of a picture', () => {
  const file = start()
  edit(
    file,
    { edit: 'linkFrame', id: 'b_Pay', link: 'https://example.com/pay' },
    { edit: 'setPicture', id: picture, alt: 'The harbour at dusk' },
  )
  expect(wordsOn(file.reader)).toEqual(
    expect.arrayContaining(['https://example.com/pay', 'https://example.com/plan', 'The harbour at dusk']),
  )
})

test('results of formulas, merged cells, further labels and dots on a line are found and compared in words', () => {
  const file = start(),
    table = {
      edit: 'setBoardTable',
      id: 'b_Rest',
      columns: [
        { id: 'c_1', label: 'City', width: 60 },
        { id: 'c_2', label: 'Orders', width: 60 },
      ],
      rows: [
        { id: 'r_1', height: 24, cells: ['East', 12] },
        { id: 'r_2', height: 24, cells: ['Total', '=B1*2'] },
      ],
    }
  const [first] = file.reader.edges.keys()
  edit(file, table, { edit: 'labelConnector', id: first, which: 'w_1', label: 'Overnight', labelAt: 0.9 })
  const words = wordsOn(file.reader)
  expect(words).toEqual(expect.arrayContaining(['24', 'Overnight']))
  expect(words.join(' ')).not.toContain('[object')

  const before = new OpenArtifact(board, file.save()).reader
  edit(
    file,
    { ...table, rows: [table.rows[0], { ...table.rows[1], cells: ['Total', '=B1*3'] }] },
    { edit: 'labelConnector', id: first, which: 'w_1', label: 'By sea' },
    look({ flow: 'fast' }),
  )
  const says = differences(before, file.reader).map((one) => one.says)
  expect(says[0]).toContain('Changed “=B1*2” to “=B1*3” in the table')
  expect(says[1]).toContain('Changed the text “Overnight” to “By sea” on the connector')
  expect(says[1]).toContain('dots move along')

  const plain = { ...table, rows: [{ id: 'r_1', height: 24, cells: ['East', null] }] }
  edit(file, plain)
  const single = new OpenArtifact(board, file.save()).reader
  edit(file, { ...plain, merges: [{ row: 'r_1', column: 'c_1', toRow: 'r_1', toColumn: 'c_2' }] })
  expect(differences(single, file.reader)[0]?.says).toMatch(/merged/)
})

test('formulas are found, and formulas and flips are told in words', () => {
  const file = start()
  edit(file, { edit: 'addFormula', id: 'b_f', source: 'E = mc^2', x: 0, y: 900 }, restyle({ preset: 'arrowRight' }))
  expect(wordsOn(file.reader)).toContain('E = mc^2')
  const before = new OpenArtifact(board, file.save()).reader
  edit(file, { edit: 'setFormula', id: 'b_f', source: 'a + b' }, { edit: 'flipFrames', ids: ['b_Pay'], axis: 'x' })
  const says = differences(before, file.reader).map((one) => one.says)
  expect(says).toContain('Changed the formula “E = mc^2” to “a + b”')
  expect(says).toContain('Flipped “Pay”')
})

test('a shape with an outline of its own is flipped, becomes a card, and a new outline is told in words', () => {
  const file = start(),
    corner = 'M0 0L10000 10000L0 10000Z',
    pay = () => file.reader.frames.get('b_Pay' as never)
  const plain = new OpenArtifact(board, file.save()).reader
  edit(file, restyle({ outline: corner }))
  expect(differences(plain, file.reader).map((one) => one.says)).toEqual(['Gave “Pay” another outline'])
  edit(file, { edit: 'flipFrames', ids: ['b_Pay'], axis: 'x' })
  const { outlines } = shapeIn(pay()?.style ?? { preset: 'rect' }, 100, 50)
  expect(outlines[0]?.d).toBe('M100 0L0 50L100 50Z')
  edit(file, { edit: 'setCard', id: 'b_Pay', person: 'Ana' })
  expect(pay()?.card?.person).toBe('Ana')
  expect(pay()?.style?.outline).toBeUndefined()
})

test('branches that got another label, came or went are named', () => {
  const file = start(),
    grow = { edit: 'addBranch', id: 'b_Pay', parent: null, position: 0 }
  edit(file, { ...grow, label: 'By card', branch: 'n_1' }, { ...grow, label: 'In cash', branch: 'n_2' })
  const before = new OpenArtifact(board, file.save()).reader
  edit(
    file,
    { edit: 'renameBranch', id: 'b_Pay', branch: 'n_1', label: 'By phone' },
    { edit: 'deleteBranch', id: 'b_Pay', branch: 'n_2' },
    { ...grow, label: 'Later', branch: 'n_3' },
  )
  const [says] = differences(before, file.reader).map((one) => one.says)
  expect(says).toContain('added “Later”, removed “In cash”, renamed “By card” to “By phone”')
})
