import { Schema } from 'effect'
import { loosely } from './exactly.ts'
import { isUpTo } from './formats.ts'

export const version = Schema.Natural
export const editBatch = Schema.Array(loosely({ edit: Schema.String.check(isUpTo(60)) })).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1_000),
)
