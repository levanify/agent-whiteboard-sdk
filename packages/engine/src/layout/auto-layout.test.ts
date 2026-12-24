import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { checkBoard } from '../check/check-board.ts'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { type BoardEdit, type BoardReader, board, boards, planLayout, type Route, routes, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import type { LayoutInput } from './auto-layout.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let id = 0
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
type Session = ReturnType<typeof boards.create>
function drawn(...edits: readonly object[]): Session {
  const session = boards.create('Plan', host())
  value(session.edit(edits as BoardEdit[]))
  return session
}
const box = (id: string, x: number, y: number, more: object = {}) => ({
  edit: 'addFrame',
  id: `b_${id}`,
  x,
  y,
  width: 140,
  height: 60,
  label: id,
  clip: true,
  ...more,
})
const arrow = (from: string, to: string) => ({
  edit: 'connectFrames',
  from: { id: `b_${from}`, side: 'top' },
  to: { id: `b_${to}`, side: 'top' },
  label: '',
})
const into = (id: string, parent: string) => ({ edit: 'reparentFrame', id: `b_${id}`, parent: `b_${parent}` })
const faults = ({ reader }: Session) => {
  if (reader === undefined) throw new Error('This board is closed')
  return checkBoard(reader, fonts)
}
const at = (session: Session, id: string) => {
  const frame = scene(session.reader).find((one) => one.id === `b_${id}`)
  if (frame === undefined) throw new Error(`No ${id}`)
  return { x: frame.x, y: frame.y }
}
/** Lays out, and shows that one undo gives the very same board back and redo the new one. */
function layOut(session: Session, ids: string, more: Omit<LayoutInput, 'ids'>) {
  const before = value(session.save())
  value(session.edit([{ edit: 'layoutFrames', ids: ids.split(' ').map((id) => `b_${id}`), ...more }]))
  const after = value(session.save())
  expect(after).not.toEqual(before)
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
  value(boards.open(after, host()))
}
const messy = () =>
  drawn(
    box('start', 500, 300),
    box('left', 20, 10),
    box('right', 60, 40),
    box('end', 300, 500),
    arrow('start', 'left'),
    arrow('start', 'right'),
    arrow('left', 'end'),
    arrow('right', 'end'),
    arrow('end', 'start'),
  )

test('a flow follows its connectors, also when they go round in a circle', () => {
  for (const [direction, along, across] of [
    ['right', 'x', 'y'],
    ['down', 'y', 'x'],
  ] as const) {
    const session = messy()
    layOut(session, 'start left right end', { layout: 'flow', direction })
    const [start, left, right, end] = ['start', 'left', 'right', 'end'].map((id) => at(session, id))
    expect(start?.[along]).toBeLessThan(left?.[along] ?? 0)
    expect(left?.[along]).toBe(right?.[along])
    expect(left?.[across]).not.toBe(right?.[across])
    expect(right?.[along]).toBeLessThan(end?.[along] ?? 0)
    expect(faults(session)).toEqual([])
    // The group stays where it was.
    expect(Math.min(...[start, left, right, end].map((one) => one?.x ?? 0))).toBe(20)
    expect(Math.min(...[start, left, right, end].map((one) => one?.y ?? 0))).toBe(10)
  }
})

test('a tree puts children under their parent, and a grid fills rows', () => {
  const tree = drawn(
    ...['root', 'a', 'b', 'c'].map((id, i) => box(id, i * 30, i * 20)),
    arrow('root', 'a'),
    arrow('root', 'b'),
    arrow('b', 'c'),
  )
  layOut(tree, 'root a b c', { layout: 'tree' })
  expect(at(tree, 'root').y).toBeLessThan(at(tree, 'a').y)
  expect(at(tree, 'a').y).toBe(at(tree, 'b').y)
  expect(at(tree, 'c')).toEqual({ x: at(tree, 'b').x, y: expect.any(Number) })
  expect(at(tree, 'c').y).toBeGreaterThan(at(tree, 'b').y)
  const grid = drawn(...['a', 'b', 'c', 'd'].map((id, i) => box(id, i * 7, i * 5)))
  layOut(grid, 'a b c d', { layout: 'grid', columns: 2, gap: 20 })
  expect(['a', 'b', 'c', 'd'].map((id) => at(grid, id))).toEqual([
    { x: 0, y: 0 },
    { x: 160, y: 0 },
    { x: 0, y: 80 },
    { x: 160, y: 80 },
  ])
})

test('a grid keeps the order in which people read the frames', () => {
  const session = drawn(
    box('third', 0, 90, { height: 120 }),
    box('fourth', 200, 100),
    box('second', 740, 20),
    box('first', 30, 0),
  )
  layOut(session, 'third fourth second first', { layout: 'grid', columns: 4 })
  const order = ['first', 'second', 'third', 'fourth'].map((id) => at(session, id).x)
  expect(order).toEqual(order.toSorted((a, b) => a - b))
})

test('frames in lanes stay in their lane, in the column of their step', () => {
  const lane = (id: string, y: number, width = 900) => box(id, 0, y, { width, height: 160, label: '' })
  const steps = (width?: number) =>
    drawn(
      lane('sales', 0, width),
      lane('store', 160, width),
      box('order', 300, 50),
      box('pick', 40, 200),
      box('bill', 200, 40),
      into('order', 'sales'),
      into('bill', 'sales'),
      into('pick', 'store'),
      arrow('order', 'pick'),
      arrow('pick', 'bill'),
    )
  const session = steps()
  layOut(session, 'order pick bill', { layout: 'flow' })
  const [order, pick, bill] = ['order', 'pick', 'bill'].map((id) => at(session, id))
  expect(order?.y).toBe(50)
  expect(bill?.y).toBe(50)
  expect(pick?.y).toBe(210)
  expect(order?.x).toBeLessThan(pick?.x ?? 0)
  expect(pick?.x).toBeLessThan(bill?.x ?? 0)
  expect(faults(session)).toEqual([])
  const narrow = steps(460).edit([
    { edit: 'layoutFrames', ids: ['b_order', 'b_pick', 'b_bill'], layout: 'flow' },
  ] as BoardEdit[])
  expect(narrow).toMatchObject({ refused: 'invalid', message: expect.stringContaining('Make the lanes at least') })
})

test('locked frames and frames that were not chosen stay, and nothing is put on top of them', () => {
  const session = drawn(box('a', 0, 0), box('b', 10, 10), box('c', 20, 20), box('fixed', 5, 5), box('other', 200, 0), {
    edit: 'lockFrame',
    id: 'b_fixed',
    locked: true,
  })
  layOut(session, 'a b c fixed', { layout: 'grid' })
  expect(at(session, 'fixed')).toEqual({ x: 5, y: 5 })
  expect(at(session, 'other')).toEqual({ x: 200, y: 0 })
  expect(faults(session)).toEqual([])
  for (const id of ['a', 'b', 'c'])
    value(session.edit([{ edit: 'lockFrame', id: `b_${id}`, locked: true }] as BoardEdit[]))
  expect(session.edit([{ edit: 'layoutFrames', ids: ['b_a', 'b_b'], layout: 'grid' }] as BoardEdit[])).toMatchObject({
    refused: 'locked',
  })
})

test('what lies in a frame goes along, and a parent that is too small says how large it has to be', () => {
  const session = drawn(
    box('card', 0, 0, { width: 300, height: 200 }),
    box('part', 20, 20),
    box('next', 50, 50, { width: 300, height: 200 }),
    into('part', 'card'),
  )
  layOut(session, 'card next part', { layout: 'grid', columns: 1 })
  expect(at(session, 'part')).toEqual({ x: at(session, 'card').x + 20, y: at(session, 'card').y + 20 })
  const small = drawn(
    box('room', 0, 0, { width: 200, height: 100 }),
    ...['a', 'b', 'c'].flatMap((id) => [box(id, 10, 10), into(id, 'room')]),
  )
  expect(
    small.edit([{ edit: 'layoutFrames', ids: ['b_a', 'b_b', 'b_c'], layout: 'grid' }] as BoardEdit[]),
  ).toMatchObject({ refused: 'invalid', message: expect.stringMatching(/"room" .* too small .* at least \d+ x \d+/) })
})

test('nothing to do and frames that do not exist are refused, and viewers do not get the edit', () => {
  expect(board.listed('layoutFrames')?.role).toBe('editor')
  const session = messy(),
    edit = { edit: 'layoutFrames', ids: ['b_start', 'b_left', 'b_right', 'b_end'], layout: 'flow' }
  value(session.edit([edit] as BoardEdit[]))
  expect(session.edit([edit] as BoardEdit[])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ ...edit, ids: ['b_start', 'b_none'] }] as BoardEdit[])).toMatchObject({ refused: 'deleted' })
})

