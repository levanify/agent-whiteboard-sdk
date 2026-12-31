import { readFileSync } from 'node:fs'
import { Result, Schema } from 'effect'

/** The version of this package, as agents and programs are told it. */
export const { version } = Result.getOrThrow(
  Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Struct({ version: Schema.String })))(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ),
)
