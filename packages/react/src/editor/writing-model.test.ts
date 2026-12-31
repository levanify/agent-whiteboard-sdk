import { expect, test } from 'vitest'
import type { WorldFrame } from './frame-properties.tsx'
import { begin, linkOf, type Message, update } from './writing-model.ts'
import { editFor } from './written-words.ts'

const first = begin('old', 'old')
const range = { collapsed: false } as unknown as Range
const mine = { now: 'old', mine: 'new', label: 'old', isEmpty: false, mayWrite: true }
const letGo = { _tag: 'Done', keeps: false }

test('words go on the board when nobody was there first, and nothing happens if they are the same', () => {
  expect(update(first, { _tag: 'Kept', ...mine })).toEqual([first, [{ _tag: 'Done', keeps: true }]])
  expect(update(first, { _tag: 'Kept', ...mine, mine: 'old' })).toEqual([first, [letGo]])
  // Escape keeps them as well.
  expect(update(first, { _tag: 'Left', ...mine })[1]).toEqual([{ _tag: 'Done', keeps: true }])
})
test('words of somebody else are only replaced after a second Enter', () => {
  const other = { ...mine, now: 'theirs', label: 'theirs' }
  const [told, commands] = update(first, { _tag: 'Kept', ...other })
  expect(told).toMatchObject({ told: 'others', opened: 'theirs' })
  expect(commands).toEqual([{ _tag: 'Issue', says: expect.stringContaining('“theirs”') }, { _tag: 'FocusField' }])
  expect(update(told, { _tag: 'Kept', ...other })[1]).toEqual([{ _tag: 'Done', keeps: true }])
  expect(update(told, { _tag: 'Left', ...other })[1]).toEqual([{ _tag: 'Issue', says: undefined }, letGo])
  // They wrote once more in between, so it is a new question.
  expect(update(told, { _tag: 'Kept', ...other, now: 'again', label: 'again' })[0]).toMatchObject({ opened: 'again' })
})
test('words on a frame that is gone are asked about, and none of them are let go', () => {
  const gone = { ...mine, now: undefined, label: undefined }
  expect(update(first, { _tag: 'Kept', ...gone, mine: ' ', isEmpty: true })[1]).toEqual([letGo])
  const [told, commands] = update(first, { _tag: 'Kept', ...gone })
  expect(commands[0]).toEqual({ _tag: 'Issue', says: expect.stringContaining('deleted this') })
  expect(update(told, { _tag: 'Kept', ...gone })[1]).toEqual([{ _tag: 'Done', keeps: true }])
})
test('whoever may not write any more is told once, and then the words go', () => {
  const reads = { ...mine, mayWrite: false }
  const [told, commands] = update(first, { _tag: 'Kept', ...reads })
  expect([told.told, commands[0]]).toEqual([
    'role',
    { _tag: 'Issue', says: expect.stringContaining('no longer change') },
  ])
  expect(update(told, { _tag: 'Kept', ...reads })[1]).toEqual([letGo])
})
test('the bar and the hint change only when they look different', () => {
  const look: Message = { _tag: 'LookRead', on: { bold: true, link: false } },
    [bold] = update(first, look)
  expect(bold.on.bold).toBe(true)
  expect(update(bold, { ...look, on: { bold: true, link: false } })[0]).toBe(bold)
  expect(update(first, { _tag: 'Written', isEmpty: false })[0]).toBe(first)
  expect(update(first, { _tag: 'Written', isEmpty: true })[0].isEmpty).toBe(true)
  expect(begin('', '').isEmpty).toBe(true)
})
test('a link is made once from an address that is one', () => {
  const [asks] = update(first, { _tag: 'LinkAsked', on: range })
  expect(update(asks, { _tag: 'LinkMade' })).toEqual([asks, []])
  const [named] = update(asks, { _tag: 'AddressWritten', address: ' example.com ' })
  const [made, commands] = update(named, { _tag: 'LinkMade' })
  expect(commands).toEqual([{ _tag: 'MakeLink', on: range, link: linkOf('example.com'), words: 'example.com' }])
  expect(made).toMatchObject({ asking: undefined, address: '' })
  expect(update(made, { _tag: 'LinkMade' })[1]).toEqual([])
  expect(update(named, { _tag: 'LinkLeft' })).toMatchObject([{ asking: undefined }, [{ _tag: 'FocusField' }]])
  expect([linkOf(''), linkOf('javascript:alert(1)')]).toEqual([undefined, undefined])
})
test('words become the change that says least', () => {
  const frame = { id: 'b_a', x: 1, y: 2, label: 'old' } as unknown as WorldFrame,
    bold = { ...frame, runs: [{ text: 'old', bold: true }] } as unknown as WorldFrame
  const words = [{ text: 'new' }]
  expect(editFor(frame, words, 'new', false)).toEqual({ edit: 'renameFrame', id: 'b_a', label: 'new' })
  expect(editFor(bold, words, 'new', false)).toEqual({ edit: 'writeFrame', id: 'b_a', runs: words })
  expect(editFor(bold, words, 'new', true)).toEqual({ edit: 'insertNotes', notes: ['new'], x: 1, y: 2 })
})
