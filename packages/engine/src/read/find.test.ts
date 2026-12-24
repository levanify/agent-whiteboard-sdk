import { expect, test } from 'vitest'
import { type BoardEdit, boards, find, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

let turn = 0
const host = {
  context: () => ({
    ids: { next: () => String(++turn) },
    author: 'u_1',
    now: '2026-04-01T00:00:00Z',
    upload: () => undefined,
  }),
}
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const box = { edit: 'addFrame', width: 300, height: 200, label: '', clip: true } as const
function filled() {
  const session = boards.create('Board', host)
  value(
    session.edit([
      { ...box, id: 'b_table', x: 0, y: 500 },
      {
        edit: 'setBoardTable',
        id: 'b_table',
        columns: [
          { id: 'c_1', label: 'Plan', width: 100 },
          { id: 'c_2', label: 'Cost', width: 90 },
        ],
        rows: [
          { id: 'r_1', height: 30, cells: ['our plan (a)', 7] },
          { id: 'r_2', height: 40, cells: ['PLAN B', 700] },
        ],
      },
      { edit: 'plotBoardTable', id: 'b_table', kind: 'bar', labels: 'c_1', values: 'c_2' },
      { ...box, id: 'b_locked', x: 0, y: 100, label: 'Plan of others' },
      { ...box, id: 'b_in', x: 10, y: 110, width: 40, height: 40, label: 'plan inside' },
      { edit: 'reparentFrame', id: 'b_in', parent: 'b_locked' },
      { edit: 'lockFrame', id: 'b_locked', locked: true },
      { ...box, id: 'b_map', x: 1000, y: 0, label: 'Map' },
      { edit: 'addBranch', id: 'b_map', parent: null, position: 0, label: 'plan' },
      { ...box, id: 'b_when', x: 0, y: 900 },
      {
        edit: 'setCalendar',
        id: 'b_when',
        calendar: {
          kind: 'standalone',
          tasks: [{ id: 'r_1', label: 'Make a plan', start: '2026-07-01', end: '2026-07-02', lane: 0 }],
          links: [],
        },
      },
      {
        edit: 'connectFrames',
        from: { id: 'b_table', side: 'right' },
        to: { id: 'b_map', side: 'left' },
        label: 'planned',
      },
      { edit: 'addComment', at: 'b_map/0.5/0.5', text: 'Which plan?' },
    ] satisfies BoardEdit[]),
  )
  const seen = (text: string, matchCase = false) => {
    if (session.reader === undefined) throw new Error('Closed')
    return find(session.reader, { text, matchCase })
  }
  return { session, seen }
}

test('finds words everywhere on a board and where they are', () => {
  const { seen } = filled()
  const all = seen('plan').map(({ kind, text }) => `${kind}: ${text}`)
  expect(all.slice(0, 2)).toEqual(['branch: plan', 'comment: Which plan?'])
  expect(all.toSorted()).toEqual([
    'branch: plan',
    'cell: PLAN B',
    'cell: our plan (a)',
    'comment: Which plan?',
    'connector: planned',
    'heading: Plan',
    'label: Plan of others',
    'label: plan inside',
    'task: Make a plan',
  ])
  expect(seen('PLAN', true).map((one) => one.text)).toEqual(['PLAN B'])
  expect(seen('n (a').map((one) => one.text)).toEqual(['our plan (a)'])
  expect(seen('')).toEqual([])
  expect(seen('Cost')[0]?.box).toEqual({ x: 100, y: 500, width: 90, height: 28 })
  expect(seen('plan').find((one) => one.kind === 'branch')?.box).toEqual({ x: 1340, y: 74, width: 168, height: 52 })
})

test('replaces words in one step that can be undone, and leaves the rest', () => {
  const { session, seen } = filled(),
    before = session.save()
  value(session.edit([{ edit: 'replaceText', find: 'plan', by: '$& idea' }]))
  expect(
    seen('$& idea')
      .map((one) => one.text)
      .sort(),
  ).toEqual(['$& idea', '$& idea', '$& idea B', '$& ideaned', 'Make a $& idea', 'our $& idea (a)'])
  // What is locked and comments keep their words, and the chart is still a chart.
  expect(seen('plan').every((one) => one.keeps !== undefined)).toBe(true)
  expect(seen('plan')).toHaveLength(3)
  expect(scene(session.reader).find((one) => one.label === '' && one.matrix)?.matrix).toMatchObject({
    plot: { kind: 'bar' },
    rows: [{ cells: ['our $& idea (a)', 7] }, { cells: ['$& idea B', 700] }],
  })
  expect(value(boards.open(value(session.save()), host)).save()).toEqual(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)

  value(session.edit([{ edit: 'replaceText', find: 'plan', by: '', ids: ['b_map', 'b_table'] }]))
  expect(seen('plan').map((one) => one.text)).toEqual(expect.arrayContaining(['plan', 'Plan', 'Make a plan']))
  expect(seen('our  (a)')).toHaveLength(1)
  expect(session.edit([{ edit: 'replaceText', find: 'nowhere', by: 'x' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'replaceText', find: '700', by: 'x' }])).toMatchObject({ refused: 'invalid' })
})

test('one place at a time comes to the same as all of them at once', () => {
  const one = filled(),
    all = filled(),
    open = one.seen('plan').filter((found) => found.keeps === undefined)
  for (const { key } of open) {
    const before = one.seen('idea').length
    value(one.session.edit([{ edit: 'replaceText', find: 'plan', by: 'idea', at: key }]))
    expect(one.seen('idea'), key).toHaveLength(before + 1)
  }
  value(all.session.edit([{ edit: 'replaceText', find: 'plan', by: 'idea' }]))
  const texts = ({ seen }: typeof one) => seen('idea').map(({ kind, text, box }) => ({ kind, text, box }))
  expect(texts(one)).toEqual(texts(all))
  expect(one.session.edit([{ edit: 'replaceText', find: 'idea', by: 'x', at: 'b_nowhere' }])).toMatchObject({
    refused: 'invalid',
  })
})
test('what is found on a turned frame says how it is turned', () => {
  const session = boards.create('Turned', { context: () => ({ ids: { next: () => '1' }, author: 'u_1' }) as never })
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_1', label: 'Milk', x: 100, y: 0, width: 200, height: 100, clip: true },
      { edit: 'addFrame', id: 'b_2', label: 'Milk', x: 500, y: 0, width: 200, height: 100, clip: true },
      { edit: 'restyleFrames', ids: ['b_1'], set: { degrees: 30 } },
    ]),
  )
  expect(find(session.reader as never, { text: 'milk' }).map(({ turn }) => turn)).toEqual([
    { degrees: 30, x: 200, y: 50 },
    undefined,
  ])
})

