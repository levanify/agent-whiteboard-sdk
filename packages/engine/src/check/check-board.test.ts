import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { type BoardEdit, boards, routes } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { checkBoard } from './check-board.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function drawn(...edits: readonly object[]) {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  for (let at = 0; at < edits.length; at += 1_000) value(session.edit(edits.slice(at, at + 1_000) as BoardEdit[]))
  const check = () => {
    if (session.reader === undefined) throw new Error('This board is closed')
    return checkBoard(session.reader, fonts)
  }
  return {
    session,
    check,
    faults: () => check().map(({ fault, ids }) => [fault, ...ids]),
    /** Does what the findings propose, all in one batch as an agent would. */
    repair: () => value(session.edit(check().flatMap(({ fix }) => fix ?? []) as BoardEdit[])),
  }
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
const into = (id: string, parent: string) => ({ edit: 'reparentFrame', id: `b_${id}`, parent: `b_${parent}` })
const arrow = (from: string, to: string, sides = ['right', 'left']) => ({
  edit: 'connectFrames',
  from: { id: `b_${from}`, side: sides[0] },
  to: { id: `b_${to}`, side: sides[1] },
  label: '',
})
const look = (id: string, more: object = {}) => ({
  edit: 'styleFrame',
  id: `b_${id}`,
  preset: 'rect',
  fill: '#ffffff',
  colour: '#192738',
  size: 14,
  bold: false,
  italic: false,
  ...more,
})

test('frames that overlap by mistake are moved apart, and undo brings them back', () => {
  const board = drawn(box('one', 0, 0), box('two', 100, 20), box('three', 260, 0)),
    before = board.session.save()
  expect(board.faults()).toEqual([['overlap', 'b_two', 'b_one']])
  expect(board.check()[0]?.says).toBe('"two" (b_two) covers part of "one" (b_one)')
  board.repair()
  expect(board.faults()).toEqual([])
  value(board.session.undo())
  expect(board.session.save()).toEqual(before)
})

