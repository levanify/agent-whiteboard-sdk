import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { sheet } from '../edits/tables/sheet.testing.ts'
import {
  board,
  isRefusal,
  OpenArtifact,
  readBoardFile,
  saveBoardFile,
  scene,
  triedFormula,
  viewportAt,
} from '../index.ts'
import { readIfWhole } from '../xml/read.ts'

/** More of them at night. */
const { PAIRS } = process.env,
  numRuns = PAIRS === 'all' ? 20_000 : 500
const { table, reader } = sheet([[1, 2, null]]),
  at = { row: 'r_1', column: 'c_C' }
const sign = fc.constantFrom(...'+-*/^&=<>(),:.%"$ ', 'A1', 'B1', 'C1', 'A1:B1', 'SUM(', 'IF(', '12', '1e9', '#', '{')
const tag = fc.constantFrom(
  '<a>',
  '</a>',
  '<a',
  ' b="',
  '"',
  '>',
  '/>',
  '&amp;',
  '&#',
  ';',
  '<!--',
  '-->',
  '<![CDATA[',
  ']]>',
  'x',
)

test('no text that somebody writes as a formula breaks the board', async () => {
  const formula = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.array(sign, { maxLength: 30 }).map((all) => all.join('')),
  )
  await fc.assert(
    fc.property(formula, (text) => {
      const tried = triedFormula(table(), at, `=${text}`)
      expect(tried === undefined || 'value' in tried || typeof tried.fault === 'string').toBe(true)
    }),
    { numRuns },
  )
})
test('no text breaks what reads XML, places and board files', async () => {
  const text = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.json(),
    fc.array(tag, { maxLength: 40 }).map((all) => all.join('')),
  )
  await fc.assert(
    fc.property(text, (given) => {
      expect(() => readIfWhole(given)).not.toThrow()
      expect(() => viewportAt(`board.viewport:${given}`)).not.toThrow()
      expect(isRefusal(readBoardFile(given))).toBe(true)
    }),
    { numRuns },
  )
})
test('a board file that was damaged anywhere is refused, or is a whole board', async () => {
  const file = saveBoardFile(reader(), 'Sums')
  if (isRefusal(file)) throw new Error(file.message)
  const whole = new TextDecoder().decode(file)
  await fc.assert(
    fc.property(fc.nat(whole.length - 1), fc.nat(40), fc.string({ maxLength: 5 }), (from, length, instead) => {
      const read = readBoardFile(whole.slice(0, from) + instead + whole.slice(from + length))
      if (isRefusal(read)) return
      const { reader: opened } = new OpenArtifact(board, read.bytes)
      expect(scene(opened)).toHaveLength(read.frameCount)
    }),
    { numRuns },
  )
})
