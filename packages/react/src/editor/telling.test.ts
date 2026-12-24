import { boards, firstStyle, isRefusal, type Preset, type Refusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { placeName } from './comment-place.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { telling } from './telling.ts'
import { rowsOf } from './tree.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
/** What a screen reader says of each frame and line of a board made with these edits. */
function told(...edits: readonly Command[]) {
  let id = 0
  const session = boards.create('Told', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  for (const edit of edits) value(session.edit([edit]))
  const frames = scene(session.reader),
    edges = [...(session.reader?.edges.values() ?? [])],
    tell = telling(frames, edges, value(boards.discussions(session.reader)))
  const the = (isIt: (frame: WorldFrame) => boolean) => {
    const found = frames.find((frame) => isIt(frame))
    if (found === undefined) throw new Error('No such frame')
    return tell.frame(found)
  }
  return { tell, frames, the, frame: (id: string) => the((one) => one.id === id), lines: edges.map(tell.line) }
}
const at = { x: 0, y: 0, width: 160, height: 80, clip: false }
const shape = (id: string, label: string, preset?: Preset): readonly Command[] => [
  { edit: 'addFrame', id, ...at, label },
  ...(preset === undefined ? [] : [{ edit: 'styleFrame', id, ...firstStyle(preset) } as const]),
]
const line = (id: string, from: string, to: string | { x: number; y: number }, label = ''): Command => ({
  edit: 'connectFrames',
  id,
  from: { id: from, side: 'auto' },
  to: typeof to === 'string' ? { id: to, side: 'auto' } : to,
  label,
})

test('a frame says its words, its kind, its tags, its reactions, its comments and what it is in', () => {
  const { frame } = told(
    ...shape('b_ideas', 'Ideas', 'section'),
    ...shape('b_milk', 'Buy\n  milk', 'note'),
    { edit: 'reparentFrame', id: 'b_milk', parent: 'b_ideas' },
    { edit: 'tagFrames', ids: ['b_milk'], add: [{ name: 'Urgent', colour: '#ff0000' }] },
    { edit: 'reactToFrame', id: 'b_milk', emoji: '👍', on: true },
    { edit: 'addComment', at: 'b_milk/1/0', text: 'Which one?' },
    { edit: 'linkFrame', id: 'b_milk', link: 'https://shop.example/milk' },
    { edit: 'lockFrame', id: 'b_milk', locked: true },
  )
  expect(frame('b_milk')).toEqual({
    name: 'Buy milk, note',
    about: 'yellow; tagged Urgent; 👍 1; 1 open comment; in Ideas; links to https://shop.example/milk; locked',
  })
  expect(frame('b_ideas')).toEqual({ name: 'Ideas, section', about: 'holds 1 thing' })
})

test('a frame says how many lines go to and from it and to where, and a line says what it runs between', () => {
  const { frame, lines } = told(
    ...shape('b_a', 'Idea', 'note'),
    ...shape('b_b', 'Ship it'),
    ...shape('b_c', '', 'diamond'),
    line('e_1', 'b_a', 'b_b', 'yes'),
    line('e_2', 'b_c', 'b_a'),
    line('e_3', 'b_c', { x: 900, y: 900 }),
  )
  expect(frame('b_a').about).toBe('yellow; 2 lines: to Ship it (yes), from a decision')
  expect(frame('b_c')).toEqual({ name: 'Decision', about: '2 lines: to Idea, to an empty place' })
  expect(lines).toEqual([
    'yes, line from Idea to Ship it',
    'Line from a decision to Idea',
    'Line from a decision to an empty place',
  ])
})

test('a line from an ellipse says an ellipse', () => {
  expect(told(...shape('b_a', '', 'ellipse'), line('e_1', 'b_a', { x: 900, y: 900 })).lines).toEqual([
    'Line from an ellipse to an empty place',
  ])
})

test('a line with several labels says all of them', () => {
  const { frame, lines } = told(
    ...shape('b_a', 'Idea', 'note'),
    ...shape('b_b', 'Ship it'),
    line('e_1', 'b_a', 'b_b', 'yes'),
    { edit: 'labelConnector', id: 'e_1', which: 'w_1', label: 'by Friday' },
  )
  expect(lines).toEqual(['yes, by Friday, line from Idea to Ship it'])
  expect(frame('b_a').about).toContain('to Ship it (yes, by Friday)')
})

test('nothing is ever called by its ID', () => {
  const { tell, frame, lines } = told(
    ...shape('b_bare', ''),
    ...shape('b_empty', '', 'note'),
    line('e_1', 'b_bare', 'b_empty'),
  )
  const gone = tell.line({ from: { id: 'b_gone', side: 'auto' }, to: { x: 0, y: 0 }, label: '' } as never)
  expect(JSON.stringify([frame('b_bare'), frame('b_empty'), lines, gone])).not.toMatch(/\b[be]_/)
  expect(frame('b_empty').name).toBe('Empty note')
  expect(gone).toBe('Line from something deleted to an empty place')
})

test('a table, its chart and a schedule say what is in them', () => {
  const { frame, the } = told(
    ...shape('b_table', 'Sales'),
    {
      edit: 'setBoardTable',
      id: 'b_table',
      columns: [
        { id: 'c_1', label: 'Month', width: 100 },
        { id: 'c_2', label: 'Revenue', width: 100 },
      ],
      rows: [
        { id: 'r_1', height: 28, cells: ['Jan', 10] },
        { id: 'r_2', height: 28, cells: ['Feb', 20] },
      ],
    },
    { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'column', labels: 'c_1', values: 'c_2' },
    ...shape('b_plan', 'Launch'),
    {
      edit: 'setCalendar',
      id: 'b_plan',
      calendar: {
        kind: 'standalone',
        tasks: [
          { id: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03', lane: 0 },
          { id: 'r_2', label: 'Test', start: '2026-07-04', end: '2026-07-09', lane: 0 },
        ],
        links: [],
      },
    },
  )
  expect(frame('b_table')).toEqual({ name: 'Sales, table', about: '2 rows and 2 columns; Month, Revenue' })
  expect(the((one) => one.chart !== undefined).name).toBe('Revenue by Month, chart')
  expect(frame('b_chart').about).toBe('column chart of Revenue by Month; Jan 10, Feb 20')
  expect(frame('b_plan')).toEqual({
    name: 'Launch, schedule',
    about: '2 tasks from 2026-07-01 to 2026-07-09; Build, Test',
  })
})

test('a kanban says how many cards each column has, and a card says whose it is and when it is due', () => {
  const { frame, the } = told(
    {
      edit: 'addKanban',
      id: 'b_k',
      x: 0,
      y: 0,
      title: 'Sprint',
      columns: [
        { id: 'b_todo', title: 'To do' },
        { id: 'b_done', title: 'Done' },
      ],
    },
    { edit: 'addCard', id: 'b_c', column: 'b_todo', title: 'Fix it', person: 'Ana', due: '2026-07-03' },
  )
  expect(frame('b_k')).toEqual({ name: 'Sprint, kanban', about: 'To do 1 card, Done 0 cards' })
  expect(frame('b_todo')).toEqual({ name: 'To do, kanban column', about: '1 card; in Sprint' })
  expect(frame('b_done').about).toBe('no cards; in Sprint')
  expect(the((one) => one.card !== undefined)).toEqual({
    name: 'Fix it, card',
    about: 'for Ana; due 2026-07-03; in To do',
  })
})

test('a stroke, a link card, code and a part of a diagram each have their own words', () => {
  const { frame, the } = told(
    {
      edit: 'drawStroke',
      colour: '#102040',
      width: 4,
      samples: [
        { x: 0, y: 0, pressure: 1 },
        { x: 20, y: 10, pressure: 1 },
      ],
    },
    { edit: 'insertLink', address: 'https://example.com/plan', title: 'The plan', x: 0, y: 0 },
    ...shape('b_code', 'const a = 1\nconst b = 2', 'code'),
    {
      edit: 'insertDiagram',
      kind: 'class',
      x: 0,
      y: 0,
      participants: [
        { key: 'A', label: 'Account' },
        { key: 'B', label: 'Person' },
      ],
      relations: [{ kind: 'inheritance', from: 'A', to: 'B', label: '' }],
    },
  )
  expect(the((one) => one.artwork?.kind === 'ink')).toEqual({ name: 'Drawing', about: '' })
  expect(the((one) => one.artwork?.kind === 'link')).toEqual({
    name: 'The plan, link card',
    about: 'https://example.com/plan',
  })
  expect(frame('b_code')).toEqual({ name: 'const a = 1 const b = 2, code', about: '2 lines' })
  expect(the((one) => one.label === 'Account')).toEqual({ name: 'Account, class', about: '1 line: to Person' })
})

test('a shape that somebody drew is called that, not a rectangle', () => {
  const drawn = (id: string, label: string): readonly Command[] => [
    ...shape(id, label, 'rect'),
    { edit: 'restyleFrames', ids: [id], set: { outline: 'M0 10000L5000 0L10000 10000Z' } },
  ]
  const { frame } = told(...drawn('b_hill', 'Hill'), ...drawn('b_bare', ''))
  expect(frame('b_hill').name).toBe('Hill, drawn shape')
  expect(frame('b_bare').name).toMatch(/^Drawn shape/)
})

test('a picture without a description says so, and with one is called by it', () => {
  const picture = { ...at, id: 'b_p', parent: null, label: 'IMG_1.png', locked: false },
    artwork = { kind: 'picture', type: 'image/png', across: 1, down: 1, data: '' }
  const { tell } = told()
  expect(tell.frame({ ...picture, artwork } as never)).toEqual({
    name: 'IMG_1.png, picture',
    about: 'without a description',
  })
  expect(tell.frame({ ...picture, artwork: { ...artwork, alt: 'The team' } } as never)).toEqual({
    name: 'The team, picture',
    about: '',
  })
})

test('the outline gives every row its place among its brothers', () => {
  const { frames } = told(
    ...shape('b_ideas', 'Ideas', 'section'),
    { edit: 'addFrame', id: 'b_x', x: 10, y: 10, width: 20, height: 20, label: 'X', clip: false },
    { edit: 'addFrame', id: 'b_y', x: 60, y: 10, width: 20, height: 20, label: 'Y', clip: false },
    { edit: 'addFrame', id: 'b_z', x: 0, y: 900, width: 20, height: 20, label: 'Z', clip: false },
    { edit: 'reparentFrame', id: 'b_x', parent: 'b_ideas' },
    { edit: 'reparentFrame', id: 'b_y', parent: 'b_ideas' },
  )
  expect(rowsOf(frames, new Set(['b_ideas'])).map(({ name, place, among }) => `${name} ${place}/${among}`)).toEqual([
    'Ideas 1/2',
    'X 1/2',
    'Y 2/2',
    'Z 2/2',
  ])
})
test('what is said of a frame goes along with what changes around it', () => {
  const frames = told(...shape('b_ideas', 'Ideas', 'section'), ...shape('b_milk', 'Milk', 'note')).frames,
    [ideas, milk] = frames
  if (ideas === undefined || milk === undefined) throw new Error('Two frames are missing')
  const inIdeas = { ...milk, parent: ideas.id },
    edge = { from: { id: milk.id, side: 'auto' }, to: { id: ideas.id, side: 'auto' }, label: '' }
  const about = (frame: WorldFrame, all: readonly WorldFrame[], edges: readonly object[] = []) =>
    telling(all, edges as never).frame(frame).about
  expect(about(ideas, frames)).toBe('')
  expect(about(ideas, [ideas, inIdeas])).toBe('holds 1 thing')
  expect(about(ideas, frames)).toBe('')
  expect(about(milk, frames)).toBe('yellow')
  expect(about(milk, frames, [edge])).toBe('yellow; 1 line: to Ideas')
  expect(about(milk, [{ ...ideas, label: 'Plans' as never }, milk], [edge])).toBe('yellow; 1 line: to Plans')
})

test('a line says how many open comments it has, and a comment on the board counts for nothing else', () => {
  const { lines, tell } = told(
    ...shape('b_a', 'Idea'),
    ...shape('b_b', 'Ship it'),
    line('e_1', 'b_a', 'b_b'),
    { edit: 'addComment', at: 'e_1/0.2', text: 'Why?' },
    { edit: 'addComment', at: 'board/500/500', text: 'Here' },
  )
  expect(lines).toEqual(['Line from Idea to Ship it; 1 open comment'])
  expect(placeName('e_1/0.2', tell, [])).toBe('something deleted')
  expect(placeName('board/500/500', tell, [])).toBe('the board')
  expect(placeName('b_a/1/0', tell, [])).toBe('Idea')
})
