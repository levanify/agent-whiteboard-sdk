import { readFile } from 'node:fs/promises'
import { Result } from 'effect'
import { beforeAll, expect, test } from 'vitest'
import { type FontBook, loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  board,
  boards,
  connectorMarks,
  deletionOf,
  describeBoard,
  framesOf,
  isRefusal,
  OpenArtifact,
  placeOn,
  type Refusal,
  type Route,
  relocated,
  routeEach,
  routes,
  scene,
  vector,
} from '../../index.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { everyElement } from '../../xml/element.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'
import { readXml } from '../../xml/read.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host(start = 0) {
  let id = start
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
const box = { edit: 'addFrame', x: 0, y: 0, width: 100, height: 60, clip: false, label: 'A' } satisfies BoardEdit
const arrow = { edit: 'connectFrames', from: { id: 'b_1' }, to: { id: 'b_2' } } satisfies BoardEdit
/** Two frames next to each other with an arrow, e_3, between them. */
function sample(...edits: readonly BoardEdit[]) {
  const session = boards.create('Lines', host())
  value(session.edit([box, { ...box, x: 300, label: 'B' }, arrow, ...edits]))
  return session
}
type Session = ReturnType<typeof sample>
const seen = (session: Session, id = 'e_3') =>
  value(describeBoard(value(session.reader)).connectors.find((edge) => edge.id === id))
const drawn = (session: Session, id = 'e_3'): Route =>
  value(value(routes(session.reader)).find((route) => route.id === id))
/** The edits happen, and undo and redo bring back exactly what was there. */
function undoable(session: Session, edits: readonly BoardEdit[]) {
  const before = value(session.save())
  value(session.edit(edits))
  const after = value(session.save())
  value(session.undo())
  expect(textOfBytes(value(session.save()))).toBe(textOfBytes(before))
  value(session.redo())
  expect(textOfBytes(value(session.save()))).toBe(textOfBytes(after))
}

test('every connector edit has an example that its own input takes', () => {
  for (const name of [
    'connectFrames',
    'reconnectFrames',
    'styleConnectors',
    'bendConnector',
    'labelConnector',
    'moveConnectors',
  ]) {
    const edit = value(board.listed(name))
    expect(Result.isSuccess(readAs(edit.input, edit.example)), name).toBe(true)
  }
})

