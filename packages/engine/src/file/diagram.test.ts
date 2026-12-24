import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, routes, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function host() {
  let next = 0
  return {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      upload: () => undefined,
      now: '2026-01-01T00:00:00Z',
    }),
  }
}
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const sequence = {
  edit: 'insertDiagram',
  kind: 'sequence',
  x: 0,
  y: 20,
  participants: [
    { key: 'a', label: 'App' },
    { key: 'b', label: 'Service' },
  ],
  relations: [
    { from: 'a', to: 'b', label: 'Fetch', kind: 'message' },
    { from: 'b', to: 'a', label: 'Result', kind: 'message' },
  ],
} satisfies BoardEdit
const uml = {
  edit: 'importDiagram',
  x: 0,
  y: 0,
  source: 'classDiagram; class Animal; Animal <|-- Dog; Dog --> Owner : trusts',
} satisfies BoardEdit
const er = { ...uml, y: 300, source: 'erDiagram\nCUSTOMER ||--o{ ORDER : places\nORDER }|--o| INVOICE : billed' }

test('orders directed messages down lifelines and undoes a complete diagram', () => {
  expect(board.listed('insertDiagram')?.role).toBe('editor')
  const session = boards.create('Sequence', host())
  const before = session.save()
  value(session.edit([sequence]))
  const [request, response] = value(routes(session.reader))
  if (request === undefined || response === undefined) throw new Error('Missing sequence messages')
  expect(request).toMatchObject({ label: { text: 'Fetch' }, semantic: { kind: 'message', order: 0 } })
  expect(response).toMatchObject({ label: { text: 'Result' }, semantic: { kind: 'message', order: 1 } })
  expect(response.origin.y).toBeGreaterThan(request.origin.y)
  expect(response.origin.x).toBeGreaterThan(request.origin.x)
  const saved = session.save()
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(saved)
})

test('preserves typed class ends and ER cardinalities after a rename and reopen', () => {
  expect(board.listed('importDiagram')?.role).toBe('editor')
  const session = boards.create('Models', host())
  value(session.edit([uml, er]))
  const frames = scene(session.reader)
  expect(frames.map((item) => item.label)).toEqual(['Animal', 'Dog', 'Owner', 'CUSTOMER', 'ORDER', 'INVOICE'])
  const [animal, dog, , customer] = frames
  if (animal === undefined || dog === undefined || customer === undefined)
    throw new Error('Missing diagram participants')
  value(
    session.edit([
      { edit: 'renameFrame', id: dog.id, label: 'Hound' },
      { edit: 'renameFrame', id: customer.id, label: 'CLIENT' },
    ]),
  )
  const reopened = value(boards.open(value(session.save()), host()))
  expect(scene(reopened.reader).map((item) => item.label)).toEqual([
    'Animal',
    'Hound',
    'Owner',
    'CLIENT',
    'ORDER',
    'INVOICE',
  ])
  expect(Array.from(reopened.reader?.edges.values() ?? [])).toMatchObject([
    { from: { id: dog.id }, to: { id: animal.id }, semantic: { kind: 'inheritance' } },
    { label: 'trusts', semantic: { kind: 'association' } },
    { from: { id: customer.id }, semantic: { kind: 'er', from: 'one', to: 'zeroOrMany' } },
    { semantic: { kind: 'er', from: 'oneOrMany', to: 'zeroOrOne' } },
  ])
})

test('rejects mixed endpoint kinds and refuses invalid imported structures atomically', () => {
  expect(board.listed('importDiagram')?.role).toBe('editor')
  const session = boards.create('Kinds', host())
  value(session.edit([uml, er]))
  const saved = value(session.save())
  const edge = Array.from(session.reader?.edges.values() ?? []).at(0)
  const entity = scene(session.reader).at(3)
  if (edge === undefined || entity === undefined) throw new Error('Missing association')
  expect(
    session.edit([{ edit: 'reconnectFrames', id: edge.id, from: edge.from, to: { id: entity.id, side: 'left' } }]),
  ).toMatchObject({ refused: 'invalid' })
  expect(
    boards.open(bytesOfText(textOfBytes(saved).replace('"entity":"class"', '"entity":"er"')), host()),
  ).toMatchObject({ refused: 'invalid' })
  expect(
    session.edit([{ ...sequence, relations: [{ from: 'a', to: 'z', kind: 'message', label: 'Missing' }] }]),
  ).toMatchObject({ refused: 'invalid' })
  for (const source of [
    'classDiagram; class A { +name }',
    'erDiagram; PERSON ??--|| ORDER : claims',
    'classDiagram; click Item fn',
  ]) {
    expect(session.edit([sequence, { ...uml, source }])).toMatchObject({ refused: 'unsupported' })
  }
  expect(session.save()).toEqual(saved)
})
