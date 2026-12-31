import { readFileSync } from 'node:fs'
import { Schema } from 'effect'

/** The version of this package, as agents and programs are told it. */
export const { version } = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({ version: Schema.String })))(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
)
