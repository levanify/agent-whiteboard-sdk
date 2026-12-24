import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  type FontBook,
  find,
  isRefusal,
  labelRoom,
  labelsOf,
  loadFonts,
  OpenArtifact,
  pdf,
  pptx,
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
  }),
  host = { context }
/** A line as it was saved before it could have more than one label. */
const older = {
  id: 'e_1',
  from: { x: 0, y: 0 },
  to: { x: 1000, y: 0 },
  label: 'Next',
  line: 'straight',
}
const file = (edge: object = older) =>
  bytesOfText(JSON.stringify({ version: 1, title: 'Lines', frames: [], edges: [edge] }))
const opened = (edge?: object) => value(boards.open(file(edge), host))
type Session = ReturnType<typeof opened>
const text = (session: Session) => textOfBytes(value(session.save()))
const labels = (session: Session) =>
  value(routes(session.reader)).flatMap((route) => labelsOf(route).map(({ which, x, text }) => [which, x, text]))
/** The edit happens, and undo and redo bring back exactly what was there. */
function undoable(session: Session, ...edits: readonly BoardEdit[]) {
  const before = text(session)
  value(session.edit(edits))
  const after = text(session)
  value(session.undo())
  expect(text(session)).toBe(before)
  value(session.redo())
  expect(text(session)).toBe(after)
}
const write = (which: string, more: { label?: string; labelAt?: number | null }): BoardEdit => ({
  ...{ edit: 'labelConnector', id: 'e_1', which },
  ...more,
})

test('a line gets more labels, which are moved, written and taken away one by one', () => {
  const session = opened()
  undoable(session, write('w_2', { label: 'Last', labelAt: 0.9 }))
  undoable(session, write('w_1', { label: 'First', labelAt: 0.1 }))
  expect(labels(session)).toEqual([
    [undefined, 500, 'Next'],
    ['w_1', 100, 'First'],
    ['w_2', 900, 'Last'],
  ])
  undoable(session, write('w_1', { labelAt: 0.3 }))
  undoable(session, write('w_2', { label: 'The end' }))
  undoable(session, { edit: 'labelConnector', id: 'e_1', label: '' })
  expect(labels(session)).toEqual([
    ['w_1', 300, 'First'],
    ['w_2', 900, 'The end'],
  ])
  undoable(session, write('w_1', { label: '' }))
  undoable(session, write('w_2', { label: ' ' }))
  expect(labels(session)).toEqual([])
  expect(text(session)).not.toContain('moreLabels')
})
test('a new label without a place goes where the line has most room', () => {
  const session = opened()
  value(session.edit([write('w_1', { label: 'A' }), write('w_2', { label: 'B' })]))
  expect(labels(session).map(([, x]) => x)).toEqual([500, 250, 750])
})
test('a label that is not there cannot be moved, and the refusal says what to do', () => {
  const session = opened()
  expect(session.edit([write('w_1', { labelAt: 0.2 })])).toMatchObject({
    refused: 'invalid',
    message: 'This connector has no label w_1 yet. Say what it reads to add it',
  })
  expect(session.edit([write('first', { label: 'A' })])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([write('w_1', { label: 'A', labelAt: 2 })])).toMatchObject({ refused: 'invalid' })
})
test('a line is drawn with all its labels and its flow at once, and a copy has them too', () => {
  const session = boards.create('Lines', host)
  const line = { from: { x: 0, y: 0 }, to: { x: 400, y: 0 }, label: 'Go', flow: 'fast' } as const
  undoable(session, { edit: 'connectFrames', id: 'e_1', ...line, moreLabels: [{ text: 'Mind the gap', at: 0.8 }] })
  expect(labels(session)).toEqual([
    [undefined, 200, 'Go'],
    ['w_1', 320, 'Mind the gap'],
  ])
  const [saved] = JSON.parse(text(session)).edges
  value(session.edit([{ edit: 'insertFrames', frames: [], connectors: [{ ...saved, id: 'e_2' }], x: 0, y: 300 }]))
  expect(JSON.parse(text(session)).edges[1]).toMatchObject({ flow: 'fast', moreLabels: saved.moreLabels })
})
test('two people write on one line at once, but not on one label', () => {
  const first = file({ ...older, moreLabels: [{ id: 'w_1', text: 'One', at: 0.2 }] }),
    ann = new OpenArtifact(board, first),
    ben = new OpenArtifact(board, first)
  const said = (one: typeof ann, edit: BoardEdit) => {
    const done = one.request([edit], context(), undefined)
    if ('refusal' in done) throw new Error(done.refusal.message)
    return done
  }
  const hers = said(ann, write('w_1', { label: 'By Ann' })),
    his = said(ben, write('w_2', { label: 'By Ben', labelAt: 0.8 }))
  expect(ann.clashes(hers.touched, his.touched)).toBe(false)
  expect(ann.accept(his.edits, undefined)).not.toHaveProperty('refusal')
  expect(textOfBytes(ann.save())).toContain('By Ann')
  expect(textOfBytes(ann.save())).toContain('By Ben')
  const again = said(new OpenArtifact(board, first), write('w_1', { labelAt: 0.4 }))
  expect(ann.clashes(hers.touched, again.touched)).toBe(true)
})
test('words are found and replaced in every label of a line', () => {
  const session = opened({ ...older, moreLabels: [{ id: 'w_1', text: 'Next week', at: 0.2 }] })
  expect(find(value(session.reader), { text: 'next' }).map(({ key, box }) => [key, box.x + box.width / 2])).toEqual([
    ['e_1/w_1', 200],
    ['e_1', 500],
  ])
  undoable(session, { edit: 'replaceText', find: 'week', by: 'month' })
  expect(labels(session).map(([, , words]) => words)).toEqual(['Next', 'Next month'])
  undoable(session, { edit: 'replaceText', find: 'Next month', by: '' })
  expect(labels(session).map(([, , words]) => words)).toEqual(['Next'])
})

