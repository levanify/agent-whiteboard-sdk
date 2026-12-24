import { expect, test } from 'vitest'
import { cellBox, names, type Table } from './table-range.ts'
import { coveredBy, lookToWrite, shiftInto } from './writing-room.ts'

test('What is written moves only as far as it must to show above the keyboard', () => {
  const room = { top: 50, bottom: 450 }
  expect(shiftInto({ top: 100, bottom: 200 }, room)).toBe(0)
  const below = { top: 500, bottom: 600 },
    up = shiftInto(below, room)
  expect(up).toBeLessThan(0)
  expect(below.bottom + up).toBeLessThanOrEqual(room.bottom)
  expect(shiftInto({ top: 0, bottom: 60 }, room)).toBeGreaterThan(0)
  // Of something taller than the room, the first line shows.
  const tall = { top: 200, bottom: 900 }
  expect(tall.top + shiftInto(tall, room)).toBeGreaterThanOrEqual(room.top)
  expect(tall.top + shiftInto(tall, room)).toBeLessThan(room.top + 40)
})

test('Writing with a finger comes close enough to read, with the text in the upper half', () => {
  const size = { width: 375, height: 700 },
    box = { x: 100, y: 100, width: 180, height: 180 }
  const camera = lookToWrite(box, 14, size, 0.2)
  expect(camera.zoom * 14).toBeCloseTo(16)
  const middle = size.height / 2 + (box.y + box.height / 2 - camera.center.y) * camera.zoom
  expect(middle).toBeLessThan(size.height / 2)
  // Someone who is already closer stays there, and a wide frame is not cut off.
  expect(lookToWrite(box, 14, size, 3).zoom).toBe(3)
  expect(lookToWrite({ ...box, width: 1000 }, 14, size, 0.2).zoom * 1000).toBeLessThanOrEqual(size.width)
})

test('A cell is found in its table, also in the row of names', () => {
  const table = {
    columns: [
      { id: 'a', label: 'A', width: 100 },
      { id: 'b', label: 'B', width: 150 },
    ],
    rows: [
      { id: 'one', height: 30, cells: [] },
      { id: 'two', height: 40, cells: [] },
    ],
    heading: false,
  } as unknown as Table
  expect(cellBox(table, { row: 'two', column: 'b' })).toEqual({ x: 100, y: 30, width: 150, height: 40 })
  const named = { ...table, heading: undefined } as Table
  expect(cellBox(named, { row: names, column: 'a' })).toMatchObject({ x: 0, y: 0, width: 100 })
  expect(cellBox(named, { row: 'one', column: 'a' }).y).toBeGreaterThan(0)
})

test('Only the keyboard of somebody who writes covers the board', () => {
  const page = { height: 714, writes: true }
  expect(coveredBy({ scale: 1, offsetTop: 88, height: 335 }, page)).toBe(291)
  // A phone that is turned while the keyboard goes away still tells the height of before.
  expect(coveredBy({ scale: 1, offsetTop: 0, height: 335 }, { ...page, writes: false })).toBe(0)
  // A page that is zoomed in shows less too.
  expect(coveredBy({ scale: 2, offsetTop: 0, height: 357 }, page)).toBe(0)
  // Safari can show a little more than the page.
  expect(coveredBy({ scale: 1, offsetTop: 0, height: 730 }, page)).toBe(0)
})
