import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { outlined } from './outlined.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
const shapesOf = (inside: string, width = 400) =>
  outlined(
    bytesOfText(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200" font-family="Arial">${inside}</svg>`,
    ),
    fonts,
    { width, height: width / 2 },
  )
const drawn = async (inside: string, width?: number) => textOfBytes((await shapesOf(inside, width)).svg)

test('text becomes shapes, each letter once, in its own colour and place', async () => {
  const svg = await drawn(
    '<g fill="#ff0000"><text x="100" y="50" font-size="20">noon</text></g><rect width="5" height="5"/>',
  )
  expect(svg).not.toContain('<text')
  expect(svg).toContain('<rect')
  expect(svg).toContain('#ff0000')
  expect(svg.match(/<path [^>]*id="/g)).toHaveLength(2)
  expect(svg.match(/<use /g)).toHaveLength(4)
  expect(svg).toMatch(/translate\(100 50\)/)
})

test('text in the middle or at the end starts earlier', async () => {
  const startOf = async (anchor: string) =>
    Number(
      /translate\(([\d.]+) /.exec(
        await drawn(`<text x="200" y="50" font-size="20" text-anchor="${anchor}">noon</text>`),
      )?.[1],
    )
  const [start, middle, end] = await Promise.all(['start', 'middle', 'end'].map(startOf))
  expect(start).toBe(200)
  expect(200 - (end ?? 0)).toBeCloseTo(2 * (200 - (middle ?? 0)), 1)
})

test('letters too small to read are drawn as lines', async () => {
  const text = '<text x="10" y="50" font-size="10">noon</text>'
  expect(await drawn(text)).toContain('<use')
  expect(await drawn(text, 100)).not.toContain('<use')
})

test('a rim is drawn under the letters', async () => {
  const svg = await drawn(
    '<text x="10" y="50" font-size="20" fill="#192738" stroke="#ffffff" stroke-width="6" paint-order="stroke">no</text>',
  )
  expect(svg.match(/<use /g)).toHaveLength(4)
  expect(svg.indexOf('stroke="#ffffff"')).toBeLessThan(svg.indexOf('fill="#192738"'))
})

test('letters of other scripts and emoji are drawn, and only those that no font has are named', async () => {
  const said = 'Price \u20ac5 \u2713 \u05e9\u05dc\u05d5\u05dd 新しい設計を確認 체크리스트 완료 கொள்கை ஔவை 🚀✅❤️'
  expect((await shapesOf(`<text x="10" y="50">${said}</text>`)).missing).toEqual([])
  const rare = await shapesOf('<text x="10" y="50">Tea \u8336 \u{20bb7} \u{20bb7}</text><text>\u1780</text>')
  expect(rare.missing).toEqual(['\u{20bb7}', '\u1780'])
})

test('an emoji made of several characters is one picture', async () => {
  const pictures = async (text: string) =>
    (await drawn(`<text x="10" y="50" font-weight="bold">${text}</text>`)).match(/<use /g)?.length
  for (const one of ['👩‍💻', '👍🏽', '🇸🇬', '1️⃣', '🤷‍♀️', '😶‍🌫️', '❤️']) expect(await pictures(one), one).toBe(1)
  expect(await pictures('1😀2')).toBe(3)
})

test('the spaces before a line of code keep their width', async () => {
  const startOf = async (spaces: string) =>
    Number(/translate\(([\d.]+) /.exec(await drawn(`<text x="10" y="50" font-size="20">${spaces}n</text>`))?.[1])
  const one = (await startOf('\u00a0')) - 10
  expect(one).toBeGreaterThan(0)
  expect((await startOf('\u00a0\u00a0\u00a0\u00a0')) - 10).toBeCloseTo(4 * one, 1)
})
