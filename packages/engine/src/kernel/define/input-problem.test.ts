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
})
