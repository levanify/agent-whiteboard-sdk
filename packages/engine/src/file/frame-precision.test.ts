import { expect, test } from 'vitest'
import { board, boards } from '../index.ts'
import { OpenArtifact } from '../kernel/changes/open-artifact.ts'
import type { Context } from '../kernel/define/edit.ts'
import type { SettleContext } from '../kernel/define/type.ts'
import { bytesOfText } from '../xml/encoding.ts'

const frame = {
  edit: 'addFrame',
  x: 1e12,
  y: 0,
  width: 0.000001,
  height: 10,
  label: 'Tiny',
  clip: true,
} satisfies import('../index.ts').BoardEdit
const settle: SettleContext = { now: '2026-12-01T00:00:00Z', fresh: 'no' }

function host() {
  let next = 0
  const context = (): Context => ({
    now: settle.now,
    author: 'u_1',
    ids: { next: () => String(++next) },
    upload: () => undefined,
  })
  return { context }
}

test('rejects a childless frame whose width vanishes at its world origin', () => {
  const session = boards.create('Test', host())
  expect(session.edit([frame])).toMatchObject({ refused: 'invalid' })
  expect(session.revision).toBe(0)
})

test('rejects a locked saved frame with collapsed bounds', () => {
  const item = {
    id: 'b_1',
    parent: null,
    x: frame.x,
    y: 0,
    width: frame.width,
    height: 10,
    locked: true,
    label: 'Tiny',
    clip: true,
  }
  const bytes = bytesOfText(JSON.stringify({ version: 1, title: 'Test', frames: [item] }))
  expect(boards.open(bytes, host())).toMatchObject({ refused: 'invalid' })
})

test('allows a parent move alongside an independent child rename', () => {
  const base = new OpenArtifact(board, board.empty('Test'))
  const context = host().context(),
    root = { ...frame, x: 0, width: 40 }
  base.request([root, root, { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' }], context, settle)
  const left = new OpenArtifact(board, base.save()),
    right = new OpenArtifact(board, base.save())
  const a = left.request([{ edit: 'moveFrame', id: 'b_1', x: 300, y: 10 }], context, settle)
  const b = right.request([{ edit: 'renameFrame', id: 'b_2', label: 'Team' }], context, settle)
  if ('refusal' in a || 'refusal' in b) throw new Error('Expected valid changes')
  expect(base.clashes(a.touched, b.touched)).toBe(false)
  left.replay(b)
  right.replay(a)
  expect(left.save()).toEqual(right.save())
})
