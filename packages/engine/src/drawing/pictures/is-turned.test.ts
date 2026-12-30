import { expect, test } from 'vitest'
import { isTurned } from '../../index.ts'

/** The start of a photo, in which a camera wrote which way up it was held. */
function photo(way: number, isLittle: boolean): Uint8Array {
  const bytes = new Uint8Array(40),
    view = new DataView(bytes.buffer)
  view.setUint16(0, 0xffd8)
  view.setUint16(2, 0xffe1)
  view.setUint16(4, 34)
  view.setUint32(6, 0x45786966)
  view.setUint16(12, isLittle ? 0x4949 : 0x4d4d)
  view.setUint16(14, 42, isLittle)
  view.setUint32(16, 8, isLittle)
  view.setUint16(20, 1, isLittle)
  view.setUint16(22, 0x0112, isLittle)
  view.setUint16(24, 3, isLittle)
  view.setUint32(26, 1, isLittle)
  view.setUint16(30, way, isLittle)
  return bytes
}

test.each([true, false])('a photo says whether it is shown turned, with small ends first: %s', (isLittle) => {
  expect([1, 3, 6, 8].map((way) => isTurned(photo(way, isLittle)))).toEqual([false, true, true, true])
  expect(isTurned(photo(6, isLittle).subarray(0, 24))).toBe(false)
  expect(isTurned(new Uint8Array(40))).toBe(false)
})
