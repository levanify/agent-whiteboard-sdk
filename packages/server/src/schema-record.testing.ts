/** How the schemas and what they answer are written down in ../fixtures/schemas. */
import { createHash } from 'node:crypto'
import { asks } from '../../engine/src/pairs/asks.ts'
import { kinds } from '../../engine/src/pairs/kinds.ts'
import { ask, opened, refusal, saved } from '../../engine/src/pairs/walk.ts'
import { type ActionName, actions } from './actions/index.ts'
import { examples } from './examples.testing.ts'
import { corpus, type Input } from './schema-inputs.testing.ts'
import type { Answer, Reading } from './schema-reading.testing.ts'
import { made, type Shape, seedOf, varied } from './schema-values.testing.ts'

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null
/** Like JSON, but it also says what JSON cannot: undefined, -0 and what is not a number. */
export function written(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (Object.is(value, -0)) return '-0'
  if (!isObject(value)) return String(value)
  if (Array.isArray(value)) return `[${value.map(written).join(',')}]`
  return `{${Object.entries(value)
    .map(([name, one]) => `${JSON.stringify(name)}:${written(one)}`)
    .join(',')}}`
}
const mark = (text: string, length: number): string =>
  createHash('sha256').update(text).digest('base64url').slice(0, length)

/** The order of fields counts, because boards are saved in it. The order of what is said about a field does not. */
export function inOrder(value: unknown, isFields = false): unknown {
  if (Array.isArray(value)) return value.map((one) => inOrder(one))
  if (!isObject(value)) return value
  const parts = Object.entries(value).map(([name, one]) => [name, inOrder(one, name === 'properties')] as const)
  return Object.fromEntries(isFields ? parts : parts.toSorted(([a], [b]) => (a < b ? -1 : 1)))
}
/** One line for each schema. A large part that is there more than once has a line of its own, and a mark in its place. */
export function shapeLines(all: ReadonlyMap<string, Shape>): string {
  const count = new Map<string, number>(),
    parts = new Map<string, string>()
  const visit = (value: unknown): void => {
    if (!isObject(value)) return
    const text = JSON.stringify(value)
    count.set(text, (count.get(text) ?? 0) + 1)
    if (count.get(text) === 1) for (const one of Object.values(value)) visit(one)
  }
  const short = (value: unknown, isWhole: boolean): unknown => {
    if (!isObject(value)) return value
    const text = JSON.stringify(value),
      inside = () =>
        Array.isArray(value)
          ? value.map((one) => short(one, false))
          : Object.fromEntries(Object.entries(value).map(([name, one]) => [name, short(one, false)]))
    if (isWhole || text.length < 120 || (count.get(text) ?? 0) < 2) return inside()
    const name = mark(text, 8)
    if (!parts.has(name)) parts.set(name, JSON.stringify(inside()))
    return { same: name }
  }
  const ordered = Array.from(all, ([name, shape]) => [name, inOrder(shape)] as const)
  for (const [, shape] of ordered) visit(shape)
  const lines = ordered.map(([name, shape]) => `${name} ${JSON.stringify(short(shape, true))}`)
  const shared = Array.from(parts, ([name, text]) => `${name} ${text}`).toSorted()
  return `${[...lines, '', 'Parts that are there more than once:', ...shared].join('\n')}\n`
}

const wish = { most: 260, pairs: 30, names: 20, longestText: 5001, longestList: 101 }
export const inputsOf = (name: string, shape: Shape, samples: readonly unknown[]): readonly Input[] => [
  ...corpus(shape, samples, { ...wish, name, seed: seedOf(name), seen: new Set() }),
]
/** What was answered for each input, as three letters for each. */
export const marksOf = (answers: readonly Answer[]): string => answers.map((one) => mark(written(one), 3)).join('')
/** A few answers in words: what it makes of the samples when that is not what it got, and one of each kind of refusal. */
export function told(inputs: readonly Input[], answers: readonly Answer[]): readonly string[] {
  const kindsSeen = new Set<string>()
  return inputs.flatMap(({ what, input }, n) => {
    const answer = answers[n]
    if (answer === undefined) return []
    if ('takes' in answer) {
      const isSample = /^sample \d+$/.test(what) && written(answer.takes) !== written(input)
      return isSample ? [`  ${what} becomes ${written(answer.takes)}`] : []
    }
    if (/, all: (?!with )/.test(what)) return []
    // The same words about another field are the same kind.
    const kind = answer.inFull.replaceAll(/→ at .*|"[^"]*"/g, '')
    if (kindsSeen.has(kind) || kindsSeen.size >= 8) return []
    kindsSeen.add(kind)
    return [`  ${what} -> ${answer.refuses} | ${answer.inFull.replaceAll(/\n\s*/g, ' ')}`]
  })
}

const world = { board: `a_${'0'.repeat(24)}`, change: 'h_1', folder: 'f_1', template: 't_1', note: 'b_note' }
/** Right inputs for each schema: the examples, what edits on every kind of frame record, and some that are made up. */
export function collected(all: ReadonlyMap<string, Reading>): string {
  const real = new Map<string, unknown[]>(),
    put = (name: string, value: unknown) => real.set(name, [...(real.get(name) ?? []), value])
  for (const { name, usual, others } of asks)
    for (const { edit, ...given } of [...usual, ...others]) {
      put(`${name} input`, given)
      for (const [, kind] of kinds) {
        const done = ask(opened(saved(kind)), [{ edit, ...given }])
        if (refusal(done) !== undefined || !('edits' in done)) continue
        for (const step of [...done.edits, ...done.undo]) put(`${step.edit} stored`, step.recorded)
        break
      }
    }
  const example = (name: ActionName) => examples[name].input({ ...world, made: { id: 'v_1' } })
  for (const { name } of actions) put(`${name} action`, example(name))
  const lines = Array.from(all, ([name, { shape, read }]) => {
    const right = [...(real.get(name) ?? []), ...made(shape, seedOf(name))].filter(
      (one) => 'takes' in read(one) && JSON.stringify(one).length < 1500,
    )
    return `${name} ${JSON.stringify([...new Set([...right.slice(0, 1), ...varied(right, 5)])])}`
  })
  return `${lines.join('\n')}\n`
}