test('one property changes on many connectors and leaves the rest alone', () => {
  const session = sample({ ...arrow, id: 'e_other', label: 'Yes', width: 4, dash: 'dotted' })
  undoable(session, [{ edit: 'styleConnectors', ids: ['e_3', 'e_other'], colour: '#ff0000' }])
  expect(seen(session)).toMatchObject({ colour: '#ff0000', label: '' })
  expect(seen(session)).not.toHaveProperty('width')
  expect(seen(session, 'e_other')).toMatchObject({ colour: '#ff0000', width: 4, dash: 'dotted', label: 'Yes' })
  undoable(session, [{ edit: 'styleConnectors', ids: ['e_other'], width: null }])
  expect(seen(session, 'e_other')).not.toHaveProperty('width')
  expect(session.edit([{ edit: 'styleConnectors', ids: ['e_3'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'styleConnectors', ids: ['e_3'], colour: 'red' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'styleConnectors', ids: ['e_3', 'e_gone'], width: 1 }])).toMatchObject({
    refused: 'deleted',
  })
})

test('the picture shows the colour, the pattern and the head at each end', () => {
  const session = sample({
    edit: 'styleConnectors',
    ids: ['e_3'],
    colour: '#aa00bb',
    width: 4,
    dash: 'dashed',
    fromHead: 'diamondOpen',
    toHead: 'arrow',
    labelColour: '#00aa00',
    labelSize: 20,
  })
  value(session.edit([{ edit: 'labelConnector', id: 'e_3', label: 'Go' }]))
  const picture = value(vector(session.reader, { x: 0, y: 0, width: 400, height: 100 }, fonts))
  const parts = [...everyElement(readXml(textOfBytes(picture.bytes)))].map((part) => part.attributes)
  const marks = connectorMarks(drawn(session))
  for (const { at } of marks)
    expect(parts).toContainEqual(Object.fromEntries(Object.entries(at).map(([name, said]) => [name, String(said)])))
  expect(marks[0]?.at).toMatchObject({ stroke: '#aa00bb', 'stroke-width': 4, 'stroke-dasharray': '16 12' })
  const [open, line] = drawn(session).arrow.heads.map((head) => head.look)
  expect(new Set([open, line])).toEqual(new Set(['open', 'line']))
  expect(marks.at(-1)).toMatchObject({ text: 'Go', at: { fill: '#00aa00', 'font-size': 20 } })
})

test('an automatic side follows the frames as they move', () => {
  const session = sample()
  expect(drawn(session).points.at(0)).toEqual({ x: 100, y: 30 })
  expect(drawn(session).points.at(-1)).toEqual({ x: 300, y: 30 })
  value(session.edit([{ edit: 'moveFrame', id: 'b_2', x: 0, y: 300 }]))
  expect(drawn(session).points.at(0)).toEqual({ x: 50, y: 60 })
  expect(drawn(session).points.at(-1)).toEqual({ x: 50, y: 300 })
  value(session.edit([{ edit: 'moveFrame', id: 'b_2', x: -400, y: 0 }]))
  expect(drawn(session).points.at(0)).toEqual({ x: 0, y: 30 })
})

test('a line stands alone, moves, and survives saving', () => {
  const session = sample({
    edit: 'connectFrames',
    id: 'e_line',
    from: { x: 10, y: 200 },
    to: { x: 210, y: 200 },
    line: 'straight',
    toHead: 'none',
    bends: [{ x: 110, y: 260 }],
  })
  expect(drawn(session, 'e_line')).toMatchObject({ arrow: { heads: [] }, bends: [{ x: 110, y: 260 }] })
  undoable(session, [{ edit: 'moveConnectors', ids: ['e_line'], x: 5, y: 10 }])
  expect(drawn(session, 'e_line').points).toEqual([
    { x: 15, y: 210 },
    { x: 115, y: 270 },
    { x: 215, y: 210 },
  ])
  const reopened = value(boards.open(value(session.save()), host(20)))
  expect(routes(reopened.reader)).toEqual(routes(session.reader))
  expect(session.edit([{ edit: 'moveConnectors', ids: ['e_3'], x: 5, y: 10 }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'connectFrames', from: { x: 1, y: 1 }, to: { x: 1, y: 1 }, label: '' }])).toMatchObject({
    refused: 'invalid',
  })
  const near = describeBoard(value(session.reader), { region: { x: 0, y: 200, width: 50, height: 50 } })
  expect(near.connectors.map((edge) => edge.id)).toEqual(['e_line'])
})

test('one end moves to the board and to another frame while the other end stays', () => {
  const session = sample({ ...box, x: 300, y: 300 })
  undoable(session, [{ edit: 'reconnectFrames', id: 'e_3', to: { x: 200, y: 200 } }])
  expect(seen(session)).toMatchObject({ from: { id: 'b_1', side: 'auto' }, to: { x: 200, y: 200 } })
  undoable(session, [{ edit: 'reconnectFrames', id: 'e_3', to: { id: 'b_4', side: 'top' } }])
  expect(drawn(session).points.at(-1)).toEqual({ x: 350, y: 300 })
  expect(session.edit([{ edit: 'reconnectFrames', id: 'e_3', to: { id: 'b_1' } }])).toMatchObject({
    refused: 'invalid',
  })
})

test('a frame with a line on it is not deleted by itself, and takes the line with it when all goes', () => {
  const session = sample({ edit: 'reconnectFrames', id: 'e_3', to: { x: 200, y: 200 } })
  expect(session.edit([{ edit: 'deleteFrame', id: 'b_1' }])).toMatchObject({ refused: 'invalid' })
  value(session.edit([{ edit: 'deleteFrame', id: 'b_2' }]))
  undoable(session, [...deletionOf(value(session.reader), 'b_1')])
  expect(describeBoard(value(session.reader))).toMatchObject({ frames: [], connectors: [] })
})

