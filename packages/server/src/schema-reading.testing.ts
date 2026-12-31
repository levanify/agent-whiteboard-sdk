import { Result, type Schema } from 'effect'
import { problemsInFull, problemWith } from '../../engine/src/kernel/define/input-problem.ts'
import { jsonSchema } from '../../engine/src/kernel/define/json-schema.ts'
import { readAs } from '../../engine/src/kernel/define/read-as.ts'
import type { Shape } from './schema-values.testing.ts'

export type Answer =
  | { readonly takes: unknown }
  /** What an edit says of a wrong input, and what an action says of it. */
  | { readonly refuses: string; readonly inFull: string }
/** The only place here that knows how schemas are written. */
export function reading(schema: Schema.ConstraintDecoder<unknown>) {
  return {
    shape: jsonSchema(schema, 'input') as Shape,
    read: (input: unknown): Answer => {
      const read = readAs(schema, input)
      return Result.isSuccess(read)
        ? { takes: read.success }
        : { refuses: problemWith(read.failure), inFull: problemsInFull(read.failure) }
    },
  }
}
export type Reading = ReturnType<typeof reading>
