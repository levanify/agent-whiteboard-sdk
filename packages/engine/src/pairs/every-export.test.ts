import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  checkBoard,
  describeBoard,
  type FontBook,
  isRefusal,
  loadFonts,
  outlined,
  pdf,
  pptx,
  readBoardFile,
  saveBoardFile,
  sheetsOf,
  vector,
} from '../index.ts'
import type { RawEdit } from '../kernel/define/edit.ts'
import { asks } from './asks.ts'
import { kinds } from './kinds.ts'
import { ask, type Open, oneOf, opened, said, saved } from './walk.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes),
  broken = /NaN|undefined|Infinity|\[object/
type Look = (file: Open, wrong: (what: string) => void) => void | Promise<void>

/** The boards that the examples of all edits make of all kinds of frames, one of so many of them. */
async function overBoards(many: number, look: Look): Promise<readonly string[]> {
  const problems: string[] = [],
    seen = new Set<string>()
  for (const [at, [name, kind]] of kinds.entries()) {
    const start = saved(kind),
      edits: readonly RawEdit[] = asks.flatMap(({ usual }) => usual)
    for (const edit of edits.filter((_, index) => (index + at) % many === 0)) {
      const file = opened(start),
        wrong = (what: string) => problems.push(`${name}, ${JSON.stringify(edit)}: ${what}`)
      if (isRefusal(ask(file, [edit])) || seen.has(said(file))) continue
      seen.add(said(file))
      try {
        await look(file, wrong)
      } catch (problem) {
        wrong(problem instanceof Error ? (problem.stack ?? problem.message).slice(0, 600) : String(problem))
      }
    }
  }
  return problems
}

test('each board can be looked at and described, and comes back from its own file', async () => {
  const problems = await overBoards(oneOf(3), async (file, wrong) => {
    const sheets = await sheetsOf(file.reader, {}, 'one')
    if (isRefusal(sheets)) return void wrong(sheets.message)
    for (const { state, area } of sheets.sheets) {
      const drawn = vector(state, area, fonts)
      if (isRefusal(drawn)) return void wrong(drawn.message)
      const looked = await outlined(drawn.bytes, fonts, { width: 400, height: 300 })
      if ([drawn.bytes, looked.svg].some((svg) => broken.test(textOf(svg))))
        wrong('The drawing has no number somewhere')
    }
    if (broken.test(JSON.stringify(describeBoard(file.reader)))) wrong('The description is broken')
    const own = saveBoardFile(file.reader, 'Board'),
      back = isRefusal(own) ? own : readBoardFile(textOf(own))
    if (isRefusal(back)) wrong(back.message)
  })
  expect(problems).toEqual([])
}, 200_000)
test('each board becomes a PDF and slides', async () => {
  const problems = await overBoards(oneOf(16, 8), async (file, wrong) => {
    for (const each of ['one', 'frames'] as const) {
      const sheets = await sheetsOf(file.reader, {}, each)
      // A board that an edit emptied has no frames to give pages of their own.
      if (each === 'frames' && file.reader.frames.size === 0) {
        if (!isRefusal(sheets)) wrong('There are pages of an empty board')
        continue
      }
      if (isRefusal(sheets)) return void wrong(sheets.message)
      for (const made of [await pdf(sheets.sheets, 'Board', fonts), await pptx(sheets.sheets, 'Board', fonts)])
        if (isRefusal(made)) wrong(made.message)
    }
  })
  expect(problems).toEqual([])
}, 200_000)
test('what check_board offers to put right can be done, and after a few times nothing is left', async () => {
  const problems = await overBoards(oneOf(3), (file, wrong) => {
    for (let round = 0; round < 5; round++) {
      const fixes = checkBoard(file.reader, fonts).flatMap(({ fix = [] }) => fix)
      if (fixes.length === 0) return
      const done = ask(file, fixes)
      if (isRefusal(done)) return void wrong(`${done.message} ${JSON.stringify(fixes)}`)
    }
    wrong(`The same again: ${JSON.stringify(checkBoard(file.reader, fonts))}`)
  })
  expect(problems).toEqual([])
}, 200_000)