test('a line passes through its bends, whichever way it is drawn', () => {
  const bends = [
    { x: 150, y: 200 },
    { x: 250, y: 180 },
  ]
  for (const line of ['straight', 'elbow', 'curved'] as const) {
    const session = sample({ edit: 'styleConnectors', ids: ['e_3'], line })
    undoable(session, [{ edit: 'bendConnector', id: 'e_3', bends }])
    const route = drawn(session)
    for (const bend of bends) expect(placeOn(route, bend).distance, line).toBeLessThan(0.001)
    if (line === 'elbow')
      for (const [i, point] of route.points.entries()) {
        const next = route.points[i + 1] ?? point
        expect(next.x === point.x || next.y === point.y).toBe(true)
      }
    expect(seen(session).bends).toEqual(bends)
    undoable(session, [{ edit: 'bendConnector', id: 'e_3', bends: [] }])
    expect(seen(session)).not.toHaveProperty('bends')
  }
})

test('bends stay in place when an end is dragged, and come along when both frames move', () => {
  const session = sample({ edit: 'bendConnector', id: 'e_3', bends: [{ x: 200, y: 150 }] })
  value(session.edit([{ edit: 'reconnectFrames', id: 'e_3', to: { x: 500, y: 90 } }]))
  expect(seen(session).bends).toEqual([{ x: 200, y: 150 }])
  value(session.undo())
  value(
    session.edit([
      { edit: 'moveFrame', id: 'b_1', x: 40, y: 20 },
      { edit: 'moveFrame', id: 'b_2', x: 340, y: 20 },
    ]),
  )
  expect(seen(session).bends).toEqual([{ x: 240, y: 170 }])
})

test('a label is written and moved along the line', () => {
  const session = sample()
  undoable(session, [{ edit: 'labelConnector', id: 'e_3', label: 'Ship it', labelAt: 0.25 }])
  expect(drawn(session).label).toEqual({ x: 150, y: 30, text: 'Ship it' })
  undoable(session, [{ edit: 'labelConnector', id: 'e_3', labelAt: null }])
  expect(drawn(session).label).toEqual({ x: 200, y: 30, text: 'Ship it' })
})

test('diagram links keep the ends that say what they mean, and stay between their frames', () => {
  const session = boards.create('Classes', host())
  value(
    session.edit([
      {
        edit: 'insertDiagram',
        kind: 'class',
        x: 0,
        y: 0,
        participants: [
          { key: 'A', label: 'Dog' },
          { key: 'B', label: 'Animal' },
        ],
        relations: [{ kind: 'inheritance', from: 'A', to: 'B', label: '' }],
      },
    ]),
  )
  const id = value(describeBoard(value(session.reader)).connectors[0]).id
  const heads = () => drawn(session, id).arrow.heads.map((head) => head.look)
  expect(heads()).toEqual(['open'])
  undoable(session, [{ edit: 'styleConnectors', ids: [id], colour: '#225577', line: 'curved' }])
  expect(heads()).toEqual(['open'])
  expect(session.edit([{ edit: 'styleConnectors', ids: [id], toHead: 'circle' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'reconnectFrames', id, to: { x: 0, y: 500 } }])).toMatchObject({ refused: 'invalid' })
})

test('a locked frame keeps its connectors as they are', () => {
  const session = sample({ edit: 'lockFrame', id: 'b_2', locked: true })
  for (const edit of [
    { edit: 'styleConnectors', ids: ['e_3'], width: 3 },
    { edit: 'bendConnector', id: 'e_3', bends: [{ x: 0, y: 0 }] },
    { edit: 'labelConnector', id: 'e_3', label: 'No' },
    { edit: 'reconnectFrames', id: 'e_3', to: { x: 0, y: 200 } },
  ] satisfies readonly BoardEdit[])
    expect(session.edit([edit])).toMatchObject({ refused: 'locked' })
})

