import { expect, test } from 'vitest'
import { type Edit, textsIn } from './read.ts'
import { Dictionaries, faultOf, filledIn, foreign } from './words.ts'

const moved = (code: string, file = 'a.tsx'): string =>
  textsIn(file, code)
    .flatMap(({ edits = [] }): readonly Edit[] => edits)
    .toSorted((a, b) => b.start - a.start)
    .reduce((now, { start, end, text }) => now.slice(0, start) + text + now.slice(end), code)
const found = (code: string) => textsIn('a.tsx', code).map(({ is, english }) => [is, english])

test('moves over what a person sees, and leaves the rest', () => {
  expect(moved(`const a = () => <Press says="Close" icon="close" className="ao wide" />`)).toBe(
    `const a = () => <Press says={phrase('Close')} icon="close" className="ao wide" />`,
  )
  expect(moved('const a = () => <p>Slide {at} of {slides.length}</p>')).toBe(
    `const a = () => <p>{phrase('Slide {at} of {slides}', { at, slides: slides.length })}</p>`,
  )
  expect(moved('const a = () => tell(`Show ${frame.label} earlier`)')).toBe(
    `const a = () => tell(phrase('Show {label} earlier', { label: frame.label }))`,
  )
  expect(moved(`const names = { a: 'Bring to front' }`)).toBe(
    `const names = perLanguage(() => ({ a: phrase('Bring to front') }))`,
  )
})

test('what is moved over is not moved again', () => {
  const once = moved(`const a = () => <p title="Go there">Slide {at} of {all}</p>`)
  expect(moved(once)).toBe(once)
})

test('leaves the name of a change as it is stored, and refuses a sentence in pieces', () => {
  const name = `const a = () => send([], 'Move frame')`
  expect(moved(name)).toBe(name)
  expect(found(name)).toEqual([['name', 'Move frame']])
  expect(found("const a = () => <p>{count} {count === 1 ? 'frame' : 'frames'} chosen</p>")[0]?.[0]).toBe('pieces')
})

test('the name of a message is for the program, and what it says is for a person', () => {
  expect(found("const a = () => tell({ _tag: 'Refused', says: 'Not now' })").map(([, english]) => english)).toEqual([
    'Not now',
  ])
})

test('words have to have the values and no more forms than the language', () => {
  expect(faultOf('{count} frame|{count} frames', '{count} Element|{count} Elemente', 'de')).toBeUndefined()
  expect(faultOf('A private note|{count} private notes', 'Eine Notiz|{count} Notizen', 'de')).toBeUndefined()
  expect(faultOf('{count} frame|{count} frames', '{count} 個|{count} 個', 'ja')).toMatch(/2 forms/)
  expect(faultOf('Delete {title}', 'Löschen', 'de')).toMatch(/title/)
  expect(faultOf('Close', '', 'de')).toBe('is empty')
})

test('a text without words is listed, shows up as a fault, and goes in from the filled list', async () => {
  const folder = 'app/.local/none/',
    all = await Dictionaries.read('/', [folder]),
    used = { [folder]: [{ english: 'Close', at: 'a.tsx:1' }] }
  expect(all.missing(used)).toEqual([['Close', ...foreign.map(() => '')].join(' ¦ ')])
  expect(all.faults(used)[0]).toBe('a.tsx:1: “Close” has no words in app/.local/none/de.ts. Add a line for it there')
  expect(filledIn('# English ¦ de\nClose ¦ Schließen ¦ Fermer').get('fr')).toEqual({ Close: 'Fermer' })
})
