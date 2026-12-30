import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { type BoardEdit, boards, checkBoard, isRefusal, loadFonts, routes, scene } from '../index.ts'
import { labelRoom, overlap } from './line-labels.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))

/** One step that leads to several others, laid out as a flow. */
function flow(labels: readonly string[], direction: 'right' | 'left' | 'down' | 'up') {
  let id = 0
  const context = () => ({
    ...{ ids: { next: () => String(++id) }, author: 'u_1', now: '2026-01-01T00:00:00Z' },
    upload: () => undefined,
  })
  const session = boards.create('Flow', { context }),
    ids = ['b_a', ...labels.map((_, at) => `b_${at}`)]
  const edits: BoardEdit[] = [
    ...ids.map(
      (id): BoardEdit => ({ edit: 'addFrame', id, label: id, x: 0, y: 0, width: 160, height: 80, clip: false }),
    ),
    ...labels.map(
      (label, at): BoardEdit => ({ edit: 'connectFrames', from: { id: 'b_a' }, to: { id: `b_${at}` }, label }),
    ),
    { edit: 'layoutFrames', ids, layout: 'flow', direction },
  ]
  const made = session.edit(edits)
  if (isRefusal(made)) throw new Error(made.message)
  if (session.reader === undefined) throw new Error('No board')
  return session.reader
}
const long = 'manager archive approve draft'

test('the label of an arrow that turns stands in the gap that the layout made for it, and on no frame', () => {
  const reader = flow([long, 'invoice sign'], 'right')
  expect(checkBoard(reader, fonts).filter(({ says }) => says.includes('stands on'))).toEqual([])
})
test.each(['right', 'left', 'down', 'up'] as const)(
  'labels of every length stay off the frames of a flow to the %s',
  (direction) => {
    for (let length = 1; length <= long.length; length += 4)
      for (const others of [['no'], ['no', 'yes'], [long, long]]) {
        const reader = flow([long.slice(0, length), ...others], direction),
          frames = scene(reader)
        for (const route of routes(reader).values()) {
          if (isRefusal(route)) throw new Error(route.message)
          const room = labelRoom(route.label, route.look)
          expect(
            frames.filter((frame) => overlap(room, frame)).map(({ id }) => `${route.label.text} on ${id}`),
          ).toEqual([])
        }
      }
  },
)
