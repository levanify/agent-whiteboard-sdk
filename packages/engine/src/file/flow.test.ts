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
    { label: 'Draft', x: -200, y: 16 },
    { label: 'Ready?', style: { preset: 'diamond' } },
    { label: 'Publish' },
    { label: 'Review' },
  ])
  const [draft, decision, yes, no] = frames
  if (draft === undefined || decision === undefined || yes === undefined || no === undefined)
    throw new Error('Missing flow nodes')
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

test('rejects unsupported Mermaid constructs, cycles and conflicting node labels atomically', () => {
  const session = sample()
  const before = session.save()
  for (const source of [
    'sequenceDiagram; A->>B: Hello',
    'graph LR; click A callback',
    'flowchart TB; A -.-> B',
    'graph LR; A --> B; B --> A',
  ]) {
    expect(session.edit([flow, { ...flow, source }])).toMatchObject({ refused: 'unsupported' })
    expect(session.save()).toEqual(before)
  }
  for (const source of [
    '',
    'graph LR',
    'graph LR; A[One]; A[Two]',
    'graph LR; A --> A',
    'graph LR; ' + 'A'.repeat(131072),
  ]) {
    expect(session.edit([{ ...flow, source }])).toMatchObject({ refused: 'invalid' })
  }
  expect(session.save()).toEqual(before)
})
