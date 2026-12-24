import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { type FontBook, loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  boards,
  checkBoard,
  describeBoard,
  find,
  formulaMarks,
  formulaProblem,
  isRefusal,
  loadFormulas,
  pdf,
  pptx,
  type Refusal,
  sheetsOf,
  vector,
} from '../../index.ts'
import { textOfBytes } from '../../xml/encoding.ts'

let fonts: FontBook
const before = formulaMarks({ formula: 'a^2', width: 200, height: 60 })
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
  await loadFormulas()
})
function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample(...edits: readonly BoardEdit[]) {
  let id = 0
  const session = boards.create('Maths', {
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
const root = String.raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`,
  add = { edit: 'addFormula', id: 'b_1', source: root, x: 0, y: 0 } satisfies BoardEdit
type Session = ReturnType<typeof sample>
const only = (session: Session) => value([...value(session.reader).frames.values()][0])
const shown = (source: string, width = 400, height = 100) => formulaMarks({ formula: source, width, height })
const textOf = (source: string) => shown(source).flatMap(({ text }) => text ?? [])
const messageOf = (result: unknown): string => {
  if (!isRefusal(result as Refusal)) throw new Error('It was taken')
  return (result as Refusal).message
}

test('a formula is added with room for all of it, and undo and redo bring back what was there', () => {
  const session = sample()
  value(session.edit([add]))
  const item = only(session)
  expect(item.formula).toBe(root)
  expect(item.width).toBeGreaterThan(100)
  expect(item.width).toBeGreaterThan(item.height)
  value(session.undo())
  expect(value(session.reader).frames.size).toBe(0)
  value(session.redo())
  expect(only(session)).toEqual(item)
})
test('another formula can be written in the same frame and undone', () => {
  const session = sample(add)
  value(session.edit([{ edit: 'setFormula', id: 'b_1', source: '$$E = mc^2$$' }]))
  expect(only(session).formula).toBe('E = mc^2')
  value(session.undo())
  expect(only(session).formula).toBe(root)
})
test('a formula is outlines and no text, and gets smaller where it has no room', () => {
  const marks = shown(root)
  expect(marks.length).toBeGreaterThan(8)
  expect(marks.every(({ tag, at }) => tag === 'path' && !/NaN|undefined/.test(String(at['d'])))).toBe(true)
  for (const { at } of shown(root, 40, 20)) {
    const numbers =
      String(at['d'])
        .match(/-?\d+(?:\.\d+)?/g)
        ?.map(Number) ?? []
    expect(numbers.filter((_, i) => i % 2 === 0).every((x) => x >= -1 && x <= 41)).toBe(true)
    expect(numbers.filter((_, i) => i % 2 === 1).every((y) => y >= -1 && y <= 21)).toBe(true)
  }
})
test('a formula that is wrong is refused with what is wrong, and one that is there already shows it', () => {
  const session = sample(add)
  for (const [source, says] of [
    ['\\frac{a', /brace/],
    ['\\fraction{a}{b}', /\\fraction is not a command/],
    ['\\begin{thing}a\\end{thing}', /thing/],
    ['a^b^c', /exponent/i],
    ['  ', /Write a formula/],
    ['x'.repeat(2001), /at most 2000/],
  ] as const) {
    expect(messageOf(session.edit([{ ...add, id: 'b_2', source }]))).toMatch(says)
    expect(messageOf(session.edit([{ edit: 'setFormula', id: 'b_1', source }]))).toMatch(says)
  }
  expect(textOf('\\fraction{a}{b}')).toEqual(['\\fraction{a}{b}', expect.stringMatching(/\\fraction is not a command/)])
})
test('nothing in a formula can open an address, run something, make a new command or keep the board busy', () => {
  for (const source of [
    '\\href{javascript:alert(1)}{x}',
    '\\url{https://example.com}',
    '\\def\\x{\\x\\x}\\x',
    '\\newcommand{\\x}{\\x}\\x',
    '\\require{html}\\style{color:red}{x}',
    '\\class{a}{x}',
    '\\cssId{a}{x}',
    '\\unicode{x3c}',
    '\\includegraphics{x}',
    '\\tag{1} x',
    '\\label{a} x',
    '\\mmlToken{mi}[href="https://example.com"]{x}',
  ])
    expect(formulaProblem(source), source).toMatch(/\S/)
  const start = performance.now()
  for (const source of [
    '{'.repeat(1000) + '}'.repeat(1000),
    '\\sqrt{'.repeat(300) + 'x' + '}'.repeat(300),
    'x^{'.repeat(600) + 'x' + '}'.repeat(600),
    '\\frac{1}{'.repeat(200) + 'x' + '}'.repeat(200),
    `\\begin{matrix}${'&'.repeat(1900)}\\end{matrix}`,
    `\\hspace{1${'0'.repeat(300)}em}x`,
    '\\rule{99999em}{99999em}',
    '\\left('.repeat(280),
  ]) {
    formulaProblem(source)
    expect(shown(source).length).toBeGreaterThan(0)
  }
  // Far more than it takes, so that a busy machine does not fail it.
  expect(performance.now() - start).toBeLessThan(15_000)
  const svg = textOfBytes(
    value(
      vector(
        value(sample({ ...add, source: '\\text{<script>alert(1)</script>} < x' }).reader),
        { x: 0, y: 0, width: 900, height: 90 },
        fonts,
      ),
    ).bytes,
  )
  expect(svg).not.toContain('<script')
})
test('letters with accents and letters that the typesetter does not have are drawn too', () => {
  expect(textOf('\\text{größe}')).toEqual(['ß'])
  expect(textOf('\\text{日本}').join('')).toBe('日本')
})
test('every export has the formula as vectors, and says nothing is left out', async () => {
  const session = sample(add),
    made = value(await sheetsOf(value(session.reader), {}, 'one'))
  const slides = value(await pptx(made.sheets, 'Maths', fonts)),
    pages = value(await pdf(made.sheets, 'Maths', fonts))
  expect([...slides.leftOut, ...pages.leftOut]).toEqual([])
  const { state, area } = value(made.sheets[0]),
    drawing = textOfBytes(value(vector(state, area, fonts)).bytes)
  expect(drawing.match(/<path /g)?.length).toBeGreaterThan(8)
  expect(drawing).not.toContain('frac')
})
test('agents read the source, and find and the checks know formulas', () => {
  const session = sample(add),
    reader = value(session.reader)
  expect(value(describeBoard(reader)).frames[0]).toMatchObject({ formula: root })
  expect(find(reader, { text: 'sqrt', matchCase: false })).toMatchObject([{ kind: 'formula' }])
  expect(checkBoard(reader, fonts)).toEqual([])
})
test('before the typesetter is there, a formula shows what somebody wrote', () => {
  expect(before).toMatchObject([{ tag: 'text', text: 'a^2' }])
})