test('a connector goes to other frames and places with its bends, unless a frame of it is not there', () => {
  const session = sample(
    { edit: 'reconnectFrames', id: 'e_3', to: { x: 200, y: 200 } },
    { edit: 'bendConnector', id: 'e_3', bends: [{ x: 90, y: 160 }] },
  )
  const state = value(session.reader),
    edge = value([...state.edges.values()][0]),
    [, other] = [...state.frames.keys()]
  expect(framesOf(edge)).toEqual(['b_1'])
  const there = value(relocated(edge, () => other, { x: 300, y: 0 }))
  expect(framesOf(there)).toEqual(['b_2'])
  const [drawnThere] = routeEach([there], scene(state))
  expect(drawnThere?.path).toMatchObject({ bends: [{ x: 390, y: 160 }] })
  expect(relocated(edge, () => undefined, { x: 0, y: 0 })).toBeUndefined()
})

test('a copy keeps loose ends, bends and style', () => {
  const session = sample(
    { edit: 'reconnectFrames', id: 'e_3', to: { x: 200, y: 200 } },
    { edit: 'bendConnector', id: 'e_3', bends: [{ x: 90, y: 160 }] },
    { edit: 'styleConnectors', ids: ['e_3'], dash: 'dotted' },
  )
  const copy = value(boards.duplicate(value(session.save()), 'Copy', host(50)))
  const [edge] = describeBoard(value(copy.reader)).connectors
  expect(edge).toMatchObject({ to: { x: 200, y: 200 }, bends: [{ x: 90, y: 160 }], dash: 'dotted' })
  expect(edge?.from).not.toMatchObject({ id: 'b_1' })
})

const older = {
  version: 1,
  title: 'Before',
  frames: [0, 300].map((x, i) => ({
    id: `b_${i + 1}`,
    parent: null,
    x,
    y: 0,
    width: 100,
    height: 60,
    label: '',
    clip: false,
    locked: false,
  })),
  edges: [{ id: 'e_1', from: { id: 'b_1', side: 'right' }, to: { id: 'b_2', side: 'left' }, label: 'Next' }],
}
test('a board and a reconnection saved before connectors had a look still open and replay', () => {
  const bytes = bytesOfText(JSON.stringify(older))
  const session = value(boards.open(bytes, host()))
  expect(session.save()).toEqual(bytes)
  expect(drawn(session, 'e_1')).toMatchObject({
    points: [{ x: 100 }, { x: 300 }],
    look: { colour: '#192738', width: 2, dash: 'solid', line: 'elbow', fromHead: 'none', toHead: 'triangle' },
  })
  const file = new OpenArtifact(board, bytes),
    [before] = older.edges
  const change = { before, after: { ...before, to: { id: 'b_2', side: 'top' } } }
  file.replay({ edits: [{ edit: 'reconnectFrames', version: 1, recorded: change }], results: undefined })
  expect(describeBoard(file.reader).connectors).toMatchObject([{ to: { id: 'b_2', side: 'top' }, label: 'Next' }])
  file.replay({
    edits: [{ edit: 'restoreConnector', version: 1, recorded: { before: change.after, after: before } }],
    results: undefined,
  })
  expect(file.save()).toEqual(bytes)
})

test('two people change different properties of one connector at the same time', () => {
  const bytes = bytesOfText(JSON.stringify(older)),
    ann = new OpenArtifact(board, bytes),
    ben = new OpenArtifact(board, bytes)
  const said = (file: typeof ann, edit: BoardEdit) => {
    const done = file.request([edit], host().context(), undefined)
    if ('refusal' in done) throw new Error(done.refusal.message)
    return done
  }
  const colour = said(ann, { edit: 'styleConnectors', ids: ['e_1'], colour: '#ff0000' }),
    bend = said(ben, { edit: 'bendConnector', id: 'e_1', bends: [{ x: 200, y: 90 }] })
  expect(ann.clashes(colour.touched, bend.touched)).toBe(false)
  expect(ann.accept(bend.edits, undefined)).not.toHaveProperty('refusal')
  expect(ann.clashes(colour.touched, said(ben, { edit: 'disconnectFrames', id: 'e_1' }).touched)).toBe(true)
  expect(describeBoard(ann.reader).connectors).toMatchObject([{ colour: '#ff0000', bends: [{ x: 200, y: 90 }] }])
})