test('lines on no frame stay, and bends go unless both ends moved together', () => {
  const loose = { edit: 'connectFrames', from: { x: 0, y: 900 }, to: { x: 300, y: 900 }, label: 'loose' }
  const half = { edit: 'connectFrames', from: { id: 'b_end', side: 'right' }, to: { x: 900, y: 900 }, label: 'half' }
  const bends = [{ x: -100, y: 450 }]
  const session = messy()
  value(
    session.edit([
      { ...loose, bends: [{ x: 100, y: 800 }] },
      { ...half, bends },
      { ...arrow('start', 'end'), label: 'chosen', bends },
      box('card', 2_000, 0, { width: 400, height: 300, label: '' }),
      ...['one', 'two'].flatMap((id, i) => [box(id, 2_020 + i * 200, 20), into(id, 'card')]),
      { ...arrow('one', 'two'), label: 'inside', bends: [{ x: 2_190, y: 8 }] },
    ] as BoardEdit[]),
  )
  const line = (label: string) => [...(session.reader?.edges.values() ?? [])].find((edge) => edge.label === label),
    before = ['loose', 'half', 'chosen', 'inside'].map(line)
  expect(before.every((edge) => edge?.via !== undefined)).toBe(true)
  layOut(session, 'start left right end card', { layout: 'flow' })
  const [still, partly, chosen, inside] = ['loose', 'half', 'chosen', 'inside'].map(line)
  expect(still).toEqual(before[0])
  expect(partly).toMatchObject({ from: before[1]?.from, to: before[1]?.to })
  expect(partly?.via).toBeUndefined()
  expect(chosen?.via).toBeUndefined()
  expect(inside).toEqual(before[3])
  expect(faults(session)).toEqual([])
})

