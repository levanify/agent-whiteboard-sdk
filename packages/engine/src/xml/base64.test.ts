import { expect, test } from 'vitest'
import { base64, fromBase64, slowBase64, slowFromBase64 } from './base64.ts'

const noise = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 7919 + (i >> 3) * 31) & 255)

test('bytes of every length become the base64 that others write, and come back', () => {
  for (const length of [0, 1, 2, 3, 4, 5, 255, 256, 257, 70_001]) {
    const bytes = noise(length),
      text = Buffer.from(bytes).toString('base64')
    for (const to of [base64, slowBase64]) expect(to(bytes)).toBe(text)
    for (const from of [fromBase64, slowFromBase64]) {
      expect(from(text)).toEqual(bytes)
      expect(from(text.replace(/=+$/, ''))).toEqual(bytes)
    }
  }
})

test('what is not base64 does not come back as it was', () => {
  for (const text of ['A', 'AB==CD==', 'a-_b', 'QUJD\nREVG', 'QR==', '====', 'é€AA'])
    for (const from of [fromBase64, slowFromBase64]) expect(base64(from(text))).not.toBe(text)
})
