import { expect, test } from 'vitest'
import { type BoardEdit, boards, mentionsIn } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const ann = { id: 'u_ann', name: 'Ann' },
  lee = { id: 'u_lee', name: 'Ann Lee' }
let next = 0
const host = {
  context: () => ({
    ids: { next: () => String(++next) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    members: [ann, lee],
    upload: () => undefined,
  }),
}
const box = { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 200, height: 100, clip: true, label: 'A' } as const

test('finds the longest name, and leaves addresses and strangers alone', () => {
  const said = (text: string) => mentionsIn(text, [ann, lee]).map(({ from, to }) => text.slice(from, to))
  expect(said('@Ann Lee and (@ann), not @Anna, @Zoe or me@Ann')).toEqual(['@Ann Lee', '@ann'])
  const twins = mentionsIn('@Ann', [ann, { id: 'u_other', name: 'Ann' }])
  expect(twins[0]?.people).toHaveLength(2)
})

test('comments, answers and new words mention people, and undo brings the old ones back', () => {
  const session = boards.create('Plan', host)
  value(session.edit([box]))
  const edit = (...edits: readonly BoardEdit[]) => value(session.edit([...edits]))
  const threads = () => session.reader?.margin.comments ?? []
  edit({ edit: 'addComment', at: 'b_1', text: 'Look, @Ann' })
  const id = threads()[0]?.id ?? ''
  expect(threads()).toMatchObject([{ mentions: [ann] }])
  const steps: readonly BoardEdit[] = [
    { edit: 'replyToComment', comment: id, text: 'And @Ann Lee' },
    { edit: 'editComment', comment: id, text: 'Look, anybody' },
    { edit: 'editComment', comment: id, text: 'Look, @Ann Lee' },
  ]
  for (const step of steps) {
    const before = value(session.save())
    edit(step)
    const after = value(session.save())
    value(session.undo())
    expect(session.save()).toEqual(before)
    value(session.redo())
    expect(session.save()).toEqual(after)
  }
  expect(threads()).toMatchObject([{ mentions: [lee], replies: [{ mentions: [lee] }] }])
  const reopened = value(boards.open(value(session.save()), host))
  expect(reopened.reader?.margin.comments).toEqual(threads())
})

test('a board from before mentions opens and saves as it was', () => {
  const comment = { id: 'm_1', at: 'b_1', by: 'u_1', byName: 'Bo', when: '2025-01-01', text: 'Hi @Ann', open: true }
  const reply = { id: 'm_2', by: 'u_1', byName: 'Bo', when: '2025-01-01', text: 'Yes' }
  const { edit: _edit, ...frame } = box
  const old = bytesOfText(
    JSON.stringify({
      version: 1,
      title: 'Old',
      comments: [{ ...comment, replies: [reply] }],
      frames: [{ ...frame, parent: null, locked: false }],
    }),
  )
  const session = value(boards.open(old, host))
  expect(JSON.parse(textOfBytes(value(session.save()))).comments).toEqual([{ ...comment, replies: [reply] }])
})
