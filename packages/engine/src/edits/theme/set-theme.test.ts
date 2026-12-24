import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  board,
  boards,
  checkBoard,
  copyBoard,
  describeBoard,
  isRefusal,
  OpenArtifact,
  onlyFrames,
  type Refusal,
  readBoardFile,
  saveBoardFile,
  themeNames,
  themes,
} from '../../index.ts'
import { templates } from '../../templates/templates.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample(...edits: readonly BoardEdit[]) {
  let id = 100
  const session = boards.create('Looks', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  if (edits.length > 0) value(session.edit(edits))
  return session
}
type Session = ReturnType<typeof sample>
const box = { edit: 'addFrame', x: 0, y: 0, width: 200, height: 100, label: 'A', clip: true } satisfies BoardEdit
const look = (preset: 'rect' | 'note' | 'ellipse' | 'text' | 'code', more = {}) => ({
  ...{ preset, fill: '#ffffff', colour: '#192738', size: 14, bold: false, italic: false },
  ...({ note: { fill: '#ffe27a', size: 16 }, ellipse: { fill: '#e3eef7' }, text: { fill: 'none', size: 18 } }[
    preset as string
  ] ?? {}),
  ...(preset === 'code' ? { fill: '#f5f7fa', size: 13 } : {}),
  ...more,
})
const styleOf = (session: Session, id: string) =>
  [...value(session.reader).frames.values()].find((frame) => frame.id === id)?.style
const lineOf = (session: Session) => value([...value(session.reader).edges.values()][0])
const ocean = { edit: 'setTheme', theme: 'ocean' } as const,
  { text, shape, paper, note, line, font } = themes.ocean
const mixed = [
  { ...box, id: 'b_1' },
  { ...box, id: 'b_2' },
  { edit: 'styleFrame', id: 'b_2', ...look('note') },
  { ...box, id: 'b_3' },
  { edit: 'styleFrame', id: 'b_3', ...look('ellipse') },
  { ...box, id: 'b_4' },
  { edit: 'styleFrame', id: 'b_4', ...look('note', { fill: '#ffc9b0' }) },
  { ...box, id: 'b_5' },
  { edit: 'styleFrame', id: 'b_5', ...look('text', { font: 'Courier New' }) },
  { ...box, id: 'b_6' },
  { edit: 'lockFrame', id: 'b_6', locked: true },
  { edit: 'connectFrames', id: 'e_1', from: { id: 'b_1' }, to: { id: 'b_2' } },
] satisfies readonly BoardEdit[]

