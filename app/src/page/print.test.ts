import { type BoardEdit, boards, isRefusal, topFrames } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { pagesOf } from './print-dialog.tsx'

function pages(...edits: readonly BoardEdit[]) {
  let id = 100
  const session = boards.create('Paper', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  if (edits.length > 0) {
    const made = session.edit(edits)
    if (isRefusal(made)) throw new Error(made.message)
  }
  const { reader } = session
  if (reader === undefined || isRefusal(reader)) throw new Error('No board')
  return pagesOf(topFrames(reader))
}
const at = (id: string, x: number, width = 200): BoardEdit => ({
  ...{ edit: 'addFrame', id, x, y: 0, width, height: 200, label: id, clip: false },
})

test('each slide of a presentation has a page, in its order, with what lies on it and without hidden ones', () => {
  expect(pages()).toEqual([])
  expect(pages(at('b_1', 0), at('b_2', 300))).toEqual([['b_1'], ['b_2']])
  const note: BoardEdit = { ...at('b_3', 0), edit: 'addFrame', x: 20, y: 20, width: 50, height: 50 } as BoardEdit
  const both = [at('b_1', 0), at('b_2', 300), note, at('b_4', 600)]
  expect(pages(...both, { edit: 'arrangeSlides', slides: ['b_2', 'b_1'] })).toEqual([['b_2'], ['b_1', 'b_3']])
  expect(pages(at('b_1', 0), at('b_2', 300), { edit: 'hideFrame', id: 'b_1', hidden: true })).toEqual([['b_2']])
})