test('what lies on a full frame but is not in it goes beside that frame', () => {
  const board = drawn(
    box('home', 0, 0, { width: 300, height: 200, preset: 'section' }),
    { ...box('in', 20, 20, { width: 260, height: 160 }), parent: 'b_home' },
    box('new', 200, 25, { width: 90, height: 30 }),
  )
  expect(board.faults()).toEqual([['overlap', 'b_new', 'b_in']])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('a large frame in front of a small one goes behind it', () => {
  const board = drawn(box('small', 100, 100), box('ground', 0, 0, { width: 600, height: 400, label: '' }))
  expect(board.faults()).toEqual([['covered', 'b_ground', 'b_small']])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('a label that is cut off gets a larger frame, or smaller letters where there is no room', () => {
  const words = 'A label that says a good deal more than fits in here'
  const free = drawn(box('free', 0, 0, { label: words, height: 30 }))
  expect(free.faults()).toEqual([['text', 'b_free']])
  expect(free.check()[0]?.fix).toMatchObject([{ edit: 'resizeFrame' }])
  const tight = drawn(
    box('room', 0, 0, { width: 160, height: 50, label: '' }),
    box('tight', 10, 5, { label: words, height: 40 }),
    into('tight', 'room'),
  )
  expect(tight.check()[0]?.fix).toMatchObject([{ edit: 'restyleFrames', set: { size: 11 } }])
  for (const board of [free, tight]) {
    board.repair()
    expect(board.faults()).toEqual([])
  }
})

test('smaller letters and a better colour do not undo each other', () => {
  const board = drawn(
    box('room', 0, 0, { width: 160, height: 50, label: '' }),
    box('tight', 10, 5, { label: 'A label that says a good deal more than fits in here', height: 40 }),
    look('tight', { fill: '#ffe9a8', colour: '#ffffff' }),
    into('tight', 'room'),
  )
  expect(board.faults()).toEqual([
    ['text', 'b_tight'],
    ['contrast', 'b_tight'],
  ])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('a connector that runs through a frame leaves from another side', () => {
  const board = drawn(box('a', 0, 0), box('between', 140, 0), box('b', 280, 0), arrow('a', 'b'))
  expect(board.faults()).toEqual([['connector', 'e_1', 'b_between']])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('a frame that sticks out of its parent comes back in', () => {
  const board = drawn(
    box('parent', 0, 0, { width: 400, height: 300, label: '' }),
    box('child', 350, 100),
    box('gone', 900, 0),
    into('child', 'parent'),
    into('gone', 'parent'),
  )
  expect(board.faults().sort()).toEqual([
    ['outside', 'b_child', 'b_parent'],
    ['outside', 'b_gone', 'b_parent'],
  ])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('a frame that nobody would find comes closer', () => {
  const board = drawn(box('a', 0, 0), box('b', 200, 0), box('c', 400, 0), box('lost', 90_000, 50_000))
  expect(board.faults()).toEqual([['stranded', 'b_lost']])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('locked frames are named but not changed', () => {
  const board = drawn(
    box('one', 0, 0),
    box('two', 100, 20),
    { edit: 'lockFrame', id: 'b_one', locked: true },
    {
      edit: 'lockFrame',
      id: 'b_two',
      locked: true,
    },
  )
  expect(board.check()).toMatchObject([{ fault: 'overlap' }])
  expect(board.check()[0]?.fix).toBeUndefined()
})

test('a label behind other frames goes to an edge, and advice names a section when there is no room', () => {
  const board = drawn(box('plan', 0, 0, { width: 400, height: 300 }), box('step', 130, 120), into('step', 'plan'))
  expect(board.faults()).toEqual([['text', 'b_plan', 'b_step']])
  board.repair()
  expect(board.faults()).toEqual([])
  const full = drawn(box('plan', 0, 0, { width: 200, height: 90 }), box('step', 30, 15), into('step', 'plan'))
  expect(full.check()[0]?.says).toMatch(/section, which has its label above it$/)
  value(full.session.edit([look('plan', { preset: 'section', fill: '#eef3f8' })] as BoardEdit[]))
  expect(full.faults()).toEqual([])
})

test('alignment, lists, shapes and the room above a section count when a label is measured', () => {
  const words = 'Six short words fit in here'
  const wide = (id: string, preset: string, more: object = {}) =>
    drawn(box(id, 0, 0, { label: words, width: 120, height: 60 }), look(id, { preset, ...more }))
  expect(wide('box', 'rect').faults()).toEqual([])
  expect(wide('text', 'text', { fill: 'none' }).faults()).toEqual([])
  expect(wide('diamond', 'diamond').faults()).toEqual([['text', 'b_diamond']])
  const section = wide('long', 'section', { size: 18 })
  expect(section.check()[0]?.says).toMatch(/title .* longer than the section is wide/)
  const list = drawn(
    box('list', 0, 0, { label: 'one\ntwo\nthree\nfour', width: 120, height: 50 }),
    look('list', { list: 'bullets', align: 'left', verticalAlign: 'top' }),
  )
  expect(list.faults()).toEqual([['text', 'b_list']])
  for (const board of [wide('diamond', 'diamond'), section, list]) {
    board.repair()
    expect(board.faults()).toEqual([])
  }
})

test('a label without a fill is read against what is behind it', () => {
  const text = look('words', { preset: 'text', fill: 'none' })
  const dark = drawn(
    box('ground', 0, 0, { width: 400, height: 300, label: '' }),
    look('ground', { fill: '#102030' }),
    box('words', 100, 100),
    text,
  )
  expect(dark.faults()).toEqual([['contrast', 'b_words']])
  dark.repair()
  expect(dark.faults()).toEqual([])
  expect(drawn(box('words', 100, 100), text).faults()).toEqual([])
  const faint = drawn(box('faint', 0, 0), look('faint', { colour: '#555555', opacity: 0.3 }))
  expect(faint.faults()).toEqual([['contrast', 'b_faint']])
})

test('shapes that only touch with their empty corners do not overlap, and an outline hides nothing', () => {
  const round = (id: string, x: number, y: number) => [
    box(id, x, y, { width: 100, height: 100 }),
    look(id, { preset: 'ellipse' }),
  ]
  expect(drawn(...round('a', 0, 0), ...round('b', 88, 88)).faults()).toEqual([])
  expect(drawn(...round('a', 0, 0), ...round('b', 60, 0)).faults()).toEqual([['overlap', 'b_b', 'b_a']])
  const ring = drawn(
    box('one', 50, 50),
    box('ring', 0, 0, { width: 400, height: 300, label: '' }),
    look('ring', { fill: 'none' }),
  )
  expect(ring.faults()).toEqual([])
})

test('lines on no frame and lines with bends are checked too, with advice that fits them', () => {
  const line = { edit: 'connectFrames', from: { x: -100, y: 30 }, to: { x: 400, y: 30 }, label: '', line: 'straight' }
  const through = drawn(box('mid', 100, 0), line)
  expect(through.check()).toMatchObject([
    { fault: 'connector', ids: ['e_1', 'b_mid'], says: expect.stringMatching(/from the point -100, 30 .*elbow/) },
  ])
  value(through.session.edit([{ edit: 'styleConnectors', ids: ['e_1'], line: 'elbow' }] as BoardEdit[]))
  expect(through.faults()).toEqual([])
  const bent = drawn(box('a', 0, 0), box('b', 600, 0), box('mid', 300, 200), {
    ...arrow('a', 'b'),
    bends: [{ x: 370, y: 230 }],
  })
  expect(bent.faults()).toEqual([['connector', 'e_1', 'b_mid']])
  value(bent.session.edit([{ edit: 'bendConnector', id: 'e_1', bends: [] }] as BoardEdit[]))
  expect(bent.faults()).toEqual([])
})

test('an arrow that lies on another one is told apart from it', () => {
  const there = arrow('a', 'b')
  const back = drawn(box('a', 0, 0), box('b', 400, 0), there, arrow('b', 'a', ['left', 'right']))
  expect(back.faults()).toEqual([['connector', 'e_2', 'e_1']])
  expect(back.check()[0]?.says).toMatch(/^The connector e_2 from .* lies on the connector e_1 from /)
  back.repair()
  expect(back.faults()).toEqual([])
  // Nor does it end where the other one starts, which would look like one arrow with two heads.
  const spots = value(routes(back.session.reader)).flatMap(({ points }) => [points[0], points.at(-1)])
  expect(new Set(spots.map((spot) => `${spot?.x} ${spot?.y}`)).size).toBe(4)
  const twice = drawn(box('a', 0, 0), box('b', 400, 0), there, there)
  expect(twice.faults()).toEqual([['connector', 'e_2', 'e_1']])
  twice.repair()
  expect(twice.faults()).toEqual([])
  // Two that have nothing to do with each other, on the same way for a while.
  const line = (from: number, to: number, y: number) => ({
    ...{ edit: 'connectFrames', label: '', line: 'straight' },
    ...{ from: { x: from, y }, to: { x: to, y } },
  })
  const [loose] = drawn(line(0, 300, 0), line(200, 600, 1)).check()
  expect(loose).toMatchObject({ ids: ['e_2', 'e_1'], says: expect.stringContaining('bendConnector') })
  expect(loose?.fix).toBeUndefined()
})

test('arrows that cross, share an end or meet for a moment are no faults', () => {
  const tree = drawn(
    ...[box('a', 300, 0), box('b', 0, 200), box('c', 300, 200), box('d', 600, 200), box('e', 300, 400)],
    ...['b', 'c', 'd'].map((id) => arrow('a', id, ['bottom', 'top'])),
    ...['b', 'c', 'd'].map((id) => arrow(id, 'e', ['bottom', 'top'])),
  )
  expect(tree.faults()).toEqual([])
  const line = (x: number, y: number, right: number, down: number) => ({
    ...{ edit: 'connectFrames', label: '', line: 'straight' },
    ...{ from: { x, y }, to: { x: right, y: down } },
  })
  expect(drawn(line(0, 100, 400, 100), line(200, 0, 200, 300), line(0, 0, 400, 300)).faults()).toEqual([])
  expect(drawn(line(0, 0, 300, 0), line(270, 0, 600, 0), line(0, 9, 600, 9)).faults()).toEqual([])
})

test('a thousand arrows are looked at in a moment, also when they all lie on each other', () => {
  const piled = drawn(...[box('a', 0, 0), box('b', 400, 0)], ...Array.from({ length: 1_000 }, () => arrow('a', 'b')))
  const started = performance.now()
  expect(piled.check().length).toBeGreaterThan(900)
  expect(performance.now() - started).toBeLessThan(5_000)
})

test('the label of a connector moves along it when it stands on a frame', () => {
  const board = drawn(box('a', 0, 0), box('b', 900, 0), box('near', 460, 36), {
    ...arrow('a', 'b'),
    label: 'a long label here',
    labelSize: 20,
  })
  expect(board.faults()).toEqual([['connector', 'e_1', 'b_near']])
  board.repair()
  expect(board.faults()).toEqual([])
})

const tag = (ids: readonly string[], ...names: readonly string[]) => ({
  edit: 'tagFrames',
  ids: ids.map((id) => `b_${id}`),
  add: names.map((name) => ({ name })),
})
const react = (id: string) => ({ edit: 'reactToFrame', id: `b_${id}`, emoji: '👍', on: true })
test('tags, reactions, code, cards and shapes with a label across them are no faults', () => {
  const code = 'function add(a, b) {\n\tif (a > 10) {\n\t\treturn "big"\n\t}\n\treturn a + b\n}'
  const board = drawn(
    // Low frames with their tags below them, close together.
    ...['one', 'two', 'three'].map((id, at) => box(id, 0, at * 80)),
    tag(['one', 'two', 'three'], 'Risk', 'Customer'),
    ...['one', 'two', 'three'].map(react),
    // On the lower edge of a frame that is not their parent.
    box('ground', 300, 0, { width: 300, height: 200, label: '' }),
    box('low', 340, 130),
    tag(['low'], 'Risk'),
    react('low'),
    box('code', 700, 0, { width: 260, height: 150, label: code }),
    look('code', { preset: 'code', fill: '#192738', colour: '#e8edf3', language: 'JavaScript', align: undefined }),
    react('code'),
    box('across', 1000, 0, { width: 200, height: 160, label: 'Sort and collate' }),
    look('across', { preset: 'collate' }),
    { edit: 'addKanban', id: 'b_k', x: 0, y: 400, title: 'Launch', columns: [{ id: 'b_todo', title: 'To do' }] },
    { edit: 'addCard', id: 'b_a', column: 'b_todo', title: 'Write the notes for this release', tags: ['Risk'] },
    { edit: 'addCard', id: 'b_b', column: 'b_todo', title: 'Tell everybody', description: 'As before' },
    react('a'),
  )
  expect(board.faults()).toEqual([])
})
test('a label that has too little room because of the tags below it is found, and gets more', () => {
  const label = 'Ask the customers which of these they would pay for, and why',
    note = [box('note', 0, 0, { width: 130, height: 110, label }), look('note', { preset: 'note' })]
  expect(drawn(...note).faults()).toEqual([])
  const board = drawn(...note, tag(['note'], 'Risk', 'Customer', 'Next year'))
  expect(board.faults()).toEqual([['text', 'b_note']])
  board.repair()
  expect(board.faults()).toEqual([])
})

test('ordinary boards have no findings', () => {
  const lanes = drawn(
    box('top', 0, 0, { width: 900, height: 150, label: '' }),
    box('low', 0, 150, { width: 900, height: 150, label: '' }),
    box('spare', 0, 300, { width: 900, height: 150, label: '' }),
    box('end', 0, 450, { width: 900, height: 150, label: '' }),
    box('a', 60, 40),
    box('b', 360, 190),
    box('c', 660, 490),
    ...['a top', 'b low', 'c end'].map((pair) => into(pair[0] ?? '', pair.slice(2))),
    arrow('a', 'b'),
    arrow('b', 'c'),
  )
  const notes = drawn(
    box('plan', 0, 0, { width: 400, height: 300 }),
    box('note', 360, -50, { width: 100, height: 100 }),
    look('note', { preset: 'note', fill: '#ffdd66' }),
    {
      edit: 'drawStroke',
      colour: '#d03050',
      width: 5,
      samples: [0, 200, 420].map((x) => ({ x, y: x / 2, pressure: 0.5 })),
    },
  )
  const sequence = drawn({
    edit: 'insertDiagram',
    kind: 'sequence',
    x: 0,
    y: 0,
    participants: ['Ann', 'Shop', 'Bank'].map((key) => ({ key, label: key })),
    relations: [
      { kind: 'message', from: 'Ann', to: 'Bank', label: 'ask' },
      { kind: 'message', from: 'Bank', to: 'Shop', label: 'ok' },
    ],
  })
  const plain = drawn(box('a', 0, 0), box('b', 140, 0), box('c', 280, 0, { label: 'Two short lines' }))
  for (const board of [drawn(), lanes, notes, sequence, plain]) expect(board.faults()).toEqual([])
})

test('thousands of frames are checked in a moment, also when all of them overlap', { timeout: 60_000 }, () => {
  const many = (step: number) => {
    const frames = Array.from({ length: 3_000 }, (_, i) => box(`f${i}`, (i % 60) * step, Math.floor(i / 60) * 120))
    const arrows = Array.from({ length: 2_999 }, (_, i) => i + 1).filter((i) => i % 60 > 0)
    return drawn(...frames, ...arrows.map((i) => arrow(`f${i - 1}`, `f${i}`)))
  }
  const neat = many(240),
    crowded = many(130),
    start = performance.now()
  expect(neat.check()).toEqual([])
  expect(crowded.check().length).toBeGreaterThan(100)
  // Far more than it takes, so that a busy machine does not fail it.
  expect(performance.now() - start).toBeLessThan(20_000)
})

/** A table with a chart beside it, a schedule, and a kanban with cards in a section. */
const work = [
  box('table', 0, 0, { width: 200, height: 90, label: 'Orders' }),
  {
    edit: 'setBoardTable',
    id: 'b_table',
    columns: [
      { id: 'c_1', label: 'City', width: 100 },
      { id: 'c_2', label: 'Orders', width: 100 },
    ],
    rows: ['East', 'West'].map((city, at) => ({ id: `r_${at}`, height: 30, cells: [city, at + 1] })),
  },
  { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'pie' },
  { edit: 'describeFrame', id: 'b_chart', alt: 'West has twice the orders of East' },
  box('plan', 800, 0, { width: 500, height: 160, label: 'Plan' }),
  { edit: 'addTask', id: 'b_plan', label: 'Design', start: '2026-07-01', end: '2026-07-08' },
  box('sprint', 0, 400, { width: 960, height: 460, label: 'Sprint' }),
  look('sprint', { preset: 'section' }),
  {
    edit: 'addKanban',
    id: 'b_k',
    x: 40,
    y: 440,
    title: 'Launch',
    columns: [1, 2].map((n) => ({ id: `b_c${n}`, title: `Column ${n}` })),
  },
  { edit: 'addCard', id: 'b_a', column: 'b_c1', title: 'Write the release notes for everybody', person: 'Ana' },
  { edit: 'addCard', id: 'b_b', column: 'b_c1', title: 'Second' },
  { edit: 'addCard', id: 'b_c', column: 'b_c2', title: 'Third' },
  into('k', 'sprint'),
  arrow('b', 'c'),
] as const

test('a kanban in a section, a chart and a schedule are drawn that way on purpose', () => {
  expect(drawn(...work).check()).toEqual([])
})

test('cards that somebody left untidy go back to their places in one step', () => {
  const board = drawn(
    ...work,
    { edit: 'moveFrame', id: 'b_b', x: 80, y: 500 },
    { edit: 'moveFrame', id: 'b_c', x: 700, y: 500 },
    { edit: 'resizeFrame', id: 'b_a', width: 240, height: 30 },
  )
  expect(board.faults().map(([fault, id]) => `${fault} ${id}`)).toEqual(
    expect.arrayContaining(['text b_a', 'outside b_c', 'overlap b_b']),
  )
  expect(board.check().flatMap(({ fix }) => fix ?? [])).toEqual([{ edit: 'tidyKanban', id: 'b_k' }])
  board.repair()
  expect(board.check()).toEqual([])
})

test('what covers a card, a title that is too long and dark letters on a dark fill are still found', () => {
  const board = drawn(
    ...work,
    box('over', 75, 540, { width: 180, height: 50, label: '' }),
    { edit: 'renameFrame', id: 'b_c2', label: 'A name that is much longer than this column is wide' },
    { edit: 'resizeFrame', id: 'b_plan', width: 500, height: 70 },
    look('c', { preset: 'rounded', fill: '#1f2a44', colour: '#192738' }),
    { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_1', column: 'c_1' }, fill: '#808080' },
  )
  expect(board.faults()).toEqual([
    ['text', 'b_plan'],
    ['text', 'b_a', 'b_over'],
    ['text', 'b_c2'],
    ['contrast', 'b_c'],
    ['contrast', 'b_table'],
  ])
})
