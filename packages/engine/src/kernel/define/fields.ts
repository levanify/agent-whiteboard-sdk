import { z } from 'zod'

export const version = z.int().nonnegative()
export const editBatch = z
  .array(z.looseObject({ edit: z.string().max(60) }))
  .min(1)
  .max(1_000)
