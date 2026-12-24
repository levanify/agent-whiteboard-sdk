import { expect, it } from 'vitest'
import { compareText, lower, proper, upper } from './letters.ts'

it('S12 puts text in the order of Excel, whatever the computer speaks', () => {
  const sorted = [
    'co-op',
    'b10',
    'Zebra',
    '_x',
    'coop',
    'b1',
    'élan',
    'apple',
    'elan',
    'Apple pie',
    '1a',
    'zebra',
  ].sort(compareText)
  expect(sorted).toEqual([
    '_x',
    '1a',
    'apple',
    'Apple pie',
    'b1',
    'b10',
    'coop',
    'co-op',
    'elan',
    'élan',
    'Zebra',
    'zebra',
  ])
})
it('S12 sees no difference between capitals and small letters, and does see an accent', () => {
  expect([compareText('ABC', 'abc'), compareText('résumé', 'resume'), compareText('a', 'b')]).toEqual([0, 1, -1])
})
it('N05 changes capitals one character at a time', () => {
  expect([upper('straße'), lower('ÉCOLE'), proper("o'neil's 2nd plan")]).toEqual([
    'STRAßE',
    'école',
    "O'Neil'S 2Nd Plan",
  ])
})
