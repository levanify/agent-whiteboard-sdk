import { Effect, Redacted } from 'effect'
import { expect, test } from 'vitest'
import { readSettings } from './settings.ts'

const read = (env: Record<string, string>) => Effect.runPromise(readSettings(env))

test('a server without settings is for this computer alone, and an empty line in a .env file is as none', async () => {
  const usual = await read({})
  expect(usual).toMatchObject({ port: 4400, host: '127.0.0.1', origin: 'http://localhost:4400', isShared: false })
  expect(usual.database.url).toBe(usual.local)
  const names = [
    'PORT',
    'HOST',
    'ORIGIN',
    'DATABASE',
    'DATABASE_URL',
    'DATABASE_POOL',
    'SQLITE_FILE',
    'OWNER_KEY',
    'S3_BUCKET',
  ]
  const { env: _, ...empty } = await read(Object.fromEntries(names.map((name) => [name, '']))),
    { env: __, ...none } = usual
  expect(empty).toEqual(none)
})

test('whoever has a key or Agent Access is not alone', async () => {
  for (const name of ['OWNER_KEY', 'AGENT_ACCESS_URL', 'HOST_APP_URL'])
    expect(await read({ [name]: 'something' })).toMatchObject({ isShared: true })
})

test('a wrong setting is named, each of them at once, and what it says is not repeated', async () => {
  await expect(read({ PORT: 'secret-1', ORIGIN: 'secret-2' })).rejects.toMatchObject({ names: ['PORT', 'ORIGIN'] })
  await expect(read({ PORT: 'secret-1', ORIGIN: 'secret-2' })).rejects.not.toThrow(/secret/)
  await expect(read({ PORT: '65536' })).rejects.toThrow('PORT')
  for (const pool of ['0', '-1', 'x', '1.5'])
    await expect(read({ DATABASE_POOL: pool }), pool).rejects.toThrow('DATABASE_POOL')
  expect(await read({ PORT: '0', DATABASE_POOL: '3' })).toMatchObject({ port: 0, database: { pool: 3 } })
})

test('the address of the database, which can hold a password, is not shown by accident', async () => {
  const { database } = await read({ DATABASE_URL: 'postgres://ann:secret@db/boards' })
  expect(`${database.url}${JSON.stringify(database)}`).not.toContain('secret')
})

test('a blank beside a number does no harm, and in a folder, an address or a key it stays', async () => {
  expect(await read({ PORT: ' 80 ', DATABASE_POOL: '5 ' })).toMatchObject({ port: 80, database: { pool: 5 } })
  const kept = await read({ DATABASE: '/data ', ORIGIN: 'https://boards.example ', SQLITE_FILE: '/old.db ' })
  expect(kept).toMatchObject({ local: '/data ', origin: 'https://boards.example ' })
  expect(kept.database).toMatchObject({ url: '/data ', file: '/old.db ' })
  const { database } = await read({ DATABASE_URL: '/boards ' })
  expect(Redacted.isRedacted(database.url) ? Redacted.value(database.url) : database.url).toBe('/boards ')
  expect(await read({ OWNER_KEY: '  ' })).toMatchObject({ isShared: true })
})

test('a bucket without its keys is a wrong setting', async () => {
  await expect(read({ S3_BUCKET: 'boards' })).rejects.toMatchObject({ names: ['S3_BUCKET'] })
})