const dot = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
)
test('finds and replaces words in links, link cards, pictures and on lines', () => {
  const session = boards.create('Board', {
    context: () => ({ ...host.context(), upload: (id: string) => (id === 'dot' ? dot : undefined) }),
  })
  const add = (edit: BoardEdit) => {
    const before = new Set(session.reader?.frames.keys())
    value(session.edit([edit]))
    const made = [...(session.reader?.frames.keys() ?? [])].find((id) => !before.has(id))
    if (made === undefined) throw new Error('Nothing made')
    return made
  }
  const linked = add({ ...box, x: 0, y: 0 }),
    card = add({ edit: 'insertLink', address: 'https://old.example.com/a', title: 'The old site', x: 400, y: 0 }),
    locked = add({ ...box, x: 400, y: 300 })
  add({ edit: 'insertPicture', upload: 'dot', x: 0, y: 300, width: 50, label: 'dot.png', alt: 'An old mill' })
  value(
    session.edit([
      { edit: 'linkFrame', id: linked, link: 'https://old.example.com/b' },
      { edit: 'connectFrames', id: 'e_on', from: { id: linked }, to: { id: card }, label: 'the old way' },
      { edit: 'connectFrames', id: 'e_held', from: { id: linked }, to: { id: locked }, label: 'old and held' },
      { edit: 'connectFrames', id: 'e_loose', from: { x: 0, y: 900 }, to: { x: 300, y: 900 }, label: 'old line' },
      { edit: 'lockFrame', id: locked, locked: true },
    ]),
  )
  const seen = (text: string) => find(session.reader as NonNullable<typeof session.reader>, { text }),
    said = (text: string) => seen(text).map(({ kind, text }) => `${kind}: ${text}`)
  expect(said('old')).toEqual([
    'link: https://old.example.com/b',
    'connector: the old way',
    'connector: old and held',
    'label: The old site',
    'address: https://old.example.com/a',
    'picture: An old mill',
    'connector: old line',
  ])
  expect(seen('old').filter((one) => one.keeps !== undefined)).toMatchObject([{ on: 'e_held', keeps: 'It is locked' }])

  const before = session.save()
  value(session.edit([{ edit: 'replaceText', find: 'old', by: 'new' }]))
  expect(said('new').toSorted()).toEqual([
    'address: https://new.example.com/a',
    'connector: new line',
    'connector: the new way',
    'label: The new site',
    'link: https://new.example.com/b',
    'picture: An new mill',
  ])
  expect(said('old')).toEqual(['connector: old and held'])
  expect(value(boards.open(value(session.save()), host)).save()).toEqual(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(said('old')).toHaveLength(1)

  // An address that nobody could open is not written, and other words on the same board still are.
  value(session.edit([{ edit: 'replaceText', find: 'new', by: 'n w' }]))
  expect(said('new.example')).toEqual(['link: https://new.example.com/b', 'address: https://new.example.com/a'])
  expect(said('n w')).toHaveLength(4)
  value(session.edit([{ edit: 'replaceText', find: 'n w', by: 'last', ids: ['e_loose'] }]))
  expect(said('last')).toEqual(['connector: last line'])
})

test('replacing words in a styled text keeps the look of each word, and one undo brings the old words back', () => {
  const session = boards.create('Looks', { context: () => ({ ids: { next: () => '1' }, author: 'u_1' }) as never })
  const runs = [
    { text: 'See ' },
    { text: 'Old plan', bold: true },
    { text: ' and old ' },
    { text: 'plan', link: 'https://example.com/' },
  ]
  const done = [
    session.edit([
      { edit: 'addFrame', id: 'b_1', label: 'x', x: 0, y: 0, width: 200, height: 100, clip: true },
      { edit: 'writeFrame', id: 'b_1', runs },
    ]),
    session.edit([{ edit: 'replaceText', find: 'old', by: 'new' }]),
  ]
  expect(done.filter(isRefusal)).toEqual([])
  const now = () => [...(session.reader?.frames.values() ?? [])][0]
  expect(now()).toMatchObject({
    label: 'See new plan and new plan',
    runs: [
      { text: 'See ' },
      { text: 'new plan', bold: true },
      { text: ' and new ' },
      { text: 'plan', link: 'https://example.com/' },
    ],
  })
  session.undo()
  expect(now()).toMatchObject({ label: 'See Old plan and old plan', runs })
})

test('finds and replaces what cards, charts and code say, and makes room for it in a kanban', () => {
  const session = boards.create('Work', host),
    reader = () => session.reader as NonNullable<typeof session.reader>
  const long = 'old words '.repeat(12).trim()
  value(
    session.edit([
      { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Launch', columns: [{ id: 'b_todo', title: 'Old work' }] },
      { edit: 'addCard', id: 'b_first', column: 'b_todo', title: 'An old task', description: long, person: 'Old Ana' },
      { edit: 'addCard', id: 'b_next', column: 'b_todo', title: 'Another' },
      { edit: 'addCard', id: 'b_free', x: 600, y: 0, title: 'Alone', status: 'old', person: 'old' },
      { ...box, id: 'b_code', x: 600, y: 400, label: 'const old = 1' },
      { edit: 'restyleFrames', ids: ['b_code'], set: { preset: 'code', language: 'js' } },
      { edit: 'tagFrames', ids: ['b_code'], add: [{ name: 'old tag' }] },
      { ...box, id: 'b_table', x: 0, y: 900 },
      {
        edit: 'setBoardTable',
        id: 'b_table',
        columns: [
          { id: 'c_1', label: 'Month', width: 100 },
          { id: 'c_2', label: 'Cost', width: 90 },
        ],
        rows: [{ id: 'r_1', height: 30, cells: ['May', 7] }],
      },
      { edit: 'plotBoardTable', id: 'b_table', kind: 'bar', labels: 'c_1', values: 'c_2', title: 'Old costs' },
      { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'line', x: 500, y: 900, yTitle: 'In old money' },
    ] satisfies BoardEdit[]),
  )
  const said = (text: string) =>
    find(reader(), { text })
      .map(({ kind, text, keeps }) => `${kind}: ${text.slice(0, 20)}${keeps === undefined ? '' : ' (kept)'}`)
      .toSorted()
  expect(said('old')).toEqual([
    'description: old words old words ',
    'label: An old task',
    'label: Old work',
    'label: const old = 1',
    'person: Old Ana',
    'person: old',
    'status: old',
    'tag: old tag (kept)',
    'title: In old money',
    'title: Old costs',
  ])
  const frameOf = (id: string) => scene(reader()).find((one) => String(one.id) === id),
    before = session.save(),
    nextAt = frameOf('b_next')?.y ?? 0,
    height = frameOf('b_first')?.height ?? 0
  value(session.edit([{ edit: 'replaceText', find: 'old', by: 'n' }]))
  expect(said('old')).toEqual(['tag: old tag (kept)'])
  expect(frameOf('b_first')?.card).toEqual({ description: long.replaceAll('old', 'n'), person: 'n Ana' })
  expect(frameOf('b_free')?.card).toEqual({ status: 'n', person: 'n' })
  expect(frameOf('b_table')?.matrix?.plot?.title).toBe('n costs')
  expect(frameOf('b_chart')?.chart?.plot.yTitle).toBe('In n money')
  // The card is less high, and the one below it moves up as much.
  const less = height - (frameOf('b_first')?.height ?? 0)
  expect(less).toBeGreaterThan(0)
  expect(nextAt - (frameOf('b_next')?.y ?? 0)).toBe(less)
  expect(value(boards.open(value(session.save()), host)).save()).toEqual(session.save())
  value(session.undo())
  expect(session.save()).toEqual(before)

  // Without words, a part of a card is gone.
  value(session.edit([{ edit: 'replaceText', find: 'old', by: '', ids: ['b_free'] }]))
  expect(frameOf('b_free')?.card).toEqual({})
  value(session.undo())
  expect(session.save()).toEqual(before)
  expect(session.edit([{ edit: 'replaceText', find: 'old', by: 'x'.repeat(150), ids: ['b_free'] }])).toMatchObject({
    refused: 'invalid',
    message: 'The words would be too long for b_free',
  })
})
