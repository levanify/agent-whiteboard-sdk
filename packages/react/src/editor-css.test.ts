import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync(new URL('./editor.css', import.meta.url), 'utf8')
/** The colours at the top of the file, for a light and a dark page. */
const colours = new Map(
  [...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\);/g)]
    // The first of each name counts. The later ones are for people who ask for stronger colours.
    .toReversed()
    .map(([, name = '', light = '', dark = '']) => [name, [light, dark]] as const),
)
function brightness(colour: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const share = Number.parseInt(colour.slice(at, at + 2), 16) / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}
function contrast(front: string, back: string): readonly [number, number] {
  const [a, b] = [colours.get(front), colours.get(back)]
  if (a === undefined || b === undefined) throw new Error(`No ${front} or ${back}`)
  const [light = 0, dark = 0] = [0, 1].map((theme) => {
    const both = [brightness(a[theme] ?? ''), brightness(b[theme] ?? '')]
    return (Math.max(...both) + 0.05) / (Math.min(...both) + 0.05)
  })
  return [light, dark]
}

const words = [
  ...['paper', 'desk', 'hover'].flatMap((back) => ['ink', 'ink-2', 'ink-3'].map((front) => [front, back] as const)),
  ['ink', 'press'],
  ['accent', 'paper'],
  ['accent', 'desk'],
  ['accent', 'accent-soft'],
  ['ink', 'accent-soft'],
  ['ink-3', 'accent-soft'],
  ['accent-ink', 'accent'],
  ['bad', 'paper'],
  ['bad', 'bad-soft'],
  ['good', 'good-soft'],
  ['warn', 'warn-soft'],
] as const
test.each(words)('%s can be read on %s, in light and in dark', (front, back) => {
  for (const ratio of contrast(front, back)) expect(ratio).toBeGreaterThanOrEqual(4.5)
})
test.each(['paper', 'desk', 'hover', 'press', 'accent-soft'])('the ring of the focus shows on %s', (back) => {
  for (const ratio of contrast('accent', back)) expect(ratio).toBeGreaterThanOrEqual(3)
})
test('whatever moves by itself stands still for those who ask for less motion', () => {
  const asksForMotion = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g)].join(''),
    asksForLess = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/g)].join('')
  const moving = [
    ...css.replace(asksForMotion, '').matchAll(/\n(\.[\w-]+)[^{}]*\{[^{}]*\n\s*(?:transition|animation):/g),
  ]
  expect(moving.length).toBeGreaterThan(0)
  for (const [, name = ''] of moving) expect(asksForLess).toContain(name)
})
test('a table is light on a dark page too, and so is the cell that is being written', () => {
  expect(/\.ao-table > \.ao-table-field\[data-writing\] \{([^}]*)\}/.exec(css)?.[1]).toMatch(
    /background: #ffffff;\s*color: #192738;/,
  )
})

test('the words of an empty board stand right above what it offers, on a phone too', () => {
  for (const place of ['.ao-board-empty', '.ao-start'])
    expect(css.split(`\n${place} {`)[1]?.split('}')[0], place).toContain('inset: var(--start, 24%) 0 auto;')
  expect(css).not.toMatch(/\.ao-(start|board-empty) \{\s*(inset-block-start|top):/)
})

test('what can be done with chosen cells stays whole at the right end of a board and in a narrow window', () => {
  const tools = css.split('\n.ao-table-tools {')[1]?.split('}')[0]
  expect(tools).toContain(
    'transform: translateX(min(0px, max((8 - var(--left)) * 1px, (var(--room) - 8) * 1px - 100%)));',
  )
  expect(tools).toContain('flex-wrap: wrap;')
  expect(tools).toContain('max-width: calc((var(--left) + var(--room) - 16) * 1px);')
})
