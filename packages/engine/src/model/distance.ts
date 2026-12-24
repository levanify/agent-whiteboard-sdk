import { lastingNumber } from '../kernel/define/ids.ts'

export const distance = lastingNumber('WorldDistance').refine((n) => Math.abs(n) <= 17_592_186_044_416)
