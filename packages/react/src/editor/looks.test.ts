import { boards, formulaSize, isRefusal, loadFormulas, type Refusal, scene, themes } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { rewritten } from './formula.tsx'
import type { Command } from './frame-properties.tsx'
import { adding } from './steps.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function board(...edits: readonly Command[]) {
  let id = 0
  const session = boards.create('Looks', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit(edits))
  const at = (key: string) => {
    const found = scene(session.reader).find((frame) => String(frame.id) === key)
    if (found === undefined) throw new Error(`No ${key}`)
    return found
  }
  return { session, at }
}

test('a formula that is written again has a frame of its size, and one that was made larger keeps its size', async () => {
  await loadFormulas()
  const { session, at } = board(
    { edit: 'addFormula', id: 'b_1', source: 'x', x: 0, y: 0 },
    { edit: 'addFormula', id: 'b_2', source: 'x', x: 0, y: 200 },
    { edit: 'resizeFrame', id: 'b_2', width: 500, height: 300 },
  )
  const long = '\\frac{a + b + c}{d}'
  value(session.edit([...rewritten(at('b_1'), long), ...rewritten(at('b_2'), long)]))
  expect(at('b_1')).toMatchObject({ formula: long, ...formulaSize(long, 24) })
  expect(at('b_2')).toMatchObject({ formula: long, width: 500, height: 300 })
})
test('what somebody adds from the toolbar has the look of the theme', () => {
  const { session, at } = board({ edit: 'setTheme', theme: 'ocean' }),
    theme = session.reader?.theme
  for (const [kind, fill] of [
    ['note', themes.ocean.note],
    ['ellipse', themes.ocean.shape],
    ['section', themes.ocean.paper],
  ] as const) {
    const made = adding(kind, { x: 0, y: 0 }, [], theme)
    value(session.edit(made.edits))
    expect(at(made.id).style).toMatchObject({ fill, colour: themes.ocean.text, font: themes.ocean.font })
  }
})