test('an end that finds its own side goes on doing so', () => {
  const free = { ...arrow('a', 'b'), from: { id: 'b_a', side: 'auto' } }
  const session = drawn(box('a', 0, 0), box('b', 40, 40), free)
  layOut(session, 'a b', { layout: 'flow' })
  expect([...(session.reader?.edges.values() ?? [])]).toMatchObject([{ from: { side: 'auto' }, to: { side: 'left' } }])
})

const plain = (from: string, to: string) => ({
  edit: 'connectFrames',
  from: { id: `b_${from}` },
  to: { id: `b_${to}` },
  label: '',
})
const lines = ({ reader }: Session) => value(routes(reader ?? expect.fail('This board is closed')))

test('the lines of an organization chart all leave below, also when nobody said on which side', () => {
  const links = ['ab', 'ac', 'ad', 'be', 'bf', 'dg', 'dh'].map((pair) => plain(pair.charAt(0), pair.charAt(1)))
  const session = drawn(...Array.from('abcdefgh', (id) => box(id, 0, 0)), ...links)
  layOut(session, 'a b c d e f g h', { layout: 'tree' })
  const starts = lines(session)
    .slice(0, 3)
    .map(({ origin }) => origin)
  expect(starts).toHaveLength(3)
  expect(new Set(starts.map(({ x, y }) => `${x} ${y}`)).size).toBe(1)
  expect(starts[0]?.y).toBe(at(session, 'a').y + 60)
})

