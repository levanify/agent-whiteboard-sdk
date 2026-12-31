import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  boards,
  describeBoard,
  differences,
  type FontBook,
  isRefusal,
  loadFonts,
  loadFormulas,
  outlined,
  pdf,
  pptx,
  type Refusal,
  readBoardFile,
  saveBoardFile,
  sheetsOf,
  vector,
} from '../index.ts'
import { heads, lines } from '../model/connector.ts'
import { plotKind } from '../model/matrix.ts'
import { presets } from '../model/shape.ts'
import { fontNames } from '../model/style.ts'
import { kinds } from '../pairs/kinds.ts'
import { dresses, everything } from './everything.testing.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let fonts: FontBook
beforeAll(async () => {
  await loadFormulas()
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
const context = () => ({ ids: { next: () => 'x' }, author: 'u_1', now: '', upload: () => undefined })
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes),
  broken = /NaN|undefined|Infinity|\[object/

test('the board with everything on it has one of everything', () => {
  const reader = everything(),
    frames = [...reader.frames.values()],
    edges = [...reader.edges.values()]
  expect(new Set(frames.map(({ style }) => style?.preset))).toEqual(new Set([...presets, undefined]))
  expect(new Set(frames.map(({ style }) => style?.font))).toEqual(new Set([...fontNames, undefined]))
  expect(new Set(frames.flatMap(({ chart }) => chart?.plot.kind ?? []))).toEqual(new Set(plotKind.literals))
  expect(new Set(edges.map(({ line }) => line ?? 'elbow'))).toEqual(new Set(lines))
  for (const end of ['fromHead', 'toHead'] as const)
    expect(new Set(edges.flatMap((edge) => edge[end] ?? []))).toEqual(new Set(heads))
  // What the tests of every pair know, this board has as well: a new kind of thing must be put on it.
  const known = new Set(
      kinds.flatMap(([, { it }]) =>
        Object.entries(it as Record<string, unknown>).flatMap(([key, held]) =>
          key === 'style' ? Object.keys(held as object).map((one) => `style ${one}`) : [key],
        ),
      ),
    ),
    here = new Set(
      frames.flatMap(({ style = {}, ...frame }) => [
        ...Object.keys(frame),
        ...Object.keys(style).map((one) => `style ${one}`),
      ]),
    )
  // Only a meeting makes notes that belong to somebody.
  expect([...known].filter((one) => !here.has(one))).toEqual(['noteOwner'])
})

test.each(dresses)(
  'the board with everything on it is in every kind of file, in the colours of %s',
  async (dress) => {
    const reader = everything(dress)
    expect(JSON.stringify(describeBoard(reader))).not.toMatch(broken)
    for (const each of ['one', 'frames'] as const) {
      const { sheets } = value(await sheetsOf(reader, {}, each))
      for (const { state, area } of sheets) {
        const { bytes } = value(vector(state, area, fonts))
        expect(textOf(bytes)).not.toMatch(broken)
        expect(textOf((await outlined(bytes, fonts, { width: 600, height: 600 })).svg)).not.toMatch(broken)
      }
      expect([...value(await pdf(sheets, 'Everything', fonts)).leftOut].sort()).toEqual([
        'A mind map label was shortened to fit its branch',
        'Bold and italic do not show on Chinese, Japanese, Korean and Tamil letters in a PDF',
        'Emoji have no colours in a PDF',
        'The description of a picture for people who cannot see it',
      ])
      expect([...value(await pptx(sheets, 'Everything', fonts)).leftOut].sort()).toEqual([
        'A cross, two bars or a crow’s foot at the end of a line is a drawing of its own in PowerPoint',
        'Charts and schedules are groups of shapes in PowerPoint, not charts with data',
        'Content that a frame cuts off on the board shows completely in PowerPoint',
        'DejaVu Sans shows as another font on a computer that does not have it',
        'Pen strokes have the same width from end to end in PowerPoint',
        'Rows that a filter takes out of sight are not on the slide',
        'Tags and reactions are shapes of their own in PowerPoint',
        'Text that a table cell cuts off on the board makes its row higher in PowerPoint',
        'The bar at the end of a line is a line of its own in PowerPoint',
        'The dots or lines of the background are finer in PowerPoint',
        'The dots that move along a line do not show in PowerPoint',
        'The hollow head of a line is filled in PowerPoint',
      ])
    }
  },
  200_000,
)

test.each(dresses)('its board file opens as the same board, in the colours of %s', (dress) => {
  const reader = everything(dress),
    { bytes } = value(readBoardFile(textOf(value(saveBoardFile(reader, 'Everything'))))),
    again = value(boards.open(bytes, { context }))
  if (again.reader === undefined) throw new Error('No board')
  // Only what belongs to people is gone.
  expect(differences(reader, again.reader).map(({ says }) => says)).toEqual([
    'Took the ❤️ of u_1 from “A note with tags”, took the 👍 of u_1 from it',
    'Removed the comment “Is this right?” by u_1 on “Dotted”',
  ])
})
