import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { problemWith } from './input-problem.ts'

const Edit = z.strictObject({
  rows: z.union([z.string(), z.array(z.string())]),
  cell: z.string(),
  look: z.strictObject({ size: z.number() }).optional(),
  to: z.union([z.string(), z.strictObject({ kind: z.literal('formula'), formula: z.string() })]).optional(),
})
const said = (input: unknown): string | undefined => {
  const read = Edit.safeParse(input)
  return read.success ? undefined : problemWith(read.error)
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
    const One = z.strictObject({
      relation: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('message') }),
        z.strictObject({ kind: z.enum(['link', 'inheritance']) }),
      ]),
      plot: z.union([z.literal('table'), z.enum(['bar', 'line'])]),
      theme: z.union([z.enum(['ocean', 'forest']), z.strictObject({ text: z.string() })]).nullable(),
    })
    const { error } = One.safeParse({ relation: { kind: 'has' }, plot: 'cake', theme: 'neon' })
    expect(error && problemWith(error)).toBe(
      'relation.kind has to be one of message, link, inheritance. plot has to be one of table, bar, line. theme has to be one of ocean, forest or object',
    )
  })
  it('T20 counts one more problem as one', () => {
    const Five = z.strictObject(Object.fromEntries([...'abcde'].map((name) => [name, z.string()])))
    const { error } = Five.safeParse({})
    expect(error && problemWith(error)).toMatch(/, and 1 more problem$/)
  })
})
