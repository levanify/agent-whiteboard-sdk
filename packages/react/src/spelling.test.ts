import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const words = /\bColors?\b(?! Emoji)|\bCenter\b|[a-z] colors?\b(?!=)/
test('people read "colour" and "centre" everywhere, and never the other spelling', () => {
  const wrong = [import.meta.dirname, join(import.meta.dirname, '../../../app/src')].flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.|language\/es\.ts$/.test(name))
      .flatMap((name) =>
        readFileSync(join(folder, name), 'utf8')
          .split('\n')
          .flatMap((line, i) => (words.test(line) ? [`${name}:${i + 1} ${line.trim()}`] : [])),
      ),
  )
  expect(wrong).toEqual([])
})
