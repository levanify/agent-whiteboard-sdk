import type { Picture } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { fieldsOf, newLook } from './picture-look.ts'

const plain = { kind: 'picture' } as unknown as Picture,
  framed = { ...plain, corner: 8, alt: 'A hill', border: { width: 2, colour: '#ff0000' } } as unknown as Picture
test('the form begins with what the picture has, and that is no change', () => {
  expect(fieldsOf(plain)).toEqual({ radius: '0', thick: '0', colour: '#192738', says: '' })
  expect(fieldsOf(framed)).toEqual({ radius: '8', thick: '2', colour: '#ff0000', says: 'A hill' })
  for (const picture of [plain, framed]) expect(newLook(picture, fieldsOf(picture))).toBeUndefined()
})
test('only what is new is sent, and what is emptied goes away', () => {
  const after = (picture: Picture, change: Partial<ReturnType<typeof fieldsOf>>) =>
    newLook(picture, { ...fieldsOf(picture), ...change })
  expect(after(plain, { radius: '4' })).toEqual({ corner: 4 })
  // A colour without a border is nothing to see.
  expect(after(plain, { colour: '#00ff00' })).toBeUndefined()
  expect(after(plain, { colour: '#00ff00', thick: '3' })).toEqual({ border: { colour: '#00ff00', width: 3 } })
  expect(after(framed, { colour: '#00ff00' })).toEqual({ border: { colour: '#00ff00', width: 2 } })
  expect(after(framed, { thick: '0', says: ' ' })).toEqual({ border: null, alt: null })
})
