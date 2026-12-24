import { readFile } from 'node:fs/promises'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { everyElement, textOf } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'
import { textOfBytes } from '../xml/encoding.ts'
import { expect, test } from 'vitest'
import { boards, copyBoard, scene, vector, type BoardEdit } from '../index.ts'

function value<T>(input: T | Refusal): T {
  if (isRefusal(input)) throw Error(input.message)
  return input
}
function host(start: number) {
  let id = start
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
            upload: () => undefined,
    }),
  }
}
const frame = {
  edit: 'addFrame',
  x: 0,
  y: 0,
  width: 240,
  height: 180,
  label: 'Goal < 2 & 3',
  clip: true,
} satisfies BoardEdit
const style = { preset: 'diamond', fill: '#eeeefa', colour: '#223344', size: 18, bold: true, italic: true } as const
test('preserves Board diamond label bounds and literal text across independent template copies', async () => {
  const fonts = await loadFonts((file) => readFile(new URL('../../fonts/' + file, import.meta.url)))
  const original = boards.create('Team', host(0))
  value(original.edit([frame, { edit: 'styleFrame', id: 'b_1', ...style }]))
  const published = value(copyBoard(value(original.save()), 'Template', () => '2', { tags: ['Labels'] }))
  const clone = value(boards.duplicate(published, 'Copy', host(2)))
  expect(scene(clone.reader)).toMatchObject([{ id: 'b_3', label: frame.label, style }])
  const crop = { x: 0, y: 0, width: 240, height: 180 }
  const exported = () => value(vector(clone.reader, crop, fonts)).bytes
  const before = exported()
  const root = readXml(textOfBytes(before))
  expect(textOf(root)).toBe(frame.label)
  expect([...everyElement(root)].find((item) => item.name === 'text')?.attributes).toMatchObject({
    'font-weight': 'bold',
    'font-style': 'italic',
    'font-size': '18',
    fill: style.colour,
    x: '120',
    'text-anchor': 'middle',
  })
  value(clone.edit([{ edit: 'styleFrame', id: 'b_3', ...style, preset: 'rect' }]))
  expect(exported()).not.toEqual(before)
  value(clone.undo())
  expect(exported()).toEqual(before)
  expect(value(boards.open(published, host(3))).reader?.template?.tags).toEqual(['Labels'])
})
