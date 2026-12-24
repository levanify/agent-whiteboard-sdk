import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  checkBoard,
  connectorMarks,
  describeBoard,
  type FontBook,
  isRefusal,
  loadFonts,
  OpenArtifact,
  pdf,
  pptx,
  preview,
  type Refusal,
  routes,
  sheetsOf,
  vector,
} from '../../index.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let made = 0
const context = () => ({
  ids: { next: () => String(++made) },
  author: 'u_1',
  now: '2026-01-01T00:00:00Z',
  upload: () => undefined,
})
const line = { id: 'e_1', from: { x: 0, y: 0 }, to: { x: 400, y: 0 }, label: 'has', line: 'straight' }
const file = (edge: object = line) =>
  bytesOfText(JSON.stringify({ version: 1, title: 'Lines', frames: [], edges: [edge] }))
const opened = (edge?: object) => value(boards.open(file(edge), { context }))
type Session = ReturnType<typeof opened>
const text = (session: Session) => textOfBytes(value(session.save()))
const saved = (session: Session) => JSON.parse(text(session)).edges[0]
const svg = (session: Session) =>
  textOfBytes(value(vector(value(session.reader), { x: -50, y: -100, width: 500, height: 200 }, fonts)).bytes)
function undoable(session: Session, edit: BoardEdit) {
  const before = text(session)
  value(session.edit([edit]))
  const after = text(session)
  value(session.undo())
  expect(text(session)).toBe(before)
  value(session.redo())
  expect(text(session)).toBe(after)
}
const style = (look: object) => ({ edit: 'styleConnectors', ids: ['e_1'], ...look }) as BoardEdit

