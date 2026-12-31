import { Result, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { exactly } from './exactly.ts'
import { problemWith } from './input-problem.ts'
import { oneBy } from './one-by.ts'
import { readAs } from './read-as.ts'

const Edit = exactly({
  rows: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  cell: Schema.String,
  look: Schema.optional(exactly({ size: Schema.Finite })),
  to: Schema.optional(
    Schema.Union([Schema.String, exactly({ kind: Schema.Literal('formula'), formula: Schema.String })]),
  ),
})
const said = (input: unknown, schema: Schema.Codec<unknown, unknown> = Edit): string | undefined => {
  const read = readAs(schema, input)
  return Result.isSuccess(read) ? undefined : problemWith(read.failure)
}
describe('what an agent reads when its edit has a wrong form', () => {
  it('T20 names what is missing and what is not known, without any code', () => {
    expect(said({ at: 'A1' })).toBe('rows is missing. cell is missing. "at" is not known')
    expect(said({ rows: 5, cell: 'A1' })).toBe('rows has to be string or array')
    expect(said(null)).toBe('The input has to be object')
  })
  it('T20 names the field deep inside', () => {
    expect(said({ rows: 'A', cell: 'A1', look: { size: 'big', bold: true } })).toBe(
      'look.size has to be number. "bold" is not known in look',
    )
    expect(said({ rows: ['A', 3], cell: 'A1' })).toBe('rows[1] has to be string')
    expect(said({ rows: 'A', cell: 'A1', to: { kind: 'formula', formula: 5 } })).toBe('to.formula has to be string')
  })
  it('T20 says which words are possible where only some are', () => {
    const One = exactly({
      relation: oneBy('kind', [
        exactly({ kind: Schema.Literal('message') }),
        exactly({ kind: Schema.Literals(['link', 'inheritance']) }),
      ]),
      plot: Schema.Union([Schema.Literal('table'), Schema.Literals(['bar', 'line'])]),
      theme: Schema.NullOr(Schema.Union([Schema.Literals(['ocean', 'forest']), exactly({ text: Schema.String })])),
    })
    expect(said({ relation: { kind: 'has' }, plot: 'cake', theme: 'neon' }, One)).toBe(
      'relation.kind has to be one of message, link, inheritance. plot has to be one of table, bar, line. theme has to be one of ocean, forest or object',
    )
  })
  it('T20 counts one more problem as one', () => {
    const Five = exactly(Object.fromEntries([...'abcde'].map((name) => [name, Schema.String])))
    expect(said({}, Five)).toMatch(/, and 1 more problem$/)
  })
})
