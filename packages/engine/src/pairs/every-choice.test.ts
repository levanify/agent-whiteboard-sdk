import { describe, expect, test } from 'vitest'
import { problemsOf } from './alone.ts'
import { asks } from './asks.ts'
import { kinds, shapes } from './kinds.ts'
import { oneOf } from './walk.ts'

describe('every choice that an edit offers, on some of the kinds of frames', () => {
  const said = asks.flatMap(({ others }) => others),
    many = oneOf(7)
  test.each(kinds.map(([name, kind], at) => [name, kind, at] as const))('%s', (_name, kind, at) => {
    expect(
      problemsOf(
        kind,
        said.filter((_, index) => (index + at) % many === 0),
        false,
      ),
    ).toEqual([])
  })
})
test('every edit on every shape', () => {
  const said = asks.flatMap(({ usual }) => usual),
    many = oneOf(4)
  const problems = shapes.flatMap(([name, kind], at) =>
    problemsOf(
      kind,
      said.filter((_, index) => (index + at) % many === 0),
    ).map((problem) => `${name}: ${problem}`),
  )
  expect(problems).toEqual([])
}, 300_000)
