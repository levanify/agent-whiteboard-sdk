import { expect, test } from 'vitest'
import { png } from '../export/export.testing.ts'
import { isRefusal, pagesOf } from '../index.ts'

test('the pages of a document become pictures in rows of five, with their words', () => {
  let id = 0
  const next = () => `n${++id}`,
    picture = new Uint8Array(png(2, 4, false)),
    page = (label: string) => ({ label, picture, width: 100, words: `Words  of\n${label}` })
  const made = pagesOf(['1', '2', '3', '4', '5', '6'].map(page), next)
  if (isRefusal(made)) throw new Error(made.message)
  expect(made.frames.map(({ x, y, height, label }) => [label, x, y, height])).toEqual([
    ...[0, 140, 280, 420, 560].map((x, at) => [String(at + 1), x, 0, 200]),
    ['6', 0, 240, 200],
  ])
  expect(made.frames[5]?.artwork).toMatchObject({ kind: 'picture', type: 'image/png', alt: 'Words of 6' })
  expect(new Set(made.frames.map((frame) => frame.id)).size).toBe(6)
  expect(pagesOf([{ ...page('7'), picture: new Uint8Array([1, 2, 3]) }], next)).toMatchObject({ refused: 'invalid' })
})
