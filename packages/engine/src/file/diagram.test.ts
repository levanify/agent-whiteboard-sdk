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
    'classDiagram; note A thought',
    'erDiagram; PERSON ??--|| ORDER : claims',
    'sequenceDiagram; Item fn',
  ]) {
    expect(session.edit([sequence, { ...uml, source }])).toMatchObject({ refused: 'unsupported' })
  }
  expect(session.save()).toEqual(saved)
})

const imported = (source: string) => {
  const session = boards.create('Models', host())
  const before = session.save()
  value(session.edit([{ edit: 'importDiagram', x: 0, y: 0, source }]))
  const made = scene(session.reader),
    edges = [...(session.reader?.edges.values() ?? [])]
  value(session.undo())
  expect(session.save()).toEqual(before)
  return { made, edges, box: (name: string) => made.find(({ label }) => label.split('\n').includes(name)) }
}

test('writes the members of a class and the attributes of an entity in their boxes, with room for them', () => {
  const { made, box } = imported(`classDiagram
    %% what lives here
    class Animal {
      +String name
      +eat(food) void
      +sleep()
      +drink()
    }
    <<interface>> Walks
    Dog : +bark()
    Animal <|-- Dog
    Walks <|.. Dog`)
  expect(made.map(({ label }) => label)).toEqual([
    'Animal\n+String name\n+eat(food) void\n+sleep()\n+drink()',
    '«interface»\nWalks',
    'Dog\n+bark()',
  ])
  expect(box('Animal')?.runs?.[0]).toEqual({ text: 'Animal', bold: true })
  expect(box('Animal')?.height).toBeGreaterThan(box('Dog')?.height ?? Infinity)
  // What the others inherit from stands above them.
  expect((box('Animal')?.y ?? 0) + (box('Animal')?.height ?? 0)).toBeLessThan(box('Dog')?.y ?? 0)
  const er = imported(`erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
      string name PK "What to call them"
      string email
    }
    ORDER ||--|{ LINE-ITEM : "is made of"
    ORDER }|..|{ ADDRESS : goes`)
  expect(er.made.map(({ label }) => label)).toEqual([
    'CUSTOMER\nstring name PK (What to call them)\nstring email',
    'ORDER',
    'LINE-ITEM',
    'ADDRESS',
  ])
  expect(er.edges.map(({ label, dash }) => [label, dash])).toEqual([
    ['places', undefined],
    ['is made of', undefined],
    ['goes', 'dashed'],
  ])
})

test('draws every relation of a class diagram with its own ends, and the counts beside them', () => {
  const { made, edges } = imported(`classDiagram
    Car *-- Engine
    Club o-- Member
    Till ..> Printer
    Square ..|> Shape
    One -- Two
    Three .. Four
    Later <-- Sooner
    Order "1" --> "many" Line : has`)
  const name = (at: (typeof edges)[number]['from']) => ('id' in at ? made.find(({ id }) => id === at.id)?.label : '')
  expect(
    edges.map(({ from, to, semantic, fromHead, toHead, dash }) => [
      ...[name(from), name(to), semantic?.kind, fromHead, toHead, dash],
    ]),
  ).toEqual([
    ['Car', 'Engine', undefined, 'diamond', 'none', undefined],
    ['Club', 'Member', undefined, 'diamondOpen', 'none', undefined],
    ['Till', 'Printer', undefined, undefined, 'arrow', 'dashed'],
    ['Square', 'Shape', undefined, undefined, 'triangleOpen', 'dashed'],
    ['One', 'Two', undefined, undefined, 'none', undefined],
    ['Three', 'Four', undefined, undefined, 'none', 'dashed'],
    ['Sooner', 'Later', 'association', undefined, undefined, undefined],
    ['Order', 'Line', 'association', undefined, undefined, undefined],
  ])
  expect(edges.at(-1)).toMatchObject({ label: 'has', moreLabels: [{ text: '1' }, { text: 'many' }] })
})

test('says which line of a diagram it cannot read', () => {
  const session = boards.create('Models', host())
  const says = (source: string) => session.edit([{ edit: 'importDiagram', x: 0, y: 0, source }])
  expect(says('classDiagram\nclass A\nspace Shop {')).toMatchObject({
    refused: 'unsupported',
    message: expect.stringContaining('space Shop {'),
  })
  expect(says('erDiagram\nA {\n  string name\n')).toMatchObject({ refused: 'invalid' })
  expect(says('gitGraph\ncommit')).toMatchObject({ message: expect.stringContaining('gitGraph') })
})
