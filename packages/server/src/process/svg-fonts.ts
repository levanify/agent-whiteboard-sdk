import { usedLetters } from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { Fonts } from './fonts.ts'

/** An SVG with the letters it uses inside, because a computer may not have the fonts that the lines were measured with. */
export const withFonts = Effect.fnUntraced(function* (svg: Uint8Array) {
  const { cutDown } = yield* Fonts,
    text = Buffer.from(svg).toString('utf8')
  const rules = yield* Effect.forEach(
    usedLetters(text),
    ({ family, called, bold, italic, file, letters }) =>
      Effect.map(cutDown(file, letters), (bytes) => {
        // The computer's own Arial comes before the font that stands in for it.
        const own = called === family ? '' : `local("${called}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}"),`
        return `@font-face{font-family:"${called}";font-weight:${bold ? 700 : 400};font-style:${italic ? 'italic' : 'normal'};src:${own}url(data:font/ttf;base64,${Buffer.from(bytes).toString('base64')})}`
      }),
    { concurrency: 4 },
  )
  if (rules.length === 0) return svg
  const inside = text.indexOf('>', text.indexOf('<svg')) + 1
  return Buffer.from(`${text.slice(0, inside)}<style>${rules.join('')}</style>${text.slice(inside)}`)
})