test.each(['bars', 'cross', 'one', 'many', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'] as const)(
  'a line ends with %s on the board, in a picture, in a PDF and in PowerPoint, and an agent reads it back',
  async (toHead) => {
    const session = opened(),
      before = svg(session)
    undoable(session, style({ toHead }))
    expect(svg(session)).not.toBe(before)
    expect(describeBoard(value(session.reader))).toMatchObject({ connectors: [{ toHead }] })
    const [route] = value(routes(session.reader)),
      drawn = value(route?.arrow.heads[0]).path
    // It is all at the end of the line, inside the last twenty units.
    const across = [...drawn.matchAll(/[MLC ](-?[\d.]+) -?[\d.]+/g)].map(([, x]) => Number(x))
    expect(Math.min(...across)).toBeGreaterThan(380)
    expect(Math.max(...across)).toBeLessThanOrEqual(400)
    const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one'))
    expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
    expect(value(await pptx(sheets, 'Board', fonts)).leftOut).toEqual([
      'A cross, two bars or a crow’s foot at the end of a line is a drawing of its own in PowerPoint',
    ])
  },
)

test('a crow’s foot has all its signs on the straight part next to its frame', () => {
  const frames = ['b_a', 'b_b'].map((id, at) => ({
    ...{ id, parent: null, x: at * 160, y: at * 160, width: 100, height: 100, label: '', clip: false, locked: false },
  }))
  const session = value(
    boards.open(
      bytesOfText(
        JSON.stringify({
          ...{ version: 1, title: 'Lines', frames },
          edges: [
            {
              ...{ id: 'e_1', from: { id: 'b_a', side: 'right' }, to: { id: 'b_b', side: 'left' }, label: '' },
              ...{ fromHead: 'zeroOrMany', toHead: 'oneOrMany' },
            },
          ],
        }),
      ),
      { context },
    ),
  )
  const points = value(value(routes(session.reader))[0]).points,
    [a, b] = points,
    [c, d] = points.slice(-2)
  expect(Math.abs((b?.x ?? 0) - (a?.x ?? 0))).toBeGreaterThanOrEqual(17)
  expect(Math.abs((d?.x ?? 0) - (c?.x ?? 0))).toBeGreaterThanOrEqual(17)
})

test('a see-through line fades as one thing, and the words on it do not', async () => {
  const session = opened()
  undoable(session, style({ opacity: 0.4, flow: 'slow' }))
  const [group, ...others] = connectorMarks(value(value(routes(session.reader))[0]))
  expect(group).toMatchObject({ tag: 'g', at: { opacity: 0.4 } })
  expect(group?.inside).toHaveLength(3)
  expect(others.map(({ tag, text }) => [tag, text])).toEqual([['text', 'has']])
  expect(svg(session)).toMatch(/<g opacity="0.4"><path /)
  expect(preview(value(session.reader))).toContain('opacity="0.4"')
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one'))
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  // What is as usual is not saved.
  value(session.edit([style({ opacity: 1, flow: null })]))
  expect(text(session)).toBe(textOfBytes(file()))
  expect(session.edit([style({ opacity: 1.5 })])).toMatchObject({ refused: 'invalid' })
})

test('dashes with dots between them', () => {
  const session = opened()
  undoable(session, style({ dash: 'dashDot' }))
  expect(svg(session)).toContain('stroke-dasharray="8 5 2 5"')
})

test('a label stands on the board, on a colour or on nothing', () => {
  const session = opened()
  expect(svg(session)).toContain('paint-order="stroke"')
  undoable(session, { edit: 'labelConnector', id: 'e_1', label: 'owns', labelFill: '#10243f' })
  const dark = svg(session)
  expect(dark).toMatch(/<rect [^>]*fill="#10243f"[^>]*\/><text [^>]*fill="#ffffff"[^>]*>owns/)
  expect(dark).not.toContain('paint-order')
  expect(checkBoard(value(session.reader), fonts)).toEqual([])
  // Letters that somebody chose stay, and the check says when they cannot be read.
  value(session.edit([style({ labelColour: '#192738' })]))
  expect(checkBoard(value(session.reader), fonts)).toMatchObject([
    { fault: 'contrast', fix: [{ edit: 'styleConnectors', ids: ['e_1'], labelColour: '#ffffff' }] },
  ])
  undoable(session, style({ labelFill: 'none', labelColour: null }))
  expect(svg(session)).not.toMatch(/<rect [^>]*fill="#10243f"|paint-order/)
  undoable(session, style({ labelFill: null }))
  expect(svg(session)).toContain('paint-order="stroke"')
  expect(session.edit([style({ labelFill: 'red' })])).toMatchObject({ refused: 'invalid' })
})
test('one more label and what is behind all of them are one step', () => {
  const session = opened()
  undoable(session, { edit: 'labelConnector', id: 'e_1', which: 'w_1', label: 'n', labelAt: 0.9, labelFill: '#ffec99' })
  expect(saved(session)).toMatchObject({ labelFill: '#ffec99', moreLabels: [{ id: 'w_1', text: 'n', at: 0.9 }] })
  expect(svg(session).match(/fill="#ffec99"/g)).toHaveLength(2)
})

test('a line that is turned round points the other way, and its bends and labels stay', () => {
  const session = opened({
    ...line,
    ...{
      via: [
        { x: -100, y: 50 },
        { x: 100, y: 80 },
      ],
      fromHead: 'one',
      toHead: 'many',
      labelAt: 0.1,
    },
    moreLabels: [{ id: 'w_1', text: 'n', at: 0.75 }],
  })
  const [before] = value(routes(session.reader))
  undoable(session, { edit: 'turnConnectors', ids: ['e_1'] })
  const [after] = value(routes(session.reader))
  expect(saved(session)).toMatchObject({ from: line.to, to: line.from, fromHead: 'one', toHead: 'many' })
  expect(after?.points).toEqual(before?.points.toReversed())
  expect(after?.label.x).toBeCloseTo(before?.label.x ?? 0)
  expect(after?.more[0]?.x).toBeCloseTo(before?.more[0]?.x ?? 0)
  value(session.edit([{ edit: 'turnConnectors', ids: ['e_1'] }]))
  expect(saved(session)).toMatchObject({ labelAt: 0.1, from: line.from, moreLabels: [{ at: 0.75 }] })
  expect(session.edit([{ edit: 'turnConnectors', ids: ['e_9'] }])).toMatchObject({ refused: 'deleted' })
})

test('two people change different looks of one line at once, but not its direction and an end', () => {
  const ann = new OpenArtifact(board, file())
  const said = (edit: BoardEdit) => {
    const done = new OpenArtifact(board, file()).request([edit], context(), undefined)
    if ('refusal' in done) throw new Error(done.refusal.message)
    return done
  }
  const fades = said(style({ opacity: 0.5 })),
    ends = said(style({ toHead: 'cross' })),
    turns = said({ edit: 'turnConnectors', ids: ['e_1'] }),
    moves = said({ edit: 'reconnectFrames', id: 'e_1', to: { x: 300, y: 300 } })
  expect(ann.clashes(fades.touched, ends.touched)).toBe(false)
  expect(ann.clashes(turns.touched, fades.touched)).toBe(false)
  expect(ann.clashes(turns.touched, moves.touched)).toBe(true)
})
