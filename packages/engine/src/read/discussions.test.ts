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
const box = { edit: 'addFrame', x: 10, y: 20, width: 200, height: 100, clip: true, label: 'Group' } satisfies BoardEdit
const note = { edit: 'addComment', at: 'b_2/0.25/0.5', text: 'Review' } satisfies BoardEdit
function sample() {
  expect(board.listed('addComment')?.role).toBe('commenter')
  const session = boards.create('Review', host())
  value(
    session.edit([
      box,
      { ...box, x: 30, y: 40, width: 80, height: 40 },
      { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' },
      note,
    ]),
  )
  return session
}

test('follows a local comment through parent motion, replies and reversible resolution', () => {
  const session = sample()
  expect(boards.discussions(session.reader)).toMatchObject([{ x: 50, y: 60, comment: { id: 'm_3', open: true } }])
  value(
    session.edit([
      { edit: 'moveFrame', id: 'b_1', x: -100, y: 80 },
      { edit: 'replyToComment', comment: 'm_3', text: 'Ready' },
    ]),
  )
  const open = session.save()
  value(session.edit([{ edit: 'resolveComment', comment: 'm_3' }]))
  const closed = value(session.save())
  expect(session.edit([{ edit: 'replyToComment', comment: 'm_3', text: 'More' }])).toMatchObject({
    refused: 'resolved',
  })
  value(session.undo())
  expect(session.save()).toEqual(open)
  value(session.redo())
  expect(session.save()).toEqual(closed)
  const copy = value(boards.open(closed, host(20)))
  expect(boards.discussions(copy.reader)).toMatchObject([
    { x: -60, y: 120, comment: { open: false, by: 'u_1', replies: [{ id: 'm_4', text: 'Ready' }] } },
  ])
  expect(boards.discussions(value(boards.duplicate(closed, 'Template', host(40))).reader)).toEqual([])
})

test('refuses removal of frames with newer comments until the thread is removed', () => {
  expect(board.listed('addComment')?.role).toBe('commenter')
  const file = new OpenArtifact(board, board.empty('Draft'))
  const context = host().context()
  const created = file.request([box], context, undefined)
  if ('refusal' in created) throw new Error(created.refusal.message)
  expect(file.request([{ ...note, at: 'b_1' }], context, undefined)).toHaveProperty('edits')
  expect(file.accept(created.undo, undefined, {}, 'undo')).toMatchObject({ refusal: { refused: 'changed_since' } })
  expect(file.request([{ edit: 'deleteComment', comment: 'm_2' }], context, undefined)).toHaveProperty('edits')
  expect(file.accept(created.undo, undefined, {}, 'undo')).toHaveProperty('edits')
  expect(file.save()).toEqual(board.empty('Draft'))
})

test('rejects malformed points, duplicate message IDs and missing board anchors', () => {
  const session = sample()
  const before = session.save()
  for (const at of ['b_2/2/0', 'b_2/0.25/', 'b_9', 'b_2/0.5/0.5/0']) {
    expect(session.edit([{ ...note, at }])).toMatchObject({ refused: 'deleted' })
  }
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'replyToComment', comment: 'm_3', text: 'Ready' }]))
  const text = textOfBytes(value(session.save()))
  for (const changed of [text.replace('m_4', 'm_3'), text.replace(note.at, 'b_9')]) {
    expect(boards.open(bytesOfText(changed), host())).toMatchObject({ refused: 'invalid' })
  }
})
