import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { boards, isRefusal, loadFonts } from '../index.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import { run } from '../model/run.ts'
import { labelMarks } from './label.ts'

test.each([
  // Each piece is drawn as text that runs to the right, so what stood behind a word that runs to the left is before it.
  ['שלום 50%', ['50%', '\u00a0שלום']],
  ['שלום – 50% ok', ['50%', '\u00a0– שלום', '\u00a0ok']],
  ['One 50%', ['One 50%']],
])('keeps the gap in a formatted line: %s', async (text, pieces) => {
  const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url))),
    ids = { next: () => 'h1' },
    context = () => ({ ids, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
    session = boards.create('B', { context })
  session.edit([{ edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 400, height: 80, label: text, clip: false }])
  const { reader } = session,
    frame = isRefusal(reader) ? undefined : [...(reader?.frames.values() ?? [])][0]
  if (frame === undefined) throw new Error('No frame')
  // One run that is there on purpose, as an import from Word makes.
  expect(labelMarks({ ...frame, runs: [mustBe(run, { text })] }, fonts).marks.map((mark) => mark.text)).toEqual(pieces)
})
