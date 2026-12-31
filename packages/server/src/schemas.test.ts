import { readFileSync, writeFileSync } from 'node:fs'
import { board } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { actions } from './actions/index.ts'
import { type Reading, reading } from './schema-reading.testing.ts'
import { collected, inputsOf, marksOf, shapeLines, told, written } from './schema-record.testing.ts'

/**
 * What every edit and every action takes, what it refuses and with which words, and what it makes of an input. Boards
 * are saved with these schemas, and agents read them. The records are in ../fixtures/schemas. Write them anew only when
 * the behaviour is meant to change, or for something new: RECORD=schemas pnpm vitest run packages/server/src/schemas.test.ts
 */
const all: ReadonlyMap<string, Reading> = new Map([
  ...board.edits.map(({ name, input }) => [`${name} input`, reading(input)] as const),
  ...[...board.edits, ...board.inverses].flatMap(({ name, stored, older }) => [
    [`${name} stored`, reading(stored)] as const,
    ...older.map((one) => [`${name} stored v${one.version}`, reading(one.stored)] as const),
  ]),
  ...actions.map(({ name, input }) => [`${name} action`, reading(input)] as const),
])
const at = (file: string) => new URL(`../fixtures/schemas/${file}.txt`, import.meta.url),
  isRecording = process.env['RECORD'] === 'schemas'
function recorded(file: string, now: () => string): string {
  if (isRecording) writeFileSync(at(file), now())
  return readFileSync(at(file), 'utf8')
}
const shapes = shapeLines(new Map(Array.from(all, ([name, { shape }]) => [name, shape])))
const samples = new Map(
  recorded('samples', () => collected(all))
    .trimEnd()
    .split('\n')
    .map((line) => {
      const start = line.indexOf(' [')
      return [line.slice(0, start), JSON.parse(line.slice(start))] as const
    }),
)

test('what agents read about every input, and the shape of all that is saved, is as it was', () => {
  expect([...samples.keys()]).toEqual([...all.keys()])
  expect(shapes).toBe(recorded('shapes', () => shapes))
})

const answers = new Map(
  Array.from(all, ([name, { shape, read }]) => {
    const inputs = inputsOf(name, shape, samples.get(name) ?? [])
    return [name, { inputs, answers: inputs.map(({ input }) => read(input)) }] as const
  }),
)
const answerLines = (): string =>
  Array.from(answers, ([name, { inputs, answers }]) =>
    [`${name} ${marksOf(answers)}`, ...told(inputs, answers), ''].join('\n'),
  ).join('\n')
const before = recorded('answers', answerLines)
  .split('\n\n')
  .map((part) => part.trimEnd().split('\n'))

test('every schema takes and refuses what it did, with the same words', () => {
  const found = before.flatMap(([first = '', ...words]) => {
    const start = first.lastIndexOf(' '),
      name = first.slice(0, start),
      marks = first.slice(start + 1).match(/.{3}/g) ?? [],
      now = answers.get(name)
    if (now === undefined) return first === '' ? [] : [`${name} is gone`]
    expect(told(now.inputs, now.answers), name).toEqual(words)
    expect(now.inputs.length, name).toBe(marks.length)
    const other = marksOf(now.answers).match(/.{3}/g) ?? []
    return now.inputs.flatMap(({ what, input }, n) =>
      marks[n] === other[n]
        ? []
        : [
            `${name}, ${what}: for ${written(input).slice(0, 500)} it now says ${written(now.answers[n]).slice(0, 500)}`,
          ],
    )
  })
  expect({ unlike: found.length, first: found.slice(0, 20) }).toEqual({ unlike: 0, first: [] })
})
