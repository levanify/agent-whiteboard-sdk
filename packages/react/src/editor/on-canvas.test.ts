import { boards, isRefusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import type { WorldFrame } from './frame-properties.tsx'
import { paperUnder } from './on-canvas.ts'

/** A sheet of paper, a drawing on it, one beside it, and a small piece of paper. */
function board(): readonly WorldFrame[] {
  let id = 0
  const session = boards.create('Papers', {
    context: () => ({ ids: { next: () => String(++id) }, author: 'u_1', now: '', upload: () => undefined }),
  })
  const box = (id: string, x: number, size: number, fill: string) => [
    { edit: 'addFrame', id, x, y: 0, width: size, height: size, label: id, clip: false },
    {
      edit: 'styleFrame',
      id,
      ...{ preset: 'rect', fill, colour: '#1c2430', size: 14, bold: false, italic: false },
    },
  ]
  for (const edit of [
    ...box('b_sheet', 0, 300, '#ffffff'),
    ...box('b_in', 20, 50, 'none'),
    ...box('b_out', 600, 50, 'none'),
    ...box('b_piece', 1000, 100, '#ffffff'),
  ]) {
    const done = session.edit([edit as never])
    if (isRefusal(done)) throw new Error(done.message)
  }
  return scene(session.reader)
}
const lying = (frames: readonly WorldFrame[], saved = frames) =>
  frames.filter(paperUnder(frames, saved)).map(({ id }) => id)

test('while frames are dragged, each knows the paper under it as if the board were looked at anew', () => {
  const frames = board()
  expect(lying(frames)).toEqual(['b_in'])
  const dragged = (id: string, x: number) => frames.map((frame) => (frame.id === id ? { ...frame, x } : frame))
  for (const now of [dragged('b_in', 700), dragged('b_out', 100), dragged('b_sheet', 500), dragged('b_piece', 590)])
    expect(lying(now, frames)).toEqual(lying([...now]))
  expect(lying(dragged('b_sheet', 500), frames)).toEqual(['b_out'])
  expect(lying(dragged('b_piece', 590), frames)).toEqual(['b_in', 'b_out'])
})
