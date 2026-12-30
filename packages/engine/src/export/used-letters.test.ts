import { expect, test } from 'vitest'
import { usedLetters } from '../index.ts'

test('a picture needs only the letters that it shows, of the font and the weight that it shows them in', () => {
  const used = usedLetters(
    '<svg><text font-family="Arial">abba</text><text font-family="Arial" font-weight="700">c<tspan>d</tspan></text>' +
      '<text font-family="Arial">z</text><rect/></svg>',
  )
  const found = used.map(({ called, bold, italic, letters }) => [
    ...[called, bold, italic],
    String.fromCodePoint(...letters),
  ])
  expect(found).toEqual([
    ['Arial', false, false, 'abz'],
    ['Arial', true, false, 'cd'],
  ])
})
