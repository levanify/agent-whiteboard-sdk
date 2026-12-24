import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../../drawing/fonts/font-book.ts'
import { Zip } from '../../import/office/unzip.ts'
import {
  type BoardEdit,
  type BoardReader,
  board,
  boards,
  checkBoard,
  copyBoard,
  describeBoard,
  differences,
  isRefusal,
  OpenArtifact,
  onlyFrames,
  pdf,
  pptx,
  preview,
  type Refusal,
  readBoardFile,
  saveBoardFile,
  sheetsOf,
  vector,
} from '../../index.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const box = { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 200, height: 100, label: 'A', clip: true } as const
function sample(...edits: readonly BoardEdit[]) {
  let id = 100
  const session = boards.create('Ground', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit([box, ...edits]))
  return { session, reader: () => value(session.reader), saved: () => textOfBytes(value(session.save())) }
}
const set = (parts: object) => ({ edit: 'setBackground', ...parts }) as BoardEdit,
  cream = set({ colour: '#fbf7ec', pattern: 'squares' })
const drawn = (state: BoardReader, area = { x: 5, y: 5, width: 100, height: 60 }, isClear = false) =>
  textOfBytes(value(vector(state, area, fonts, isClear)).bytes)

test('a board gets a colour and a pattern, one by one, and undo takes each back', () => {
  const { session, reader, saved } = sample(),
    before = saved()
  expect(before).not.toContain('background')
  value(session.edit([set({ colour: '#fbf7ec' })]))
  expect(describeBoard(reader()).background).toEqual({ colour: '#fbf7ec' })
  value(session.edit([set({ pattern: 'lines' })]))
  expect(describeBoard(reader()).background).toEqual({ colour: '#fbf7ec', pattern: 'lines' })
  value(session.edit([set({ colour: null })]))
  expect(describeBoard(reader()).background).toEqual({ pattern: 'lines' })
  value(session.edit([set({ pattern: null })]))
  expect(saved()).toBe(before)
  for (let i = 0; i < 3; i++) value(session.undo())
  expect(describeBoard(reader()).background).toEqual({ colour: '#fbf7ec' })
  value(session.undo())
  expect(saved()).toBe(before)
  expect(describeBoard(reader())).not.toHaveProperty('background')
})
test('what is no colour, no pattern or no change is refused with what to do', () => {
  const { session } = sample(cream)
  for (const [parts, says] of [
    [{ colour: 'red' }, /hex colour such as #fbf7ec/],
    [{ pattern: 'waves' }, /pattern/],
    [{ colour: '#fbf7ec' }, /like this already/],
    [{}, /like this already/],
  ] as const)
    expect(session.edit([set(parts)])).toMatchObject({ message: expect.stringMatching(says) })
})
test('the background goes along in a copy, a board file, chosen frames and a restored version', () => {
  const { session, reader } = sample(cream),
    look = { colour: '#fbf7ec', pattern: 'squares' }
  let id = 0
  const inside = (saved: Uint8Array) => new OpenArtifact(board, saved).reader.background
  expect(inside(value(session.save()))).toEqual(look)
  expect(inside(value(copyBoard(value(session.save()), 'Copy', () => `c${++id}`)))).toEqual(look)
  expect(inside(value(readBoardFile(textOfBytes(value(saveBoardFile(reader(), 'File'))))).bytes)).toEqual(look)
  expect(value(onlyFrames(reader(), ['b_1'])).background).toEqual(look)
  expect(inside(bytesOfText('{"version":1,"title":"Old","frames":[]}'))).toBeUndefined()
  const then = sample().reader()
  expect(differences(then, reader()).map(({ says }) => says)).toEqual([
    'Gave the board another background: light yellow with squares',
  ])
  expect(differences(reader(), then).map(({ says }) => says)).toEqual(['Gave the board its usual background'])
})
test('pictures show the colour and the pattern where they are on the board, and nothing without them', () => {
  const plain = drawn(sample().reader()),
    squares = drawn(sample(cream).reader())
  expect(plain).not.toContain('#fbf7ec')
  // Lines at 20, 40 and 60, counted from the corner of the board and not of the picture.
  expect(squares).toMatch(/<rect width="100" height="60" fill="#fbf7ec"\/><path d="M0 15H100M0 35H100M0 55H100M15 0V60/)
  expect(squares.length).toBeGreaterThan(plain.length)
  expect(drawn(sample(cream).reader(), undefined, true)).toBe(plain)
  expect(drawn(sample(set({ pattern: 'plain' })).reader())).toBe(plain)
  expect(drawn(sample(set({ pattern: 'dots' })).reader())).toMatch(/stroke-linecap="round" stroke-dasharray="0 20"/)
  expect(drawn(sample(set({ colour: '#1d2633' })).reader())).toContain('fill="#1d2633"')
  expect(preview(sample(cream).reader())).toContain('fill="#fbf7ec"')
  expect(preview(sample().reader())).not.toContain('fbf7ec')
  const wide = drawn(sample(cream).reader(), { x: 0, y: 0, width: 900_000, height: 900_000 })
  expect(wide.length).toBeLessThan(200_000)
})
test('PDF and PowerPoint have it on every page, and PowerPoint says that its pattern is another', async () => {
  const slides = async (...edits: readonly BoardEdit[]) => {
    const { sheets } = value(await sheetsOf(sample(...edits).reader(), {}, 'frames')),
      made = value(await pptx(sheets, 'Ground', fonts)),
      page = value(await pdf(sheets, 'Ground', fonts))
    expect(page.leftOut).toEqual([])
    return {
      xml: textOfBytes(value(await new Zip(made.bytes).read('ppt/slides/slide1.xml'))),
      leftOut: made.leftOut,
      size: page.bytes.length,
    }
  }
  const usual = await slides(),
    colour = await slides(set({ colour: '#eef5fd' })),
    both = await slides(cream)
  expect(usual.xml).not.toContain('<p:bg>')
  expect(colour.xml).toMatch(/<p:cSld name="A"><p:bg><p:bgPr><a:solidFill><a:srgbClr val="EEF5FD"\/>/)
  expect(colour.leftOut).toEqual([])
  expect(colour.size).toBeGreaterThan(usual.size)
  expect(both.xml).toMatch(/<a:pattFill prst="lgGrid"><a:fgClr>.*<a:bgClr><a:srgbClr val="FBF7EC"\/>/)
  expect(both.leftOut).toEqual(['The dots or lines of the background are finer in PowerPoint'])
})
test('words on the board itself are checked against its colour', () => {
  const words = [
    {
      edit: 'styleFrame',
      id: 'b_1',
      preset: 'text',
      fill: 'none',
      colour: '#192738',
      size: 14,
      bold: false,
      italic: false,
    },
  ] as readonly BoardEdit[]
  const faults = (...edits: readonly BoardEdit[]) =>
    checkBoard(sample(...words, ...edits).reader(), fonts).filter(({ fault }) => fault === 'contrast')
  expect(faults(cream)).toEqual([])
  expect(faults(set({ colour: '#1d2633' }))).toMatchObject([
    { ids: ['b_1'], fix: [{ edit: 'restyleFrames', set: { colour: '#ffffff' } }] },
  ])
})