test('a line saved with one label opens, is saved and replays as before', () => {
  expect(text(opened())).toBe(textOfBytes(file()))
  const one = new OpenArtifact(board, file())
  one.replay({
    edits: [
      {
        edit: 'labelConnector',
        version: 1,
        recorded: { changes: [{ id: 'e_1', before: { label: 'Next' }, after: { label: 'Then' } }] },
      },
    ],
    results: undefined,
  })
  expect(textOfBytes(one.save())).toBe(textOfBytes(file({ ...older, label: 'Then' })))
})

test('a flow is turned on and off for many lines, and stands still in the picture and in files', async () => {
  const session = opened({ ...older, moreLabels: [{ id: 'w_1', text: 'Close to the edge', at: 1 }] })
  const plain = textOfBytes(
    value(vector(value(session.reader), { x: 0, y: -50, width: 1000, height: 100 }, fonts)).bytes,
  )
  expect(plain).not.toContain('stroke-dashoffset')
  undoable(session, { edit: 'styleConnectors', ids: ['e_1'], flow: 'medium' })
  const svg = textOfBytes(value(vector(value(session.reader), { x: 0, y: -50, width: 1000, height: 100 }, fonts)).bytes)
  expect(svg).toContain('stroke-dasharray="0 32" stroke-dashoffset="16"')
  expect(svg).not.toMatch(/<animate|animation|<style/)
  expect(svg).toContain('Close to the edge')
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one'))
  // The label at the end sticks out of the line, and the picture has room for it.
  expect((sheets[0]?.area.x ?? 0) + (sheets[0]?.area.width ?? 0)).toBeGreaterThan(1050)
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  expect(value(await pptx(sheets, 'Board', fonts)).leftOut).toContain(
    'The dots that move along a line do not show in PowerPoint',
  )
  undoable(session, { edit: 'styleConnectors', ids: ['e_1'], flow: null })
  expect(text(session)).not.toContain('flow')
})

test.each([
  ['beside each other', { x: 95, y: 0 }],
  ['above each other', { x: 0, y: 40 }],
  ['on a slope', { x: 60, y: 30 }],
])('labels on a line that is too short for them stand apart: %s', (_, to) => {
  const session = opened({
    ...older,
    ...{ to, label: 'first' },
    moreLabels: [
      { id: 'w_1', is: { text: 'second', at: 0.75 } },
      { id: 'w_2', is: { text: 'third', at: 0.8 } },
    ].map(({ id, is }) => ({ id, ...is })),
  })
  const [route] = value(routes(session.reader))
  if (route === undefined) throw new Error('No line')
  const rooms = labelsOf(route).map((label) => labelRoom(label, route.look))
  expect(rooms).toHaveLength(3)
  for (const [at, one] of rooms.entries())
    for (const other of rooms.slice(at + 1))
      expect(
        one.x + one.width <= other.x ||
          other.x + other.width <= one.x ||
          one.y + one.height <= other.y + 0.01 ||
          other.y + other.height <= one.y + 0.01,
      ).toBe(true)
})