test('an arrow back does not lie on the arrow that led there, also when nobody said on which side', () => {
  const session = drawn(
    box('a', 0, 0),
    box('b', 0, 0),
    box('c', 0, 0),
    plain('a', 'b'),
    plain('a', 'c'),
    plain('b', 'a'),
  )
  layOut(session, 'a b c', { layout: 'flow' })
  const [there, , back] = lines(session),
    ends = (one: Route | undefined) => [one?.points[0], one?.points.at(-1)].map((point) => `${point?.x} ${point?.y}`)
  for (const end of ends(back)) expect(ends(there)).not.toContain(end)
})

test('an arrow back over several steps does not end where another one starts', () => {
  const session = drawn(
    ...Array.from('abcd', (id) => box(id, 0, 0)),
    ...['ab', 'bc', 'bd', 'da'].map((pair) => plain(pair.charAt(0), pair.charAt(1))),
  )
  layOut(session, 'a b c d', { layout: 'flow', direction: 'down' })
  const all = lines(session),
    spot = (point: Route['points'][number] | undefined) => `${point?.x} ${point?.y}`
  const starts = all.map(({ points }) => spot(points[0]))
  for (const { points } of all) expect(starts).not.toContain(spot(points.at(-1)))
})

test('steps in the sections of a board stay in their section', () => {
  const section = (id: string, y: number) => [
    box(id, 0, y, { width: 900, height: 200 }),
    {
      edit: 'styleFrame',
      id: `b_${id}`,
      preset: 'section',
      fill: '#eef3f8',
      colour: '#192738',
      size: 16,
      bold: true,
      italic: false,
    },
  ]
  const session = drawn(
    ...section('sales', 0),
    ...section('store', 300),
    ...['order', 'credit'].flatMap((id) => [box(id, 30, 30), into(id, 'sales')]),
    ...['pick', 'pack'].flatMap((id) => [box(id, 30, 330), into(id, 'store')]),
    ...['order credit', 'credit pick', 'pick pack'].map((pair) =>
      arrow(pair.split(' ')[0] ?? '', pair.split(' ')[1] ?? ''),
    ),
  )
  layOut(session, 'order credit pick pack', { layout: 'flow' })
  expect(faults(session)).toEqual([])
  expect(['order', 'credit', 'pick', 'pack'].map((id) => at(session, id).x)).toEqual(
    ['order', 'credit', 'pick', 'pack'].map((id) => at(session, id).x).toSorted((a, b) => a - b),
  )
})

test('connectors there and back do not lie on each other', () => {
  const session = drawn(box('a', 0, 0), box('b', 40, 40), arrow('a', 'b'), arrow('b', 'a'))
  layOut(session, 'a b', { layout: 'flow' })
  const [there, back] = routes(session.reader as BoardReader) as readonly Route[]
  expect(new Set(there?.points.map(({ y }) => y)).size).toBe(1)
  expect(back?.points.slice(1, -1).every(({ y }) => y < at(session, 'a').y)).toBe(true)
  expect(faults(session)).toEqual([])
})

