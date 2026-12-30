import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { fontsAsNeeded } from '../../index.ts'

test('a page gets a font when a text needs it, and each one once', async () => {
  const read: string[] = []
  const fonts = await fontsAsNeeded((file) => {
    read.push(file)
    return readFile(new URL(`../../../fonts/${file}`, import.meta.url))
  })
  expect(read).toEqual([])
  const text = (bold: boolean) => ({ key: { family: 'Arial', bold, italic: false }, letters: 'abc' })
  await fonts.wantFor([text(false)])
  expect(read).toEqual(['LiberationSans-Regular.ttf'])
  await fonts.wantFor([text(false), text(true)])
  expect(read).toEqual(['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf'])
  expect(fonts.shape('abc', text(true).key).flatMap(({ glyphs }) => glyphs)).toHaveLength(3)
})
test('fonts that do not arrive are a fault, and never a wait without an end', async () => {
  const fonts = await fontsAsNeeded(() => Promise.reject(new Error('offline')))
  const wanted = fonts.wantFor([{ key: { family: 'Arial', bold: false, italic: false }, letters: 'a' }])
  await expect(wanted).rejects.toThrow('The fonts did not arrive')
})
