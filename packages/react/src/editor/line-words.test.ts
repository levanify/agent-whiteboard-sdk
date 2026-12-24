import { boards, type Connector, isRefusal, type Route, routes } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import type { Command } from './frame-properties.tsx'
import { newWords, placeOfWords, withoutWords, wordsAt, wordsEdit } from './line-words.ts'

/** A line of 1000 from left to right, with these labels. */
function drawn(label: string, ...edits: readonly Command[]) {
  const session = boards.create('Lines', {
    context: () => ({
      ids: { next: () => '1' },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const ends = { from: { x: 0, y: 0 }, to: { x: 1000, y: 0 } }
  const send = (edit: Command): void => {
    const done = session.edit([edit])
    if (isRefusal(done)) throw new Error(done.message)
  }
  const line = (): { readonly edge: Connector; readonly path: Route } => {
    const [edge] = session.reader?.edges.values() ?? [],
      all = routes(session.reader),
      path = isRefusal(all) ? undefined : all[0]
    if (edge === undefined || path === undefined) throw new Error('There is no line')
    return { edge, path }
  }
  for (const edit of [{ edit: 'connectFrames', id: 'e_1', ...ends, label } as const, ...edits]) send(edit)
  return { line, send }
}

test('the first label goes to its usual place, or to where the line was pressed away from it', () => {
  const { line, send } = drawn(''),
    { edge, path } = line()
  expect(placeOfWords(edge, path, { x: 510, y: 4 }, 1)).toEqual({ edge: 'e_1', which: undefined })
  const words = placeOfWords(edge, path, { x: 200, y: 4 }, 1)
  expect(wordsAt(path, words)).toMatchObject({ x: 200, y: 0, text: '' })
  const edit = wordsEdit(edge, words, 'Early')
  if (edit === undefined) throw new Error('It has something to write')
  send(edit)
  expect(line().path.label).toMatchObject({ x: 200, text: 'Early' })
})
test('a line with a label gets another one where it is pressed, and none when nothing is written', () => {
  const { line, send } = drawn('Middle'),
    { edge, path } = line(),
    words = placeOfWords(edge, path, { x: 900, y: 0 }, 1)
  expect(wordsEdit(edge, words, ' ')).toBeUndefined()
  const edit = wordsEdit(edge, words, 'Late')
  if (edit === undefined) throw new Error('It has something to write')
  send(edit)
  expect(line().path).toMatchObject({ label: { text: 'Middle' }, more: [{ x: 900, text: 'Late' }] })
  const next = line()
  expect(wordsAt(next.path, { edge: 'e_1', which: words.which })).toMatchObject({ x: 900, text: 'Late' })
  expect(withoutWords(next.path, words.which)).toMatchObject({ label: { text: 'Middle' }, more: [] })
  // By keyboard it goes to the widest part without a label.
  expect(newWords(next.edge).at).toBe(0.25)
})