test('a kanban moves as a whole, and nothing is pulled out of its columns', () => {
  const session = drawn(
    { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Launch', columns: [{ id: 'b_c1', title: 'To do' }, 'Done'] },
    { edit: 'addCard', id: 'b_a', column: 'b_c1', title: 'Alpha' },
    { edit: 'addCard', id: 'b_b', column: 'b_c1', title: 'Beta' },
    box('one', 200, 100),
    box('two', 300, 500),
  )
  const seats = () => [...(session.reader?.frames.values() ?? [])].flatMap((one) => (one.parent === null ? [] : [one]))
  const before = seats()
  const all = [...(session.reader?.frames.keys() ?? [])]
  value(session.edit([{ edit: 'layoutFrames', ids: all, layout: 'grid' }]))
  expect(seats()).toEqual(before)
  expect(faults(session)).toEqual([])
  const cards = ['b_a', 'b_b']
  for (const edit of [
    { edit: 'layoutFrames', ids: cards, layout: 'grid' },
    { edit: 'arrangeFrames', ids: cards, axis: 'y', mode: 'start' },
  ] as const)
    expect(session.edit([edit])).toMatchObject({ message: expect.stringContaining('kanban') })
})

test('a flow goes to the left and up, with its arrows on the sides that face each other', () => {
  for (const [direction, axis, leave, arrive] of [
    ['left', 'x', 'left', 'right'],
    ['up', 'y', 'top', 'bottom'],
  ] as const) {
    const session = drawn(box('a', 0, 0), box('b', 30, 30), box('c', 60, 60), arrow('a', 'b'), arrow('b', 'c'))
    layOut(session, 'a b c', { layout: 'flow', direction })
    const [a = 0, b = 0, c = 0] = ['a', 'b', 'c'].map((id) => at(session, id)[axis])
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThan(c)
    // The group still starts where it did.
    expect(at(session, 'c')).toMatchObject({ [axis]: 0 })
    expect([...(session.reader?.edges.values() ?? [])]).toMatchObject([
      { from: { side: leave }, to: { side: arrive } },
      { from: { side: leave }, to: { side: arrive } },
    ])
    expect(faults(session)).toEqual([])
  }
  const tree = drawn(box('a', 0, 0), box('b', 30, 30), box('c', 60, 60), arrow('a', 'b'), arrow('a', 'c'))
  layOut(tree, 'a b c', { layout: 'tree', direction: 'up' })
  expect(at(tree, 'a').y).toBeGreaterThan(at(tree, 'b').y)
  expect(at(tree, 'b').y).toBe(at(tree, 'c').y)
  expect(faults(tree)).toEqual([])
})

test('a circle goes round in the order of the arrows, the way a clock goes', () => {
  const names = ['plan', 'build', 'test', 'ship', 'learn', 'rest']
  const session = drawn(
    ...['test', 'rest', 'plan', 'learn', 'ship', 'build'].map((id, i) =>
      box(id, i * 20, i * 20, { height: 40 + i * 20 }),
    ),
    ...names.map((id, i) => arrow(id, names[(i + 1) % names.length] ?? '')),
  )
  layOut(session, names.join(' '), { layout: 'circle' })
  const centres = names.map((id) => {
    const frame = scene(session.reader).find((one) => one.id === `b_${id}`)
    return { x: (frame?.x ?? 0) + (frame?.width ?? 0) / 2, y: (frame?.y ?? 0) + (frame?.height ?? 0) / 2 }
  })
  const turns = centres.map((a, i) => {
    const b = centres[(i + 1) % 6] ?? a,
      c = centres[(i + 2) % 6] ?? a
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
  })
  expect(turns.every((turn) => turn > 0)).toBe(true)
  expect(faults(session)).toEqual([])
})

test('frames that hold still stay, and nothing goes on top of them', () => {
  const session = drawn(...['a', 'b', 'c', 'd'].map((id, i) => box(id, i * 10, i * 10)))
  layOut(session, 'a b c d', { layout: 'grid', hold: ['b_c'] })
  expect(at(session, 'c')).toEqual({ x: 20, y: 20 })
  expect(faults(session)).toEqual([])
  const no = session.edit([{ edit: 'layoutFrames', ids: ['b_a', 'b_b'], layout: 'grid', hold: ['b_gone'] }])
  expect(no).toMatchObject({ refused: 'deleted' })
})

test('a layout goes where it is asked to, with the columns that fit, or says how much room it needs', () => {
  const session = drawn(...['a', 'b', 'c', 'd', 'e'].map((id, i) => box(id, i * 10, i * 10)))
  layOut(session, 'a b c d e', { layout: 'grid', gap: 20, into: { x: 1000, y: 500, width: 480 } })
  expect(['a', 'c', 'd'].map((id) => at(session, id))).toEqual([
    { x: 1000, y: 500 },
    { x: 1320, y: 500 },
    { x: 1000, y: 580 },
  ])
  const ids = ['b_a', 'b_b', 'b_c'],
    small = { x: 0, y: 0, width: 200, height: 100 }
  expect(session.edit([{ edit: 'layoutFrames', ids, layout: 'grid', into: small }])).toMatchObject({
    refused: 'invalid',
    message: 'This needs 140 x 260. Give it a larger rectangle, or a smaller gap',
  })
  value(
    session.edit([
      box('room', 980, 480, { width: 900, height: 400 }),
      ...['a', 'b'].map((id) => into(id, 'room')),
    ] as BoardEdit[]),
  )
  const inRoom = { edit: 'layoutFrames', ids: ['b_a', 'b_b'], layout: 'grid' } as const
  expect(session.edit([{ ...inRoom, into: { x: 1700, y: 500 } }])).toMatchObject({
    message: expect.stringContaining('stick out of "room"'),
  })
  value(session.edit([{ ...inRoom, into: { x: 1040, y: 520 } }]))
  expect(at(session, 'a')).toEqual({ x: 1040, y: 520 })
})

test('a plan says where everything would go and changes nothing', () => {
  const session = messy(),
    before = session.save(),
    asked = { ids: ['b_start', 'b_left', 'b_right', 'b_end'], layout: 'tree', direction: 'left' } as const
  const reader = session.reader ?? expect.fail('This board is closed'),
    plan = value(planLayout(reader, asked))
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'layoutFrames', ...asked }]))
  for (const { id, x, y } of plan.frames) expect(at(session, id.slice(2))).toEqual({ x, y })
  expect(plan.frames.length).toBeGreaterThan(2)
  expect(plan.connectors.length).toBeGreaterThan(0)
})

