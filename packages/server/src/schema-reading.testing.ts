import { z } from 'zod'
import { problemWith } from '../../engine/src/kernel/define/input-problem.ts'
import type { Shape } from './schema-values.testing.ts'

export type Answer =
  | { readonly takes: unknown }
  /** What an edit says of a wrong input, and what an action says of it. */
  | { readonly refuses: string; readonly inFull: string }
/** The only place here that knows how schemas are written. */
export function reading(schema: z.ZodType) {
  return {
    shape: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Shape,
    read: (input: unknown): Answer => {
      const { success, data, error } = schema.safeParse(input)
      return success ? { takes: data } : { refuses: problemWith(error), inFull: z.prettifyError(error) }
    },
  }
}
export type Reading = ReturnType<typeof reading>