test('a theme gives what nobody has coloured new colours and a font, and one undo takes all of it back', () => {
  const session = sample(...mixed),
    before = textOfBytes(value(session.save()))
  value(session.edit([ocean]))
  expect(styleOf(session, 'b_1')).toMatchObject({ fill: paper, colour: text, borderColour: line, font })
  expect(styleOf(session, 'b_2')).toMatchObject({ fill: note, colour: text, size: 16, font })
  expect(styleOf(session, 'b_3')).toMatchObject({ fill: shape, colour: text, borderColour: line })
  expect(lineOf(session)).toMatchObject({ colour: line, labelColour: text })
  value(session.undo())
  expect(textOfBytes(value(session.save()))).toBe(before)
  value(session.redo())
  expect(styleOf(session, 'b_3')).toMatchObject({ fill: shape })
})
test('what somebody chose stays: a colour keeps all colours of its frame, a font stays a font, a locked frame all', () => {
  const session = sample(...mixed, ocean)
  expect(styleOf(session, 'b_4')).toMatchObject({ fill: '#ffc9b0', colour: '#192738', font })
  expect(styleOf(session, 'b_5')).toMatchObject({ fill: 'none', colour: text, font: 'Courier New' })
  expect(styleOf(session, 'b_6')).toBeUndefined()
})
test('another theme, or none, takes the place of the one before', () => {
  const session = sample(...mixed, ocean, { edit: 'setTheme', theme: 'berry' })
  expect(styleOf(session, 'b_2')?.fill).toBe(themes.berry.note)
  expect(styleOf(session, 'b_2')?.font).toBeUndefined()
  value(session.edit([{ edit: 'setTheme', theme: null }]))
  expect(styleOf(session, 'b_2')).toEqual(look('note'))
  expect(lineOf(session).colour).toBeUndefined()
  expect(session.edit([{ edit: 'setTheme', theme: null }])).toMatchObject({ refused: 'invalid' })
})
test('new things of every kind follow the theme, and one with a colour of its own does not', () => {
  const session = sample(ocean)
  value(
    session.edit([
      { ...box, id: 'b_1' },
      { edit: 'insertNotes', notes: ['One'], x: 300, y: 0 },
      { edit: 'insertNotes', notes: ['Two'], x: 600, y: 0, fill: '#ffc9b0' },
      { edit: 'addCard', id: 'b_2', title: 'Task', x: 0, y: 200 },
      { edit: 'addKanban', id: 'b_3', title: 'Launch', x: 0, y: 400 },
      { edit: 'addFormula', id: 'b_4', source: 'x', x: 900, y: 0 },
      { edit: 'importFlow', source: 'flowchart LR; A[Draft] --> B{Sure}', x: 0, y: 1200 },
      { edit: 'convertFrames', ids: ['b_1'], to: 'note' },
    ]),
  )
  const frames = [...value(session.reader).frames.values()],
    fillOf = (label: string) => frames.find((frame) => frame.label === label)?.style?.fill
  expect(['A', 'One', 'Two', 'Task', 'Launch', 'To do', 'Draft', 'Sure'].map(fillOf)).toEqual([
    ...[note, note, '#ffc9b0', paper, paper, shape, paper, shape],
  ])
  expect(styleOf(session, 'b_1')?.borderColour).toBeUndefined()
  expect(styleOf(session, 'b_4')?.colour).toBe(text)
  expect(lineOf(session).colour).toBe(line)
})
test('every template can be read in every theme, and no theme has colours that are hard to read', async () => {
  const fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
  for (const one of templates) {
    const { frames, connectors } = one.content('2026-01-05')
    const insert = { edit: 'insertFrames', frames, connectors, x: 0, y: 0 } as unknown as BoardEdit
    const problems = (session: Session) =>
      checkBoard(value(session.reader), fonts)
        .filter(({ fault }) => fault === 'contrast')
        .map(({ says }) => says)
    const usual = problems(sample(insert)).length
    for (const theme of themeNames)
      expect(
        problems(sample(insert, { edit: 'setTheme', theme })).length,
        `${one.title} in ${theme}`,
      ).toBeLessThanOrEqual(usual)
  }
})
test('own colours are taken when they can be read, and refused with what is wrong when not', () => {
  const session = sample(...mixed),
    own = { text: '#101010', shape: '#ddeeff', paper: '#ffffff', note: '#ffffaa', line: '#335577' }
  for (const [parts, says] of [
    [{ text: '#999999' }, /hard to read/],
    [{ note: '#333333' }, /hard to read on the note/],
    [{ line: '#eeeeee' }, /hardly show/],
    [{ paper: 'white' }, /hex colours/],
  ] as const)
    expect(session.edit([{ edit: 'setTheme', theme: { ...own, ...parts } }])).toMatchObject({
      message: expect.stringMatching(says),
    })
  value(session.edit([{ edit: 'setTheme', theme: own }]))
  expect(styleOf(session, 'b_3')?.fill).toBe('#ddeeff')
  expect(describeBoard(value(session.reader)).theme).toMatchObject({ name: 'Own colours', note: '#ffffaa' })
})
test('the theme is saved with the board, goes along in a copy and a file, and boards from before open', () => {
  const session = sample(...mixed, ocean),
    bytes = value(session.save())
  let id = 0
  const themeIn = (saved: Uint8Array) => new OpenArtifact(board, saved).reader.theme?.name
  expect(themeIn(bytes)).toBe('Ocean')
  expect(themeIn(value(copyBoard(bytes, 'Copy', () => `c${++id}`)))).toBe('Ocean')
  const file = value(readBoardFile(textOfBytes(value(saveBoardFile(value(session.reader), 'File')))))
  expect(themeIn(file.bytes)).toBe('Ocean')
  expect(themeIn(bytesOfText('{"version":1,"title":"Old","frames":[]}'))).toBeUndefined()
})

test('chosen frames in a board file of their own keep the theme for what is added later', () => {
  const state = sample(
    { edit: 'addFrame', id: 'b_1', label: 'One', x: 0, y: 0, width: 200, height: 100, clip: true },
    ocean,
  ).reader
  if (state === undefined) throw new Error('No board')
  const file = value(readBoardFile(textOfBytes(value(saveBoardFile(value(onlyFrames(state, ['b_1'])), 'Part')))))
  expect(new OpenArtifact(board, file.bytes).reader.theme).toEqual(state.theme)
  expect(state.theme?.name).toBe('Ocean')
})