test('notes are sorted into groups by tag, colour or author, each under its name', () => {
  const session = drawn(...['a', 'b', 'c', 'd', 'e'].map((id, i) => box(id, i * 10, i * 10))),
    start = session.save()
  const tag = (name: string) => ({ name, colour: '#ffdd66' })
  value(
    session.edit([
      { edit: 'tagFrames', ids: ['b_a', 'b_c'], add: [tag('Urgent'), tag('Weekly')] },
      { edit: 'tagFrames', ids: ['b_b'], add: [tag('Later')] },
      { edit: 'restyleFrames', ids: ['b_a', 'b_b', 'b_e'], set: { fill: '#ff7070' } },
    ] as BoardEdit[]),
  )
  const texts = () => scene(session.reader).filter(({ style }) => style?.preset === 'text')
  layOut(session, 'a b c d e', { layout: 'groups', by: 'tag' })
  expect(texts().map(({ label }) => label)).toEqual(['Later', 'Urgent', 'No tag'])
  const [later, urgent, none] = texts().map(({ x }) => x)
  expect(['b', 'a', 'd'].map((id) => at(session, id).x)).toEqual([later, urgent, none])
  expect(at(session, 'a').y).toBeGreaterThan(texts()[0]?.y ?? Infinity)
  expect(faults(session)).toEqual([])

  // The names that are chosen as well are used again, and nothing is left to do.
  const all = scene(session.reader).map(({ id }) => id)
  expect(session.edit([{ edit: 'layoutFrames', ids: all, layout: 'groups', by: 'tag' }])).toMatchObject({
    message: 'These frames are laid out like this already',
  })
  value(session.undo())
  expect(texts()).toEqual([])
  layOut(session, 'a b c d e', { layout: 'groups', by: 'colour' })
  expect(texts().map(({ label }) => label)).toEqual(['Red', 'White'])
  value(session.undo())
  layOut(session, 'a b c d e', { layout: 'groups', by: 'author' })
  expect(texts().map(({ label }) => label)).toEqual(['No author'])
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(start)
  const ids = ['b_a', 'b_b']
  expect(session.edit([{ edit: 'layoutFrames', ids, layout: 'groups' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'layoutFrames', ids, layout: 'grid', by: 'tag' }])).toMatchObject({ refused: 'invalid' })
})

test('groups in a frame get their names in that frame, and one that is changed stays when the sorting is undone', () => {
  const session = drawn(
    box('room', 0, 0, { width: 1200, height: 700 }),
    ...['a', 'b', 'c'].map((id, i) => box(id, 40 + i * 10, 40)),
    ...['a', 'b', 'c'].map((id) => into(id, 'room')),
  )
  layOut(session, 'a b c', { layout: 'groups', by: 'colour' })
  const name = scene(session.reader).find(({ label }) => label === 'White')
  expect(name?.parent).toBe('b_room')
  expect(faults(session)).toEqual([])
  value(session.undo())
  expect(session.reader?.frames.size).toBe(4)
})
