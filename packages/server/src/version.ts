import { readFileSync } from 'node:fs'
import { z } from 'zod'

/** The version of this package, as agents and programs are told it. */
export const { version } = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')))
