import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, routes, scene } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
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
const flow = {
  edit: 'importFlow',
  source: 'flowchart LR\nA[Draft] --> B{Ready?}\nB -->|yes| C[Publish]\nB -->|no| D[Review]',
  x: -200,
  y: 16,
} satisfies BoardEdit
function sample() {
  expect(board.listed('importFlow')?.role).toBe('editor')
  return boards.create('Decision', host())
}

test('creates an ordered decision graph as a single undoable edit', () => {
  const session = sample()
  const before = session.save()
  value(session.edit([flow]))
  const frames = scene(session.reader)
  expect(frames).toMatchObject([
    { label: 'Draft', x: -200 },
    { label: 'Ready?', style: { preset: 'diamond' } },
    { label: 'Publish' },
    { label: 'Review' },
  ])
  const [draft, decision, yes, no] = frames
  if (draft === undefined || decision === undefined || yes === undefined || no === undefined)
    throw new Error('Missing flow nodes')
  expect(Math.min(...frames.map(({ y }) => y))).toBe(16)
  expect(decision.x).toBeGreaterThan(draft.x + draft.width)
  expect(yes.x).toBeGreaterThan(decision.x + decision.width)
  expect(no.y).toBeGreaterThan(yes.y + yes.height)
  expect(value(routes(session.reader)).map((route) => route.label.text)).toEqual(['', 'yes', 'no'])
  const after = session.save()
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
})

test('reconnects imported nodes and renames a decision after reopening', () => {
  const session = sample()
  value(session.edit([{ ...flow, source: 'graph TD; A --> B; B --> C; B[Review]' }]))
  const saved = value(session.save())
  const copy = value(boards.open(saved, host()))
  const [a, b, c] = scene(copy.reader)
  const edge = value(routes(copy.reader)).at(0)
  if (a === undefined || b === undefined || c === undefined || edge === undefined) throw new Error('Missing flow')
  expect(b.label).toBe('Review')
  expect(c.y).toBeGreaterThan(b.y + b.height)
  value(
    copy.edit([
      { edit: 'renameFrame', id: b.id, label: 'Check' },
      { edit: 'reconnectFrames', id: edge.id, from: { id: a.id, side: 'right' }, to: { id: c.id, side: 'right' } },
    ]),
  )
  expect(scene(copy.reader).map((item) => item.label)).toEqual(['A', 'Check', 'C'])
  expect(copy.reader?.edges.size).toBe(2)
  expect(value(routes(copy.reader)).at(0)?.points.at(-1)).toEqual({ x: c.x + c.width, y: c.y + c.height / 2 })
  value(copy.undo())
  expect(copy.save()).toEqual(saved)
})

test('draws what is usual in a flowchart: loops, round shapes, quoted and longer texts, thick and dotted arrows', () => {
  const session = sample()
  value(
    session.edit([
      {
        ...flow,
        source: `flowchart TD
  %% How an order is handled
  start([Order arrives]) --> check{"In stock? (yes; no)"}
  check -- yes --> pack(Pack it<br/>today)
  check -->|"no"| wait[[Order more]]
  wait -.-> check
  pack ==> db[(Orders)]
  pack --- note((Label))
  db --> done([Done])`,
      },
    ]),
  )
  const frames = scene(session.reader),
    named = (label: string) => frames.find((one) => one.label.startsWith(label)) ?? expect.fail(`No ${label}`)
  expect(frames.map(({ label, style }) => [label, style?.preset])).toEqual([
    ['Order arrives', 'terminator'],
    ['In stock? (yes; no)', 'diamond'],
    ['Pack it\ntoday', 'rounded'],
    ['Order more', 'subprocess'],
    ['Orders', 'cylinder'],
    ['Label', 'ellipse'],
    ['Done', 'terminator'],
  ])
  const edges = [...(session.reader?.edges.values() ?? [])]
  expect(edges.map(({ label }) => label)).toEqual(['', 'yes', 'no', '', '', '', ''])
  expect(edges.map(({ dash, width, toHead }) => dash ?? width ?? toHead)).toEqual([
    ...[undefined, undefined, undefined, 'dashed', 4, 'none', undefined],
  ])
  // The arrow back goes round the outside, and not along the arrow that led there.
  const back = edges[3] ?? expect.fail('No arrow back')
  expect([back.from, back.to]).toMatchObject([{ side: 'right' }, { side: 'right' }])
  expect(named('Order more').y).toBeGreaterThan(named('In stock').y)
  expect(named('Order arrives').y).toBeLessThan(named('In stock').y)
})

test('says which line of a flowchart it does not know, and what to do', () => {
  const session = sample()
  const refusal = (source: string) => value(session.edit([{ ...flow, source }]) as never) as never
  for (const line of ['A -- no end', 'A --> B C', 'click A', 'A[never closed'])
    expect(() => refusal(`flowchart TD\nA --> B\n${line}`)).toThrow(
      `This line is not known: ${line}. A flowchart takes`,
    )
  expect(() => refusal('hello')).toThrow('Start with flowchart TD')
})

test('a long line that is no flowchart is refused in no time', () => {
  const session = sample(),
    started = performance.now()
  for (const line of [
    'A' + ' '.repeat(130_000) + '!',
    'A ' + '-'.repeat(130_000),
    'A -- ' + ' .'.repeat(60_000),
    'A["'.repeat(40_000),
  ])
    expect(session.edit([{ ...flow, source: `flowchart TD\n${line}` }])).toHaveProperty('refused')
  expect(performance.now() - started).toBeLessThan(2_000)
})

test.each([
  ['LR', 'bottom'],
  ['TD', 'right'],
])('leads an arrow back to an earlier step round the side, in a flow that goes %s', (way, side) => {
  const session = sample(),
    before = session.save()
  value(
    session.edit([{ ...flow, source: `flowchart ${way}; A[Draft] --> B{Ready?}; B -->|yes| C[Ship]; B -->|no| A` }]),
  )
  const [draft, ready, ship] = scene(session.reader)
  if (draft === undefined || ready === undefined || ship === undefined) throw new Error('Missing flow')
  const along = way === 'LR' ? 'x' : 'y'
  expect(ready[along]).toBeGreaterThan(draft[along])
  expect(ship[along]).toBeGreaterThan(ready[along])
  const edges = [...(session.reader?.edges.values() ?? [])]
  expect(edges.map(({ label }) => label)).toEqual(['', 'yes', 'no'])
  expect(edges[2]).toMatchObject({ from: { id: ready.id, side }, to: { id: draft.id, side } })
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('draws a flow that only goes round in a circle from its first step', () => {
  const session = sample()
  value(session.edit([{ ...flow, source: 'flowchart LR; A --> B; B --> C; C --> A' }]))
  expect(scene(session.reader).map(({ label, x }) => [label, x])).toEqual([
    ['A', -200],
    ['B', 40],
    ['C', 280],
  ])
})

test('rejects what no Mermaid flowchart has, and leaves the board as it was', () => {
  const session = sample()
  const before = session.save()
  for (const source of ['sankey; A,B,3', 'graph LR; click A', 'flowchart TB; A --> B; what is this']) {
    expect(session.edit([flow, { ...flow, source }])).toMatchObject({ refused: 'unsupported' })
    expect(session.save()).toEqual(before)
  }
  for (const source of ['', 'graph LR', 'graph LR; ' + 'A'.repeat(131072)]) {
    expect(session.edit([{ ...flow, source }])).toMatchObject({ refused: 'invalid' })
  }
  expect(session.save()).toEqual(before)
})
