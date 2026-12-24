import { expect, test } from 'vitest'
import { type BoardEdit, board, boards } from '../index.ts'
import { OpenArtifact } from '../kernel/changes/open-artifact.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host(start = 0) {
  let id = start
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
const frame = {
  edit: 'addFrame',
  x: 0,
  y: 0,
  width: 160,
  height: 60,
  clip: false,
  label: 'Project',
} satisfies BoardEdit
function add(parent: string | null, position: number, label: string) {
  return { edit: 'addBranch', id: 'b_1', parent, position, label } satisfies BoardEdit
}
function sample() {
  expect(board.listed('addBranch')?.role).toBe('editor')
  const session = boards.create('Mind', host())
  value(session.edit([frame, add(null, 0, 'A'), add(null, 1, 'B'), add('n_3', 0, 'First')]))
  return session
}

test('inserts a sibling before a child and relays only affected branch positions through undo and redo', () => {
  const session = sample()
  const map = boards.mindMap(session, 'b_1')
  const start = session.save()
  expect(value(map.layout()).nodes).toMatchObject([
    { id: 'n_2', x: 320, y: 30 },
    { id: 'n_3', x: 320, y: 110 },
    { id: 'n_4', x: 560, y: 110 },
  ])
  value(session.edit([add('n_3', 0, 'New')]))
  const after = value(map.layout())
  expect(after.nodes).toMatchObject([
    { id: 'n_2', y: 30 },
    { id: 'n_3', y: 150 },
    { id: 'n_5', y: 110 },
    { id: 'n_4', y: 190 },
  ])
  expect(after.changed).toEqual(['n_3', 'n_5', 'n_4'])
  expect(value(map.layout()).changed).toEqual([])
  const saved = session.save()
  value(session.undo())
  expect(session.save()).toEqual(start)
  expect(value(map.layout()).removed).toEqual(['n_5'])
  value(session.redo())
  expect(session.save()).toEqual(saved)
  expect(value(map.layout()).nodes).toEqual(after.nodes)
})

test('reopens a moved subtree, translates its root and refuses cyclic branch bytes', () => {
  const session = sample()
  value(session.edit([{ edit: 'moveBranch', id: 'b_1', branch: 'n_3', parent: 'n_2', position: 0 }]))
  const saved = value(session.save())
  const copy = value(boards.open(saved, host(20)))
  value(copy.edit([{ edit: 'moveFrame', id: 'b_1', x: -500, y: 40 }]))
  const result = value(boards.mindMap(copy, 'b_1').layout())
  expect(result.root).toMatchObject({ id: 'b_1', x: -420, y: 70 })
  expect(result.nodes).toMatchObject([
    { id: 'n_2', parent: null, x: -180 },
    { id: 'n_3', parent: 'n_2', x: 60 },
    { id: 'n_4', parent: 'n_3', x: 300, y: 70 },
  ])
  const text = textOfBytes(saved)
  const broken = text.replace('"parent":"n_2"', '"parent":"n_4"')
  expect(broken).not.toBe(text)
  expect(boards.open(bytesOfText(broken), host())).toMatchObject({ refused: 'invalid' })
})

test('rolls back cyclic moves, invalid slots, lost parents and locked branch edits', () => {
  const session = sample()
  const before = session.save()
  const move = { edit: 'moveBranch', id: 'b_1', branch: 'n_3', parent: 'n_4', position: 0 } satisfies BoardEdit
  expect(session.edit([add(null, 0, 'New'), move])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([add('n_9', 0, 'New')])).toMatchObject({ refused: 'deleted' })
  expect(session.edit([add(null, 4, 'New')])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'lockFrame', id: 'b_1', locked: true }, add(null, 1, 'New')])).toMatchObject({
    refused: 'locked',
  })
  expect(session.save()).toEqual(before)
})

test('composes additions on separate roots but refuses a competing change on one map', () => {
  expect(board.listed('moveBranch')?.role).toBe('editor')
  const base = boards.create('Maps', host())
  value(base.edit([frame, { ...frame, x: 800 }]))
  const bytes = value(base.save())
  const first = new OpenArtifact(board, bytes),
    second = new OpenArtifact(board, bytes)
  const a = first.request([add(null, 0, 'A')], host(10).context(), undefined)
  const b = second.request([{ ...add(null, 0, 'B'), id: 'b_2' }], host(20).context(), undefined)
  if ('refusal' in a || 'refusal' in b) throw new Error('Missing maps')
  expect(first.clashes(a.touched, b.touched)).toBe(false)
  expect(first.accept(a.edits, undefined)).toMatchObject({ refusal: { refused: 'changed_since' } })
  expect(first.accept(b.edits, undefined)).toHaveProperty('edits')
  expect(second.accept(a.edits, undefined)).toHaveProperty('edits')
  expect(first.save()).toEqual(second.save())
})
