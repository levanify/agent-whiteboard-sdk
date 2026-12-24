import { expect, test } from 'vitest'
import { penChoices } from '../editor/pens.ts'
import { fills, inks } from '../editor/style-controls.tsx'
import { colourName } from './colour-name.ts'

test.each([
  ['fills', fills.filter((fill) => fill !== 'none')],
  ['inks', inks],
  ['pens', penChoices.ink.colours],
  ['highlighters', penChoices.highlighter.colours],
])('no two of the %s on offer are called the same', (_, colours) => {
  const names = colours.map(colourName)
  expect(new Set(names).size).toBe(names.length)
})
test('a colour is called what people call it', () => {
  expect(['#ffffff', '#000000', '#808080', '#c22f2f', '#ffe27a', '#1f5eff', '#bfe8d4'].map(colourName)).toEqual([
    'white',
    'black',
    'grey',
    'red',
    'yellow',
    'blue',
    'light green',
  ])
})
