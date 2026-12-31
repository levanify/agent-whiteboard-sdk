import { resolve } from 'node:path'
import { bucketFrom } from '@agent-kit/database'
import { databaseSettings } from '@agent-kit/database/effect'
import { SettingsWrong, settings } from '@agent-kit/product/effect'
import { Config, Effect, Option, Schema } from 'effect'

/** Everything that this server is told from outside. docs/running-a-server.md explains it. No other file reads it. */
const readFields = settings({
  /** 0 is any free one. */
  port: Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65_535 })), 'PORT').pipe(
    Config.withDefault(4400),
  ),
  host: Config.NonEmptyString('HOST').pipe(Config.withDefault('127.0.0.1')),
  origin: Config.option(Config.URL('ORIGIN')),
  /** As it was written, which is how it is shown. */
  shown: Config.option(Config.NonEmptyString('ORIGIN')),
  local: Config.NonEmptyString('DATABASE').pipe(
    Config.withDefault(resolve(import.meta.dirname, '../../.local/whiteboard.db')),
  ),
  database: databaseSettings(''),
  isShared: Config.map(
    Config.all(['AGENT_ACCESS_URL', 'HOST_APP_URL', 'OWNER_KEY'].map((name) => Config.option(Config.Redacted(name)))),
    (all) => all.some(Option.isSome),
  ),
})

export const readSettings = Effect.fn('readSettings')(function* (
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const { port, host, shown, local, database, isShared } = yield* readFields({
      ...env,
      // A blank beside a number does no harm. In an address or the name of a folder it means something.
      ...{ PORT: env['PORT']?.trim(), DATABASE_POOL: env['DATABASE_POOL']?.trim() },
    }),
    place = resolve(local)
  // The package for databases takes any whole number.
  if (database.pool !== undefined && database.pool < 1)
    return yield* new SettingsWrong({
      ...{ names: ['DATABASE_POOL'] },
      message: 'DATABASE_POOL is how many connections to the database there can be at once, such as 5',
    })
  return {
    ...{ port, host, isShared, local: place },
    origin: Option.getOrElse(shown, () => `http://localhost:${port}`),
    database: { ...database, url: database.url === '' ? place : database.url },
    bucket: yield* Effect.try({
      try: () => bucketFrom(env),
      catch: (error) =>
        new SettingsWrong({ names: ['S3_BUCKET'], message: error instanceof Error ? error.message : 'S3_BUCKET' }),
    }),
    /** For who the people are: `readPeople` takes its settings itself. */
    env,
  }
})
