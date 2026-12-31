import { Schema } from 'effect'
import { lastingNumber } from '../kernel/define/ids.ts'

export const distance = lastingNumber('WorldDistance').check(
  Schema.makeFilter((n) => Math.abs(n) <= 17_592_186_044_416),
)
