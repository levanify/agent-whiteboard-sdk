import { expect, test } from 'vitest'
import {
  besideAll,
  boards,
  copyBoard,
  inserting,
  isRefusal,
  type Refusal,
  readBoardFile,
  readExcalidraw,
  readTable,
  routes,
  saveBoardFile,
  shownTable,
} from '../index.ts'
import { textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
let id = 0
const next = () => `n${++id}`
function open() {
  const session = boards.create('Plan', {
    context: () => ({ ids: { next }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  })
  const reader = () => value(session.reader)
  value(
    session.edit([{ edit: 'addFrame', id: 'b_old', x: 0, y: 20, width: 100, height: 80, label: 'Old', clip: true }]),
  )
  return { session, reader }
}

const shape = (id: string, type: string, x: number, y: number, more: object = {}) => ({
  id,
  type,
  x,
  y,
  width: 100,
  height: 60,
  angle: 0,
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  isDeleted: false,
  ...more,
})
/** A JPEG in passes, made by another program: red on the left and blue on the right. */
const twoColours =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wgARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAME/8QAFgEBAQEAAAAAAAAAAAAAAAAABQQG/9oADAMBAAIQAxAAAAHEJm4B/N//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAEFAg//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAEDAQE/AT//xAAUEQEAAAAAAAAAAAAAAAAAAAAQ/9oACAECAQE/AT//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAY/Ag//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAE/IQ//2gAMAwEAAgADAAAAEPPP/8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAwEBPxA//8QAFBEBAAAAAAAAAAAAAAAAAAAAEP/aAAgBAgEBPxA//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPxAP/9k='
const text = (id: string, containerId: string | null, says: string) =>
  shape(id, 'text', 0, 0, { text: says, originalText: says, fontSize: 24, containerId })
const drawing = (elements: readonly object[], files: object = {}) =>
  JSON.stringify({ type: 'excalidraw', version: 2, elements, files })
const arrow = (id: string, from: string | null, to: string | null, more: object = {}) =>
  shape(id, 'arrow', 100, 30, {
    points: [
      [0, 0],
      [200, 0],
    ],
    startBinding: from === null ? null : { elementId: from, focus: 0, gap: 1 },
    endBinding: to === null ? null : { elementId: to, focus: 0, gap: 1 },
    startArrowhead: null,
    endArrowhead: 'arrow',
    ...more,
  })

test('a drawing comes in as one change with its words, colours, arrows, groups and frames', () => {
  const { session, reader } = open(),
    before = [...reader().frames.values()]
  const read = value(
    readExcalidraw(
      drawing([
        shape('a', 'rectangle', 0, 0, { backgroundColor: '#ffc9c9', groupIds: ['g'] }),
        { ...text('at', 'a', 'Ask'), strokeColor: '#e03131' },
        shape('b', 'diamond', 300, 0, { backgroundColor: '#abc', groupIds: ['g'], angle: Math.PI / 2 }),
        arrow('ab', 'a', 'b'),
        text('abt', 'ab', 'then'),
        shape('f', 'frame', 0, 200, { width: 400, height: 300, name: 'Sprint' }),
        shape('c', 'rectangle', 50, 250, { frameId: 'f', backgroundColor: '#ffffff' }),
        shape('gone', 'rectangle', 0, 0, { isDeleted: true }),
      ]),
      next,
    ),
  )
  const at = besideAll(reader())
  value(session.edit(inserting(read, at.x, at.y)))
  const frames = [...reader().frames.values()],
    named = (label: string) => value(frames.find((one) => one.label === label))
  expect(named('Ask')).toMatchObject({
    width: 100,
    height: 60,
    style: { fill: '#ffc9c9', colour: '#e03131', size: 24 },
  })
  const diamond = value(frames.find((one) => one.style?.preset === 'diamond'))
  expect(diamond.style).toMatchObject({ fill: '#aabbcc', degrees: 90 })
  expect(diamond.x - named('Ask').x).toBe(300)
  expect(diamond.group).toBe(named('Ask').group)
  expect(diamond.group).toBeDefined()
  const inside = value(frames.find((one) => one.parent === named('Sprint').id))
  expect(inside).toMatchObject({ x: 50, y: 50 })
  expect([...reader().edges.values()]).toMatchObject([
    { from: { id: named('Ask').id, side: 'right' }, to: { id: diamond.id }, label: 'then' },
  ])
  // Nothing covers what was there.
  expect(
    Math.min(...frames.filter((one) => one.parent === null && one.label !== 'Old').map(({ x }) => x)),
  ).toBeGreaterThan(100)

  value(session.undo())
  expect([...reader().frames.values()]).toEqual(before)
  expect(reader().edges.size).toBe(0)
})

test('a drawing keeps how its shapes, words and pictures look, and links that are safe', () => {
  const [picture] = value(
    readExcalidraw(
      drawing(
        [
          shape('i', 'image', 0, 0, {
            fileId: 'x',
            opacity: 50,
            scale: [-1, 1],
            crop: { x: 16, y: 0, width: 16, height: 8, naturalWidth: 32, naturalHeight: 16 },
          }),
        ],
        { x: { dataURL: `data:image/jpeg;base64,${twoColours}` } },
      ),
      next,
    ),
  ).frames
  expect(picture).toMatchObject({
    width: 100,
    height: 50,
    artwork: { kind: 'picture', crop: { x: 16, y: 0, width: 16, height: 8 } },
    style: { opacity: 0.5, flipX: true },
  })
  const read = value(
    readExcalidraw(
      drawing([
        shape('o', 'ellipse', 0, 0, {
          strokeColor: '#e03131',
          strokeWidth: 4,
          strokeStyle: 'dashed',
          opacity: 40,
          link: 'https://example.com/a',
        }),
        shape('r', 'rectangle', 0, 100, { roundness: { type: 3 }, strokeColor: 'transparent' }),
        shape('bad', 'diamond', 0, 200, { link: 'javascript:alert(1)' }),
        { ...text('t', null, 'Hello'), fontFamily: 3, textAlign: 'right' },
        shape('e', 'embeddable', 0, 300, { link: 'https://example.com/film' }),
      ]),
      next,
    ),
  )
  const [ellipse, rounded, diamond, words, embed] = read.frames
  expect(ellipse).toMatchObject({
    link: 'https://example.com/a',
    style: {
      preset: 'ellipse',
      fill: 'none',
      borderColour: '#e03131',
      borderWidth: 4,
      dash: 'dashed',
      opacity: 0.4,
    },
  })
  expect(rounded?.style).toMatchObject({ preset: 'rounded', dash: 'none' })
  expect(diamond?.link).toBeUndefined()
  expect(words).toMatchObject({
    label: 'Hello',
    style: { preset: 'text', fill: 'none', font: 'Courier New', align: 'right', size: 24 },
  })
  expect(embed?.artwork).toEqual({ kind: 'link', address: 'https://example.com/film' })
  expect(read.leftOut).toEqual([
    'Hand-drawn lines and lettering became plain ones',
    'A link that is not a web or mail address',
  ])
})

test('lines come in with their ends, bends, heads and looks, where they were in the drawing', () => {
  const read = value(
    readExcalidraw(
      drawing([
        shape('a', 'rectangle', 0, 0),
        shape('b', 'rectangle', 400, 0),
        arrow('curve', 'a', null, {
          points: [
            [0, 0],
            [80, 90],
            [200, 0],
          ],
          roundness: { type: 2 },
          strokeColor: '#1971c2',
          strokeWidth: 4,
          strokeStyle: 'dotted',
          startArrowhead: 'circle_outline',
          endArrowhead: 'triangle',
        }),
        { ...text('ct', 'curve', 'maybe'), strokeColor: '#e03131' },
        shape('plain', 'line', 0, 300, {
          points: [
            [0, 0],
            [50, 50],
          ],
        }),
        shape('closed', 'line', 200, 300, {
          backgroundColor: '#ffc9c9',
          points: [
            [0, 0],
            [50, 50],
            [0, 50],
            [0, 0],
          ],
        }),
      ]),
      next,
    ),
  )
  expect(read.leftOut).toEqual(['Hand-drawn lines and lettering became plain ones'])
  const { session, reader } = open()
  value(session.edit(inserting(read, 1_000, 500)))
  const [curve, plain] = [...reader().edges.values()],
    drawn = value(routes(reader()))
  expect(curve).toMatchObject({
    from: { side: 'right' },
    to: { x: 1_300, y: 530 },
    label: 'maybe',
    colour: '#1971c2',
    width: 4,
    dash: 'dotted',
    line: 'curved',
    fromHead: 'circleOpen',
    toHead: 'triangle',
    labelSize: 24,
    labelColour: '#e03131',
  })
  expect(drawn[0]?.bends).toEqual([{ x: 1_180, y: 620 }])
  expect(plain).toMatchObject({
    from: { x: 1_000, y: 800 },
    to: { x: 1_050, y: 850 },
    line: 'straight',
    fromHead: 'none',
    toHead: 'none',
  })
  const closed = [...reader().frames.values()].find((one) => one.style?.outline !== undefined)
  expect(closed).toMatchObject({
    // Half of its border is outside of the points.
    ...{ x: 1_199, y: 799, width: 52, height: 52, label: '' },
    style: { fill: '#ffc9c9', borderColour: '#1e1e1e', borderWidth: 2, outline: 'M0 0L10000 10000L0 10000L0 0Z' },
  })
  value(session.undo())
  expect(reader().edges.size).toBe(0)
  expect([...reader().frames.keys()]).toEqual(['b_old'])
})

test('a line is a shape only when it ends where it starts, as it is filled only then', () => {
  const at = (id: string, points: readonly (readonly number[])[], more: object = {}) =>
    shape(id, 'line', 0, 0, { backgroundColor: '#ffc9c9', points, ...more })
  const corner = [
      [0, 0],
      [80, 0],
      [80, 60],
    ],
    read = value(
      readExcalidraw(
        drawing([
          at('open', corner),
          at('almost', [...corner, [3, 4]], { strokeStyle: 'dashed', strokeColor: 'transparent', angle: Math.PI }),
          shape('over', 'rectangle', 10, 10),
          at('flat', [
            [0, 0],
            [80, 0],
            [0, 0],
          ]),
          shape('pen', 'freedraw', 0, 0, { backgroundColor: '#ffc9c9', points: [...corner, [0, 0]] }),
        ]),
        next,
      ),
    )
  expect(read.connectors).toHaveLength(1)
  // What was drawn over a filled shape stays over it.
  const [first, , ...others] = read.frames
  expect(read.frames[1]?.style?.preset).toBe('rect')
  expect(first?.style).toMatchObject({ fill: '#ffc9c9', dash: 'none', outline: 'M10000 10000L0 10000L0 0L9625 9333Z' })
  expect(first?.style?.degrees).toBeUndefined()
  expect(others.map((one) => one.artwork?.kind)).toEqual(['ink', 'ink'])
  expect(read.leftOut).toContain('An outline that a pen drew lost its fill')
})

test('what a board cannot show is drawn as near as can be and named', () => {
  const read = value(
    readExcalidraw(
      drawing([
        shape('i', 'image', 0, 100, { fileId: 'x' }),
        shape('o', 'ellipse', 0, 0, { backgroundColor: '#ffc9c9', fillStyle: 'hachure', locked: true }),
        arrow('loose', 'o', null, {
          opacity: 30,
          endArrowhead: 'crowfoot_many',
          groupIds: ['g'],
          link: 'https://a.example',
        }),
        shape('p', 'freedraw', 0, 200, {
          points: [
            [0, 0],
            [5, 5],
            [9, 1],
          ],
          pressures: [0.2, 0.5, 0.9],
        }),
        { id: 'bad' },
      ]),
      next,
    ),
  )
  expect(read.connectors).toMatchObject([{ opacity: 0.3, toHead: 'many' }])
  expect(read.frames.filter((one) => one.artwork?.kind === 'ink')).toHaveLength(1)
  for (const says of [/picture/, /hatched/, /locked/, /group/, /link on a line/, /not be read/])
    expect(read.leftOut.filter((one) => says.test(one))).toHaveLength(1)
  const { session } = open()
  value(session.edit(inserting(read, 0, 0)))
})

test('a drawing of only loose lines comes in too', () => {
  const read = value(readExcalidraw(drawing([arrow('x', null, null), arrow('y', null, null, { y: 90 })]), next)),
    { session, reader } = open()
  value(session.edit(inserting(read, 300, 40)))
  expect([...reader().edges.values()].map(({ from, to }) => [from, to])).toEqual([
    [
      { x: 300, y: 40 },
      { x: 500, y: 40 },
    ],
    [
      { x: 300, y: 100 },
      { x: 500, y: 100 },
    ],
  ])
})

test('a drawing larger than one edit still is one change, with arrows across', () => {
  const many = Array.from({ length: 1_500 }, (_, i) =>
    shape(`s${i}`, 'rectangle', i * 200, 0, { backgroundColor: '#ffffff' }),
  )
  const read = value(
      readExcalidraw(
        drawing([
          ...many,
          arrow('x', 's0', 's1499', {
            roundness: {},
            points: [
              [0, 0],
              [100, 80],
              [200, 0],
            ],
          }),
        ]),
        next,
      ),
    ),
    { session, reader } = open()
  value(session.edit(inserting(read, 0, 500)))
  expect(reader().frames.size).toBe(1_501)
  expect(value(routes(reader()))[0]?.bends).toEqual([{ x: 200, y: 610 }])
  value(session.undo())
  expect([...reader().frames.keys()]).toEqual(['b_old'])
})

test('thousands of loose lines still are one change', () => {
  const many = Array.from({ length: 4_500 }, (_, i) => arrow(`a${i}`, null, null, { y: i * 5 })),
    read = value(readExcalidraw(drawing(many), next)),
    { session, reader } = open()
  value(session.edit(inserting(read, 0, 500)))
  expect(reader().edges.size).toBe(4_500)
  expect([...reader().edges.values()].at(-1)?.from).toEqual({ x: 0, y: 500 + 4_499 * 5 })
  value(session.undo())
  expect(reader().edges.size).toBe(0)
})

test('files that are not drawings are refused', () => {
  for (const source of ['', '{', 'null', '[]', '{"type":"other","elements":[]}', drawing([]), drawing([{ type: 'x' }])])
    expect(readExcalidraw(source, next)).toMatchObject({ refused: 'invalid' })
  expect(readExcalidraw(drawing(Array(10_001).fill({})), next)).toMatchObject({ refused: 'too_large' })
})

test('cells become a table, whether from a CSV file or from a spreadsheet', () => {
  const cells = (source: string) => {
    const matrix = value(value(readTable(source, 'Cities', next)).frames[0]?.matrix)
    return [matrix.columns.map(({ label }) => label), ...matrix.rows.map((row) => row.cells)]
  }
  expect(cells('\ufeffCity,People,\r\n"East, ""old""",12,007\r\n\r\n"two\nlines",-4.5,\r\n')).toEqual([
    ['City', 'People', 'Column 3'],
    ['East, "old"', 12, '007'],
    ['two\nlines', -4.5, null],
  ])
  expect(cells('a\tb\n1,5\t2')).toEqual([
    ['a', 'b'],
    ['1,5', 2],
  ])
  expect(cells('a;b\n1,5;2')).toEqual([
    ['a', 'b'],
    ['1,5', 2],
  ])
  expect(value(readTable('Sum\n=A1+1\n=', 'Sums', next)).leftOut).toEqual([expect.stringContaining('came in as text')])
  expect(readTable(' \n', 'None', next)).toMatchObject({ refused: 'invalid' })

  const long = value(readTable(`n\n${'1\n'.repeat(300)}`, 'Long', next))
  expect(long.frames[0]?.matrix?.rows).toHaveLength(256)
  expect(long.leftOut).toEqual(['Only the first 256 of 300 rows are here, because a table holds no more'])
  const { session, reader } = open()
  value(session.edit(inserting(long, 200, 0)))
  expect(reader().frames.size).toBe(2)
  value(session.undo())
  expect([...reader().frames.keys()]).toEqual(['b_old'])
})

test('a board file brings a board back without the people of the first one', () => {
  const { session, reader } = open()
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_two', x: 300, y: 0, width: 100, height: 80, label: 'Two', clip: true },
      { edit: 'connectFrames', from: { id: 'b_old', side: 'right' }, to: { id: 'b_two', side: 'left' }, label: 'on' },
    ]),
  )
  const saved = textOfBytes(value(saveBoardFile(reader(), 'Plan "B"')))
  const file = value(readBoardFile(saved)),
    copy = boards.open(value(copyBoard(file.bytes, 'Copy', next)), { context: () => ({ ids: { next } }) as never })
  expect(file).toMatchObject({ title: 'Plan "B"', frameCount: 2 })
  const opened = value(value(copy).reader)
  expect([...opened.frames.values()].map(({ label, x }) => [label, x])).toEqual([
    ['Old', 0],
    ['Two', 300],
  ])
  expect(opened.frames.has('b_old' as never)).toBe(false)
  expect([...opened.edges.values()].map(({ label }) => label)).toEqual(['on'])
})

