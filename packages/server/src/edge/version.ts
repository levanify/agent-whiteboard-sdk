import { readFileSync } from 'node:fs'
import { mustBe } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

/** The version of this package, as agents and programs are told it. */
export const { version } = mustBe(
  Schema.Struct({ version: Schema.String }),
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')),
)
