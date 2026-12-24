import { type Preset, shapeGroups, shapeKinds } from '@agent-whiteboard/engine'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { ShapeList, shapesLike } from '../../../packages/react/src/editor/shape-picker.tsx'

const presets = Object.keys(shapeKinds) as Preset[]
test('people find a shape by its name, by another word for it and by its group', () => {
  const first = (text: string) => shapesLike(text)[0]
  for (const [text, preset] of [
    ['gear', 'gear'],
    ['HEART', 'heart'],
    ['speech', 'callout'],
    ['donut', 'ring'],
    ['if', 'diamond'],
    ['curly', 'braces'],
    ['  arrow right ', 'arrowRight'],
    ['star 5', 'star'],
    ['banner', 'ribbonDown'],
  ] as const)
    expect(first(text), text).toBe(preset)
  expect(shapesLike('callouts').length).toBeGreaterThan(10)
  expect(shapesLike('')).toEqual(presets)
  expect(shapesLike('xylophone')).toEqual([])
  // Each one comes first when its whole name is typed.
  for (const preset of presets) expect(first(shapeKinds[preset].says), preset).toBe(preset)
})
test('the menu has every shape once, with its name, in groups', () => {
  const page = renderToStaticMarkup(createElement(ShapeList, { onPick: () => {}, current: 'heart' })),
    names = [...page.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(([, name]) => name)
  expect(names).toHaveLength(presets.length)
  expect(new Set(names).size).toBe(presets.length)
  for (const group of shapeGroups) expect(page).toContain(`role="group" aria-label="${group}"`)
  expect(page.match(/aria-pressed="true"/g)).toHaveLength(1)
  expect(page).toContain('aria-label="Find a shape"')
})