test('a board file from before still opens, and a damaged or newer one says so', () => {
  const frame = { id: 'b_1', parent: null, x: 0, y: 0, width: 10, height: 10, label: 'A', clip: true, locked: false }
  const board = { version: 1, title: 'Old', frames: [frame] }
  const file = (more: object) => JSON.stringify({ format: 'agent-whiteboard', version: 1, board, ...more })
  expect(readBoardFile(file({}))).toMatchObject({ title: 'Old', frameCount: 1 })
  expect(readBoardFile(file({ version: 2 }))).toMatchObject({ refused: 'unsupported' })
  expect(readBoardFile(file({ board: { ...board, frames: [{ ...frame, parent: 'b_1' }] } }))).toMatchObject({
    refused: 'invalid',
  })
  expect(readBoardFile(file({ board: { ...board, frames: [frame, frame] } }))).toMatchObject({ refused: 'invalid' })
  for (const text of ['', 'null', '{}', '[1]', `${'['.repeat(200_000)}${']'.repeat(200_000)}`])
    expect(readBoardFile(text)).toMatchObject({ refused: 'invalid' })
})

test('formulas of a table come in as formulas only when somebody asks for it, and mean the cells of the file', () => {
  const source = 'Item,Price,Twice\nTea,3,=B2*2\n\nCake,5,=B$4*2\nAll,=SUM(B2:B4),=Z9\n,=1+,=B1',
    [plain, kept] = [undefined, { formulas: true }].map((how) => value(readTable(source, 'Costs', next, how)))
  expect(plain?.leftOut).toEqual([expect.stringContaining('came in as text')])
  expect(plain?.frames[0]?.matrix?.rows[0]?.cells).toEqual(['Tea', 3, '=B2*2'])
  expect(kept?.leftOut).toEqual([])
  const { session, reader } = open()
  value(session.edit(inserting(value(kept), 200, 0)))
  const [table] = [...reader().frames.values()].flatMap(({ matrix }) => matrix ?? [])
  expect(shownTable(value(table)).rows.map(({ cells }) => cells)).toEqual([
    ['Tea', 3, 6],
    ['Cake', 5, 10],
    ['All', 8, 'No cell Z9'],
    [null, 'Not a formula', 'Cell is gone'],
  ])
  const long = value(readTable(`n\n="${'x'.repeat(2_100)}"`, 'Long', next, { formulas: true }))
  expect(long.leftOut).toEqual([expect.stringContaining('came in as text'), expect.stringContaining('is cut')])
})
test('one picture that a drawing shows a thousand times is not a thousand pictures to keep', () => {
  const bytes = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d494844520000006400000064080200000000000000', 'hex'),
    Buffer.alloc(1_000_000, 7),
  ])
  const files = { f: { dataURL: `data:image/png;base64,${bytes.toString('base64')}` } }
  const times = (count: number) =>
    readExcalidraw(
      drawing(
        Array.from({ length: count }, (_, at) => shape(`p${at}`, 'image', at * 100, 0, { fileId: 'f' })),
        files,
      ),
      next,
    )
  expect(value(times(4)).frames).toHaveLength(4)
  expect(times(100)).toMatchObject({ refused: 'too_large', message: expect.stringContaining('pictures') })
})
