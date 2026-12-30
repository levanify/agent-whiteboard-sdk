import { filterSays, scene } from '@agent-whiteboard/engine'
import { Children, isValidElement } from 'react'
import { beforeEach, expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { allOf, dated, nameIn, nameWithin, perLanguage, phrase } from './phrase.ts'
import { phraseWith } from './phrase-with.tsx'
import { reasonOf } from './refusals.ts'
import { alsoSpeak, type Language, language, languageOf, speak } from './speaking.ts'
import { filterSaid } from './table-words.ts'

beforeEach(() => speak('en'))

test('says one and several, with the numbers of the language', async () => {
  const frames = (count: number) => phrase('{count} frame|{count} frames', { count })
  expect([0, 1, 2, 1234].map(frames)).toEqual(['0 frames', '1 frame', '2 frames', '1,234 frames'])
  await speak('de')
  expect([0, 1, 1234].map(frames)).toEqual(['0 Elemente', '1 Element', '1.234 Elemente'])
  await speak('fr')
  // Nothing is one of something in French.
  expect([0, 1, 2].map(frames)).toEqual(['0 élément', '1 élément', '2 éléments'])
  expect(phrase('{count} hour|{count} hours', { count: 1_000_000 })).toMatch(/heures$/)
  await speak('ja')
  expect([1, 2].map(frames)).toEqual(['要素 1 個', '要素 2 個'])
})

test('puts names where the language wants them, and joins them its way', async () => {
  await speak('ja')
  expect(phrase('{to} waits for {from}', { from: '甲', to: '乙' })).toBe('乙 は 甲 を待ちます')
  expect(allOf(['a', 'b', 'c'])).toBe('a、b、c')
  await speak('de')
  expect(allOf(['a', 'b', 'c'])).toBe('a, b und c')
  expect(nameWithin(nameIn('Rounded rectangle'))).toBe('Abgerundetes Rechteck')
  expect(dated('2026-03-02T12:00:00Z', { dateStyle: 'long', timeZone: 'UTC' })).toBe('2. März 2026')
})

test('puts a link or a button where the language wants it', async () => {
  const parts = () => Children.toArray(phraseWith('{to} waits for {from}', { from: 'link', to: 'button' }))
  const said = () => parts().map((part) => (isValidElement<{ children: unknown }>(part) ? part.props.children : part))
  expect(said().filter((part) => part !== '')).toEqual(['button', ' waits for ', 'link'])
  await speak('ja')
  expect(said().join('')).toBe('button は link を待ちます')
})

test('shows the English of what has no words yet, with English numbers and without its hint', async () => {
  await speak('de')
  expect(phrase('{count} thing nobody translated|{count} things nobody translated', { count: 1234 })).toBe(
    '1,234 things nobody translated',
  )
  expect(phrase('Newly written@test')).toBe('Newly written')
  expect(phrase('Open@comments')).toBe('Offen')
  await speak('en')
  expect(phrase('Open@comments')).toBe('Open')
})

test('a table outside of a component follows the language', async () => {
  const sides = perLanguage(() => ({ left: phrase('Left'), right: phrase('Right') })),
    list = perLanguage(() => [phrase('Left'), phrase('Right')])
  expect(Object.values(sides)).toEqual(['Left', 'Right'])
  await speak('es')
  expect([sides.left, ...list]).toEqual(['Izquierda', 'Izquierda', 'Derecha'])
  expect(Object.keys(sides)).toEqual(['left', 'right'])
  expect(list.map((one) => one.length)).toEqual([9, 7])
})

test('of two languages asked for, the later one stays, and one that cannot be loaded changes nothing', async () => {
  await Promise.all([speak('de'), speak('fr')])
  expect(language()).toBe('fr')
  const words = { words: {} }
  const load = () => Promise.resolve(words)
  alsoSpeak({ de: load, fr: load, es: () => Promise.reject(new Error('offline')), ja: load, 'zh-Hans': load })
  await speak('es')
  expect(language()).toBe('fr')
  // It is one promise, because a component that waits asks again each time it is drawn.
  expect(speak('es')).toBe(speak('es'))
})

test('takes the first language of the browser that there is', () => {
  const cases: readonly (readonly [string[], Language])[] = [
    [['de-AT', 'en'], 'de'],
    [['pt-BR', 'fr-CA'], 'fr'],
    [['zh-CN'], 'zh-Hans'],
    [['zh-SG'], 'zh-Hans'],
    [['zh-TW', 'ja'], 'ja'],
    [['sv'], 'en'],
    [[], 'en'],
  ]
  for (const [wanted, is] of cases) expect(languageOf(wanted)).toBe(is)
})

test('says why something was refused by its kind, and what only the English explains in English', async () => {
  const locked = { refused: 'locked', message: 'Frame b_1 is locked' },
    invalid = { refused: 'invalid', message: 'A row needs an id' }
  expect(reasonOf(locked)).toBe('Frame b_1 is locked')
  await speak('de')
  expect(reasonOf(locked)).toBe('Es ist gesperrt. Entsperren Sie es zuerst')
  expect(reasonOf(invalid)).toBe('A row needs an id')
})

test('a filter says in English what the engine writes below the table', () => {
  const board = new MemoryBoard(),
    columns = ['c_1', 'c_2', 'c_3', 'c_4', 'c_5'].map((id) => ({ id, label: `Name ${id}`, width: 100 }))
  const test = (column: string, test: 'contains' | 'is' | 'empty' | 'larger' | 'smaller', value?: string | number) =>
    ({ edit: 'filterBoardTable', id: 'b_t', column, test, ...(value === undefined ? {} : { value }) }) as const
  const failed = board.edit([
    { edit: 'addFrame', id: 'b_t', x: 0, y: 0, width: 500, height: 118, label: 'Orders' },
    { edit: 'setBoardTable', id: 'b_t', columns, rows: [{ id: 'r_1', height: 30, cells: [1, 2, 3, null, 'ab'] }] },
    ...[test('c_1', 'larger', 0), test('c_2', 'smaller', 1), test('c_3', 'is', 3), test('c_4', 'empty')],
    test('c_5', 'contains', 'a'),
  ])
  expect(failed?.refusal.message).toBeUndefined()
  const table = scene(board.view().reader).find(({ label }) => label === 'Orders')?.matrix
  if (table === undefined) throw new Error('There is no table')
  expect(filterSaid(table)).toMatch(/^0 of 1 rows\. Name c_1 larger than 0, and /)
  expect(filterSaid(table)).toBe(filterSays(table))
})
