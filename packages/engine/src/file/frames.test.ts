import { Schema } from 'effect'
import { expect, test } from 'vitest'
import { board, boards, scene } from '../index.ts'
import { OpenArtifact } from '../kernel/changes/open-artifact.ts'
import type { Context } from '../kernel/define/edit.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

const savedScene = Schema.Struct({
  version: Schema.Finite,
  title: Schema.String,
  frames: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      x: Schema.Finite,
      y: Schema.Finite,
      width: Schema.Finite,
      height: Schema.Finite,
      parent: Schema.NullOr(Schema.String),
      locked: Schema.Boolean,
      clip: Schema.Boolean,
    }),
  ),
})
const now = '2026-01-01T00:00:00Z'
function host() {
  let id = 0
  const context = (): Context => ({ ids: { next: () => String(++id) }, author: 'u_1', now, upload: () => undefined })
  return { context }
}

const frame = {
  edit: 'addFrame',
  label: 'Parent',
  x: 100,
  y: 20,
  width: 100,
  height: 80,
  clip: true,
} satisfies import('../index.ts').BoardEdit
const child = { ...frame, label: 'Child', x: 190, y: 40, width: 30 }
const attach = { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' } satisfies import('../index.ts').BoardEdit
const move = { edit: 'moveFrame', id: 'b_1', x: -500, y: 200 } satisfies import('../index.ts').BoardEdit
const lock = { edit: 'lockFrame', id: 'b_1', locked: true } satisfies import('../index.ts').BoardEdit

test('keeps child world bounds on attach and inherits parent motion through undo and redo', () => {
  expect(board.listed('addFrame')?.role).toBe('editor')
  const session = boards.create('Scene', host())
  value(session.edit([frame, child, attach]))
  const initial = value(session.save())
  expect(scene(session.reader).at(1)).toMatchObject({
    id: 'b_2',
    x: 190,
    y: 40,
    paint: { left: 190, right: 200, bottom: 100 },
  })
  value(session.edit([move]))
  expect(scene(session.reader).at(1)).toMatchObject({ x: -410, y: 220 })
  value(session.undo())
  expect(session.save()).toEqual(initial)
  value(session.redo())
  value(session.edit([{ ...attach, parent: null }]))
  expect(scene(session.reader).at(1)).toMatchObject({ x: -410, y: 220, paint: { right: -380 } })
})

test('rolls back earlier moves on locked ancestry, missing parents and cycles', () => {
  expect(board.listed('lockFrame')?.role).toBe('editor')
  const session = boards.create('Scene', host())
  value(session.edit([frame, child, attach]))
  const before = session.save()
  expect(session.edit([move, { ...attach, id: 'b_1', parent: 'b_2' }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([move, { ...attach, parent: 'b_3' }])).toMatchObject({ refused: 'deleted' })
  expect(session.edit([move, lock, { ...move, id: 'b_2' }])).toMatchObject({ refused: 'locked' })
  expect(session.save()).toEqual(before)
})

test('unlocks explicitly and restores the previous lock and origin together', () => {
  expect(board.listed('moveFrame')?.role).toBe('editor')
  const session = boards.create('Lock', host())
  value(session.edit([frame, lock]))
  const locked = session.save()
  expect(session.edit([move])).toMatchObject({ refused: 'locked' })
  value(session.edit([{ ...lock, locked: false }, move]))
  value(session.undo())
  expect(session.save()).toEqual(locked)
  value(session.redo())
  expect(scene(session.reader).at(0)).toMatchObject({ x: -500 })
})

test('reopens an editable frame hierarchy in an independent session', () => {
  expect(board.name).toBe('board')
  const first = boards.create('遠', host())
  value(first.edit([frame, child, attach]))
  const saved = value(first.save())
  expect(mustBe(savedScene, JSON.parse(textOfBytes(saved)))).toMatchObject({
    version: 1,
    title: '遠',
    frames: [{ id: 'b_1' }, { id: 'b_2', parent: 'b_1', x: 90 }],
  })
  const second = value(boards.open(saved, host()))
  expect(second.save()).toEqual(saved)
  value(second.edit([{ ...move, id: 'b_2' }]))
  expect(scene(second.reader).at(1)).toMatchObject({ x: -500 })
  expect(first.save()).toEqual(saved)
})

test('refuses cyclic, duplicate, truncated and foreign snapshots', () => {
  expect(board.name).toBe('board')
  const session = boards.create('Bad', host())
  value(session.edit([frame]))
  const saved = value(session.save())
  const data = mustBe(savedScene, JSON.parse(textOfBytes(saved)))
  const one = data.frames[0]
  if (one === undefined) throw new Error('Expected one frame')
  for (const malformed of [
    { ...data, version: 2 },
    { ...data, frames: [one, one] },
    { ...data, frames: [{ ...one, parent: one.id }] },
  ]) {
    expect(boards.open(bytesOfText(JSON.stringify(malformed)), host())).toMatchObject({ refused: 'invalid' })
  }
  expect(boards.open(saved.slice(0, -2), host())).toMatchObject({ refused: 'invalid' })
})

test('composes independent moves and label changes but detects competing moves on replay', () => {
  expect(board.listed('renameFrame')?.role).toBe('editor')
  const context = host().context()
  const base = new OpenArtifact(board, board.empty('Shared'))
  const settle = { now, fresh: 'no' } satisfies import('../kernel/define/type.ts').SettleContext
  base.request([frame, child], context, settle)
  const one = new OpenArtifact(board, base.save()),
    two = new OpenArtifact(board, base.save())
  const mine = one.request([move], context, settle)
  const theirs = two.request(
    [
      { edit: 'renameFrame', id: 'b_1', label: 'Team' },
      { ...move, id: 'b_2' },
    ],
    context,
    settle,
  )
  if ('refusal' in mine || 'refusal' in theirs) throw new Error('Independent edits failed')
  expect(base.clashes(mine.touched, theirs.touched)).toBe(false)
  expect(base.clashes(mine.touched, mine.touched)).toBe(true)
  base.replay(mine)
  base.replay(theirs)
  expect(base.accept(mine.edits, settle)).toMatchObject({ refusal: { refused: 'changed_since' } })
  expect(base.accept(mine.undo, settle, {}, 'undo')).toHaveProperty('edits')
  expect(scene(base.reader)).toMatchObject([{ x: 100, label: 'Team' }, { x: -500 }])
  expect(base.save()).toEqual(two.save())
})

test('refuses damaged frame file text and preserves a literal replacement character', () => {
  const bytes = board.empty('~')
  bytes[bytes.indexOf(126)] = 255
  expect(boards.open(bytes, host())).toMatchObject({ refused: 'invalid' })
  const valid = board.empty('�🌊')
  expect(value(boards.open(valid, host())).save()).toEqual(valid)
  expect(boards.open(bytesOfText('{'), host())).toMatchObject({ refused: 'invalid' })
})

test('a drag is previewed without changing the board, and lands as one move', () => {
  const session = boards.create('Demo', {
    context: () => ({
      ids: { next: () => '1' },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit([{ edit: 'addFrame', x: 20, y: 10, width: 100, height: 60, label: 'A', clip: true }]))
  const before = session.save()
  for (const { id } of scene(session.reader))
    for (let x = 20; x < 60; x++)
      expect(scene(session.reader, new Map([[id, { x, y: 15, width: 100, height: 60 }]]))).toMatchObject([
        { id, x, y: 15 },
      ])
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'moveFrame', id: 'b_1', x: 60, y: 15 }]))
  expect(scene(session.reader)).toMatchObject([{ x: 60, y: 15 }])
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('a frame that a change leaves alone stays the same object, and one that goes along does not', () => {
  let id = 0
  const session = boards.create('Demo', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const add = (x: number) =>
    value(session.edit([{ edit: 'addFrame', x, y: 10, width: 100, height: 60, label: 'A', clip: true }]))
  add(0)
  add(10)
  add(500)
  value(session.edit([{ edit: 'reparentFrame', id: 'b_2', parent: 'b_1' }]))
  const [outer, inner, other] = scene(session.reader)
  value(session.edit([{ edit: 'moveFrame', id: 'b_1', x: 40, y: 10 }]))
  const moved = scene(session.reader)
  expect(moved[2]).toBe(other)
  expect(moved).toMatchObject([{ x: 40 }, { x: 50, local: { x: 10 } }, { x: 500 }])
  value(session.undo())
  expect(scene(session.reader)).toEqual([outer, inner, other])
})
