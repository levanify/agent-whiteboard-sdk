import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, scene } from '../index.ts'
import { OpenArtifact } from '../kernel/changes/open-artifact.ts'
import type { Context } from '../kernel/define/edit.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

function host(start = 0) {
  let current = start
  const context = (): Context => ({
    ids: { next: () => String(++current) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  })
  return { context }
}
const access = () => ({ artifact: 'a_1', subject: 'u_1', role: 'editor' })
const add = { edit: 'addFrame', label: 'Lane', x: 100, y: 50, width: 200, height: 150, clip: false } satisfies BoardEdit
const rename = { edit: 'renameFrame', id: 'b_1', label: 'Offline' } satisfies BoardEdit

test('reopens private queued edits with stable IDs and preserves their original base across reload', () => {
  expect(boards.offline).toBeTypeOf('function')
  const original = board.empty('週')
  const local = value(boards.offline(original, 3, host(), access))
  value(local.edit('q_1', [add, { ...add, label: 'Task', x: 210 }]))
  value(local.edit('q_2', [{ edit: 'reparentFrame', id: 'b_2', parent: 'b_1' }]))
  original.fill(0)
  expect(local.reload(board.empty('週'), 4, [])).toEqual([])
  const checkpoint = value(local.checkpoint())
  const copy = value(boards.resume(checkpoint, host(30), access))
  expect(copy.checkpoint()).toEqual(checkpoint)
  expect(scene(value(copy.read()))).toMatchObject([{ id: 'b_1' }, { id: 'b_2', parent: 'b_1', x: 210 }])
  expect(copy.pending()).toMatchObject([
    { changeId: 'q_1', base: 3 },
    { changeId: 'q_2', base: 3 },
  ])
  value(copy.edit('q_3', [add]))
  expect(scene(value(copy.read())).at(-1)).toMatchObject({ id: 'b_31' })
  expect(scene(value(local.read()))).toHaveLength(2)
})

test('retries a request after recovery and clears only server acknowledgements', () => {
  expect(boards.resume).toBeTypeOf('function')
  const initial = board.empty('Draft')
  const local = value(boards.offline(initial, 0, host(), access))
  const receipt = value(local.edit('q_1', [add]))
  const copy = value(boards.resume(value(local.checkpoint()), host(10), access))
  expect(copy.edit('q_1', [add])).toEqual(receipt)
  expect(copy.edit('q_1', [{ ...add, label: 'Other' }])).toMatchObject({ refused: 'changed_since' })
  value(copy.edit('q_2', [rename]))
  const remote = new OpenArtifact(board, initial)
  expect(remote.accept(receipt.edits, undefined)).toHaveProperty('edits')
  expect(copy.reload(remote.save(), 1, ['q_1'])).toEqual([])
  const resumed = value(boards.resume(value(copy.checkpoint()), host(), access))
  expect(resumed.pending()).toMatchObject([{ changeId: 'q_2', base: 0 }])
  expect(scene(value(resumed.read()))).toMatchObject([{ id: 'b_1', label: 'Offline' }])
})

test('reports a deleted parent while keeping unrelated work and remote movement', () => {
  expect(boards.offline).toBeTypeOf('function')
  const remote = boards.create('Tasks', host())
  value(remote.edit([add]))
  value(remote.edit([add]))
  const local = value(boards.offline(value(remote.save()), 2, host(), access))
  value(local.edit('q_1', [{ edit: 'reparentFrame', id: 'b_1', parent: 'b_2' }]))
  value(local.edit('q_2', [rename]))
  value(remote.undo())
  expect(local.reload(value(remote.save()), 3, [])).toMatchObject([{ changeId: 'q_1', reason: 'deleted' }])
  value(remote.edit([{ edit: 'moveFrame', id: 'b_1', x: 30, y: 40 }]))
  expect(local.reload(value(remote.save()), 4, [])).toEqual([])
  expect(local.pending()).toMatchObject([{ changeId: 'q_2' }])
  expect(scene(value(local.read()))).toMatchObject([{ parent: null, label: 'Offline', x: 30, y: 40 }])
})

test('checks current artifact and editor identity before disclosing local changes', () => {
  expect(boards.offline).toBeTypeOf('function')
  let grant = access()
  const base = board.empty('Private')
  const local = value(boards.offline(base, 0, host(), () => grant))
  value(local.edit('q_1', [add]))
  const checkpoint = value(local.checkpoint())
  for (grant of [
    { ...access(), role: 'viewer' },
    { ...access(), artifact: 'a_2' },
    { ...access(), subject: 'u_2' },
  ]) {
    for (const result of [
      local.edit('q_2', [rename]),
      local.reload(base, 1, []),
      local.read(),
      local.pending(),
      local.checkpoint(),
      boards.resume(checkpoint, host(), () => grant),
    ]) {
      expect(result).toMatchObject({ refused: 'not_allowed' })
    }
  }
  grant = access()
  expect(local.checkpoint()).toEqual(checkpoint)
})

test('refuses broken checkpoints, invalid queues and inconsistent revisions atomically', () => {
  expect(boards.resume).toBeTypeOf('function')
  const initial = board.empty('Original')
  const local = value(boards.offline(initial, 4, host(), access))
  value(local.edit('q_1', [add]))
  const checkpoint = value(local.checkpoint())
  const invalid = bytesOfText(textOfBytes(checkpoint).replace('b_1', 'b_!'))
  expect(invalid).not.toEqual(checkpoint)
  for (const bytes of [checkpoint.slice(0, -2), bytesOfText('{'), new Uint8Array([255]), invalid]) {
    expect(boards.resume(bytes, host(), access)).toMatchObject({ refused: 'invalid' })
  }
  expect(local.reload(initial, 3, [])).toMatchObject({ refused: 'changed_since' })
  expect(local.reload(board.empty('Changed'), 4, [])).toMatchObject({ refused: 'changed_since' })
  expect(local.reload(initial, 5, ['q_1', 'q_1'])).toMatchObject({ refused: 'invalid' })
  expect(local.edit('q_2', [rename, { ...rename, id: 'b_9' }])).toMatchObject({ refused: 'deleted' })
  expect(local.checkpoint()).toEqual(checkpoint)
})
