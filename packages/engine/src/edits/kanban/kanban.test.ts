import { expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  contentMarks,
  deletionOf,
  describeBoard,
  isRefusal,
  OpenArtifact,
  type Refusal,
  scene,
} from '../../index.ts'
import type { Recorded } from '../../kernel/changes/change.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const todo = 'b_todo',
  doing = 'b_doing',
  done = 'b_done'
function sample() {
  let id = 0
  const session = boards.create('Work', {
    context: () => ({
      ids: { next: () => `x${++id}` },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const names = [
    { id: todo, title: 'To do' },
    { id: doing, title: 'Doing' },
    { id: done, title: 'Done' },
  ]
  value(
    session.edit([
      { edit: 'addKanban', id: 'b_k', x: 100, y: 50, title: 'Launch', columns: names },
      { edit: 'addCard', id: 'b_a', column: todo, title: 'Alpha' },
      { edit: 'addCard', id: 'b_b', column: todo, title: 'Beta', person: 'Ana', due: '2026-07-03', tags: ['docs'] },
      { edit: 'addCard', id: 'b_c', column: todo, title: 'Gamma' },
    ]),
  )
  const frame = (key: string) => {
    const found = scene(session.reader).find((one) => one.id === key)
    if (found === undefined) throw new Error(`No ${key}`)
    return found
  }
  const cards = (column: string) =>
    scene(session.reader)
      .filter((one) => one.parent === column)
      .sort((a, b) => a.y - b.y)
      .map((one) => one.id)
  return { session, frame, cards, edit: (...edits: readonly BoardEdit[]) => session.edit(edits) }
}

test('cards stand below one another inside their column, without gaps or overlap', () => {
  const { cards, frame } = sample()
  expect(cards(todo)).toEqual(['b_a', 'b_b', 'b_c'])
  const [a, b, column] = [frame('b_a'), frame('b_b'), frame(todo)]
  expect(b.y - a.y - a.height).toBe(10)
  expect(b.height).toBeGreaterThan(a.height)
  expect(a.x).toBeGreaterThan(column.x)
  expect(a.x + a.width).toBeLessThan(column.x + column.width)
})

test('a card moves within its column and to another one, and undo puts all of them back', () => {
  const { edit, cards, session } = sample()
  const before = session.save()
  value(edit({ edit: 'moveCard', id: 'b_c', column: todo, before: 'b_a' }))
  expect(cards(todo)).toEqual(['b_c', 'b_a', 'b_b'])
  value(edit({ edit: 'moveCard', id: 'b_a', column: doing }))
  expect([cards(todo), cards(doing)]).toEqual([['b_c', 'b_b'], ['b_a']])
  const after = value(session.save())
  expect(isRefusal(boards.open(after, { context: () => ({}) as never }))).toBe(false)
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  value(session.redo())
  expect(session.save()).toEqual(after)
})

test('columns and the kanban grow with their cards', () => {
  const { edit, frame } = sample()
  const before = frame('b_k').height
  value(
    edit(...Array.from({ length: 8 }, (_, at) => ({ edit: 'addCard', column: todo, title: `Card ${at}` }) as const)),
  )
  expect(frame('b_k').height).toBeGreaterThan(before)
  expect(frame(done).height).toBe(frame(todo).height)
})

test('the column is the status: agents read it, set it, and it stays with a card that leaves', () => {
  const { edit, cards, session, frame } = sample()
  const card = () => describeBoard(session.reader as never, { ids: ['b_a'] }).frames[0]
  expect(card()).toMatchObject({ card: { status: 'To do' } })
  value(edit({ edit: 'setCard', id: 'b_a', status: 'done', person: 'Ben' }))
  expect(cards(done)).toEqual(['b_a'])
  expect(edit({ edit: 'setCard', id: 'b_a', status: 'Later' })).toMatchObject({
    message: 'This kanban has the columns To do, Doing, Done',
  })
  value(edit({ edit: 'moveCard', id: 'b_a', column: null, x: -400, y: 0 }))
  expect(card()).toMatchObject({ x: -400, y: 0, card: { status: 'Done', person: 'Ben' } })
  expect(contentMarks(frame('b_a'))?.map((mark) => mark.text)).toEqual(expect.arrayContaining(['Done', 'Ben']))
  const { height } = frame('b_a')
  value(edit({ edit: 'moveCard', id: 'b_a', column: doing }))
  expect(card()).toMatchObject({ card: { status: 'Doing' } })
  expect(frame('b_a').height).toBeLessThan(height)
})

test('one part of a card changes, the card grows and the cards below make room', () => {
  const { edit, frame, session } = sample()
  const before = session.save(),
    [a, b] = [frame('b_a'), frame('b_b')]
  value(edit({ edit: 'setCard', id: 'b_a', description: 'What it is about', tags: ['new'] }))
  expect(frame('b_a').height).toBeGreaterThan(a.height)
  expect(frame('b_b').y - b.y).toBe(frame('b_a').height - a.height)
  value(edit({ edit: 'setCard', id: 'b_a', description: null, tags: [] }))
  expect(frame('b_a').height).toBe(a.height)
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('a card has the tags of the board: it gets higher for the first one, and undo puts all of it back', () => {
  const { edit, frame, session } = sample()
  const before = session.save(),
    [a, b] = [frame('b_a'), frame('b_b')],
    colour = b.tags?.[0]?.colour
  value(edit({ edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'DOCS' }, { name: 'new' }] }))
  expect(frame('b_a').tags).toEqual([
    { name: 'docs', colour },
    { name: 'new', colour: expect.any(String) },
  ])
  expect(frame('b_a').height).toBeGreaterThan(a.height)
  expect(frame('b_b').y - b.y).toBe(frame('b_a').height - a.height)
  const marks = contentMarks(frame('b_a')) ?? []
  expect(marks.map(({ text }) => text)).toEqual(expect.arrayContaining(['docs', 'new']))
  expect(marks.map(({ at }) => at.fill)).toContain(colour)
  expect(describeBoard(session.reader as never, { tag: 'docs' }).frames.map(({ id }) => id)).toEqual(['b_a', 'b_b'])
  // One that has some already keeps its height.
  const { height } = frame('b_a')
  value(edit({ edit: 'tagFrames', ids: ['b_a'], remove: ['new'] }))
  expect(frame('b_a').height).toBe(height)
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(edit({ edit: 'lockFrame', id: 'b_c', locked: true }))
  expect(edit({ edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'new' }] })).toMatchObject({ refused: 'locked' })
})

test('a note becomes a card and can be dropped in a column', () => {
  const { edit, cards } = sample()
  value(
    edit(
      { edit: 'addFrame', id: 'b_n', label: 'Idea', x: 0, y: 900, width: 180, height: 180, clip: true },
      { edit: 'setCard', id: 'b_n', person: 'Ana' },
      { edit: 'moveCard', id: 'b_n', column: doing },
    ),
  )
  expect(cards(doing)).toEqual(['b_n'])
})

test('columns are added and moved with their cards', () => {
  const { edit, frame, session } = sample()
  const before = session.save()
  value(edit({ edit: 'addKanbanColumn', kanban: 'b_k', id: 'b_new', title: 'Blocked', before: done }))
  value(edit({ edit: 'moveKanbanColumn', id: todo, before: null }))
  const order = [doing, 'b_new', done, todo]
  expect([...order].sort((a, b) => frame(a).x - frame(b).x)).toEqual(order)
  expect(frame('b_a').x).toBeGreaterThan(frame(todo).x)
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('deleting a card closes the gap, and undo brings it back in its place', () => {
  const { session, cards, frame } = sample()
  const place = frame('b_b').y
  value(session.edit(deletionOf(session.reader as never, 'b_b')))
  expect(cards(todo)).toEqual(['b_a', 'b_c'])
  expect(frame('b_c').y).toBe(place)
  value(session.undo())
  expect(cards(todo)).toEqual(['b_a', 'b_b', 'b_c'])
  value(session.edit(deletionOf(session.reader as never, 'b_k')))
  expect(session.reader?.frames.size).toBe(0)
  value(session.undo())
  expect(cards(todo)).toEqual(['b_a', 'b_b', 'b_c'])
})

test('cards are frames, so they can be connected, commented on and locked', () => {
  const { edit, frame } = sample()
  value(
    edit(
      { edit: 'connectFrames', from: { id: 'b_a', side: 'right' }, to: { id: 'b_c', side: 'left' }, label: 'first' },
      { edit: 'addComment', at: 'b_a', text: 'Why?' },
      { edit: 'lockFrame', id: doing, locked: true },
    ),
  )
  const before = frame('b_a')
  expect(edit({ edit: 'moveCard', id: 'b_a', column: doing })).toMatchObject({ refused: 'locked' })
  expect(frame('b_a')).toEqual(before)
})

test('refuses a place that is no column, and text that is no card', () => {
  const { edit } = sample()
  expect(edit({ edit: 'moveCard', id: 'b_a', column: 'b_k' })).toMatchObject({ refused: 'invalid' })
  expect(edit({ edit: 'moveCard', id: todo, column: doing })).toMatchObject({ refused: 'invalid' })
  expect(edit({ edit: 'addCard', title: 'X', column: todo, before: 'b_9' })).toMatchObject({ refused: 'deleted' })
  expect(edit({ edit: 'addCard', title: 'X', due: '2026-02-30' })).toMatchObject({ refused: 'invalid' })
})

/** Two people who both start from the same board, each with their own copy. The second change arrives after the first. */
function meanwhile(first: readonly RawEdit[], second: readonly RawEdit[]) {
  const bytes = value(sample().session.save()),
    settle = { now: '2026-01-01T00:00:00Z', fresh: 'no' } as const,
    open = () => new OpenArtifact(board, bytes)
  const done = (file: ReturnType<typeof open>, edits: readonly RawEdit[], name: string): Recorded => {
    let id = 0
    const context = {
      ids: { next: () => `${name}${++id}` },
      author: 'u_1',
      now: settle.now,
      upload: () => undefined,
      later: [],
    }
    const made = file.request(edits, context, settle)
    if ('refusal' in made) throw new Error(made.refusal.message)
    return made
  }
  const server = open(),
    mine = open(),
    one = done(server, first, 'p'),
    two = done(mine, second, 'q')
  const clashes = server.clashes(two.touched, one.touched),
    result = server.accept(two.edits, settle)
  /** The cards of a column, which must stand below one another without a gap. */
  const cards = (column: string, file = server) => {
    const inside = [...file.reader.frames.values()].filter((one) => one.parent === column).sort((a, b) => a.y - b.y)
    for (const [at, card] of inside.entries()) {
      const above = inside[at - 1]
      expect(card.y).toBe(above === undefined ? 44 : above.y + above.height + 10)
    }
    return inside.map((one) => one.label)
  }
  return {
    clashes,
    result,
    cards,
    label: (id: string) => [...server.reader.frames.values()].find((one) => one.id === id)?.label,
    /** What the second person sees after the change of the first came in below their own. */
    onMine: () => {
      mine.takeBack(two)
      mine.replay(one)
      mine.replay(two)
      return [cards(todo, mine), cards(doing, mine)]
    },
    undoFirst: () => server.accept(one.undo, settle, {}, 'undo'),
    undoSecond: () => server.accept('undo' in result ? result.undo : [], settle, {}, 'undo'),
  }
}
const add = (title: string, before: string | null = null) => ({ edit: 'addCard', column: todo, title, before }),
  drop = (id: string, column: string, before: string | null = null) => ({ edit: 'moveCard', id, column, before })

test('two people drop cards into one column at the same moment, and both land in either order', () => {
  const drops = [drop('b_a', doing), drop('b_c', doing)]
  for (const [one, two, order] of [
    [drops[0], drops[1], ['Alpha', 'Gamma']],
    [drops[1], drops[0], ['Gamma', 'Alpha']],
  ] as const) {
    if (one === undefined || two === undefined) throw new Error('No drops')
    const both = meanwhile([one], [two])
    expect([both.clashes, 'refusal' in both.result]).toEqual([false, false])
    expect([both.cards(todo), both.cards(doing)]).toEqual([['Beta'], order])
    expect(both.onMine()).toEqual([['Beta'], order])
    expect(both.undoFirst()).not.toHaveProperty('refusal')
    expect([both.cards(todo).length, both.cards(doing)]).toEqual([2, [order[1]]])
    expect(both.undoSecond()).not.toHaveProperty('refusal')
    expect([both.cards(todo), both.cards(doing)]).toEqual([['Alpha', 'Beta', 'Gamma'], []])
  }
})
test('two new cards at one place, and two new columns, are all there', () => {
  const cards = meanwhile([add('One', 'b_b')], [add('Two', 'b_b')])
  expect(cards.clashes).toBe(false)
  expect(cards.cards(todo)).toEqual(['Alpha', 'One', 'Two', 'Beta', 'Gamma'])
  expect(cards.undoFirst()).not.toHaveProperty('refusal')
  expect(cards.cards(todo)).toEqual(['Alpha', 'Two', 'Beta', 'Gamma'])
  const column = (title: string) => [{ edit: 'addKanbanColumn', kanban: 'b_k', title, before: doing }]
  const columns = meanwhile(column('Left'), column('Right'))
  expect([columns.clashes, 'refusal' in columns.result]).toEqual([false, false])
  expect(columns.cards(todo)).toHaveLength(3)
})
test('a card is dropped while another one in the column grows, moves away or is deleted', () => {
  const grown = meanwhile(
    [{ edit: 'setCard', id: 'b_a', title: 'New', description: 'More' }],
    [drop('b_c', todo, 'b_b')],
  )
  expect([grown.clashes, grown.cards(todo)]).toEqual([false, ['New', 'Gamma', 'Beta']])
  const written = meanwhile([drop('b_a', todo)], [{ edit: 'setCard', id: 'b_a', title: 'New', tags: ['x'] }])
  expect([written.clashes, written.cards(todo)]).toEqual([false, ['Beta', 'Gamma', 'New']])
  const away = meanwhile([drop('b_b', done)], [add('Above', 'b_b')])
  expect([away.clashes, away.cards(todo)]).toEqual([false, ['Alpha', 'Above', 'Gamma']])
  const deleting = [
    { edit: 'deleteFrame', id: 'b_b' },
    { edit: 'tidyKanban', id: todo },
  ]
  for (const [one, two] of [
    [deleting, [add('First', 'b_a')]],
    [[add('First', 'b_a')], deleting],
  ] as const) {
    const gone = meanwhile(one, two)
    expect([gone.clashes, 'refusal' in gone.result]).toEqual([false, false])
    expect(gone.cards(todo)).toEqual(['First', 'Alpha', 'Gamma'])
    expect(one === deleting ? gone.undoFirst() : gone.undoSecond()).not.toHaveProperty('refusal')
    expect(gone.cards(todo)).toEqual(['First', 'Alpha', 'Beta', 'Gamma'])
  }
})
test('two people tag cards of one column at the same moment, also the same card', () => {
  const tag = (id: string, name: string) => [{ edit: 'tagFrames', ids: [id], add: [{ name, colour: '#bfe8d4' }] }]
  for (const id of ['b_a', 'b_c']) {
    const both = meanwhile(tag('b_a', 'One'), tag(id, 'Two'))
    expect([both.clashes, 'refusal' in both.result]).toEqual([false, false])
    expect(both.cards(todo)).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(both.onMine()).toEqual([['Alpha', 'Beta', 'Gamma'], []])
    expect(both.undoFirst()).not.toHaveProperty('refusal')
    expect(both.undoSecond()).not.toHaveProperty('refusal')
    expect(both.cards(todo)).toEqual(['Alpha', 'Beta', 'Gamma'])
  }
  const moved = meanwhile(tag('b_a', 'One'), [drop('b_b', doing)])
  expect([moved.clashes, moved.cards(todo), moved.cards(doing)]).toEqual([false, ['Alpha', 'Gamma'], ['Beta']])
})
test('the same card in two places, and a column that is gone, are still refused', () => {
  expect(meanwhile([drop('b_a', doing)], [drop('b_a', done)]).clashes).toBe(true)
  const gone = meanwhile(
    [
      { edit: 'deleteFrame', id: done },
      { edit: 'tidyKanban', id: 'b_k' },
    ],
    [drop('b_a', done)],
  )
  expect(gone.clashes).toBe(true)
  expect(gone.result).toMatchObject({ refusal: { refused: 'deleted' } })
})
test('undo puts a kanban back exactly, also one that somebody left untidy', () => {
  const { session, edit, frame } = sample()
  value(edit({ edit: 'moveFrame', id: 'b_b', x: frame('b_b').x + 3, y: frame('b_b').y + 200 }))
  const before = session.save()
  value(edit({ edit: 'moveCard', id: 'b_a', column: doing }))
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('a card in a narrower column gets higher, so that all of its words still show, and undo puts it back', () => {
  const { edit, frame, session } = sample()
  value(edit({ edit: 'setCard', id: 'b_a', title: 'Write the release notes' }))
  const before = value(session.save()),
    { height } = frame('b_a')
  value(edit({ edit: 'resizeFrame', id: todo, width: 140, height: 320 }, { edit: 'tidyKanban', id: 'b_k' }))
  expect(frame('b_a').height).toBeGreaterThan(height)
  expect(frame('b_b').y).toBe(frame('b_a').y + frame('b_a').height + 10)
  value(session.undo())
  expect(value(session.save())).toEqual(before)
})
