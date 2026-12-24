import type { FontBook } from '../fonts/font-book.ts'
import type { FontFace, ShapedGlyph } from '../fonts/font-face.ts'
import { upper } from '../locale/letters.ts'
import { levelsOf } from './directions.ts'
import { type Paragraph, raisedSize, smallCapital, type TextRun } from './paragraph.ts'

export interface ShapedItem {
  readonly from: number
  readonly to: number
  readonly run: TextRun
  readonly face: FontFace
  readonly size: number
  readonly level: number
  readonly glyphs: readonly ShapedGlyph[]
}
export interface ShapedText {
  readonly text: string
  readonly items: readonly ShapedItem[]
  readonly widths: Float64Array
  readonly notExact: readonly string[]
}

export function shapeParagraph(paragraph: Paragraph, fonts: FontBook, scale: number): ShapedText {
  const text =
    paragraph.runs.length === 1 ? (paragraph.runs[0]?.text ?? '') : paragraph.runs.map((r) => r.text).join('')
  const levels = levelsOf(text, paragraph.rightToLeft),
    widths = new Float64Array(text.length),
    items: ShapedItem[] = [],
    notExact = new Set<string>()
  let start = 0
  for (const run of paragraph.runs) {
    const note = fonts.note(run.font.family),
      full = run.size * scale * (run.raise === undefined || run.raise === 0 ? 1 : raisedSize)
    if (run.box !== undefined) {
      items.push({
        from: start,
        to: start + run.text.length,
        run,
        face: fonts.face(run.font),
        size: full,
        level: levels?.[start] ?? 0,
        glyphs: [],
      })
      widths[start] = run.box.width
      start += run.text.length
      continue
    }
    if (note !== undefined) notExact.add(note)
    for (const part of partsOf(run, start, levels)) {
      const shown = text.slice(part.from, part.to),
        size = part.small ? full * smallCapital : full
      const pieces = part.blank
        ? []
        : fonts.shape(run.caps === undefined ? shown : upper(shown), run.font, {
            rightToLeft: part.level % 2 === 1,
            kerning: run.kerning === true,
          })
      if (part.blank)
        items.push({
          from: part.from,
          to: part.to,
          run,
          face: fonts.face(run.font),
          size,
          level: part.level,
          glyphs: [],
        })
      const sorted = pieces
        .map((piece) => ({ piece, first: piece.glyphs.reduce((least, g) => Math.min(least, g.from), shown.length) }))
        .sort((a, b) => a.first - b.first)
      sorted.forEach(({ piece, first }, i) => {
        if (piece.missing !== '')
          notExact.add(`No font we have can draw: ${[...new Set(piece.missing)].slice(0, 12).join(' ')}`)
        const next = sorted[i + 1]?.first ?? shown.length
        const glyphs = part.from === 0 ? piece.glyphs : piece.glyphs.map((g) => ({ ...g, from: g.from + part.from }))
        items.push({
          from: first + part.from,
          to: next + part.from,
          run,
          face: piece.face,
          size,
          level: part.level,
          glyphs,
        })
        for (const g of glyphs) widths[g.from] = (widths[g.from] ?? 0) + g.advance * size
        if (run.spacing !== undefined && run.spacing !== 0)
          for (const at of new Set(glyphs.map((g) => g.from))) widths[at] = (widths[at] ?? 0) + run.spacing * scale
      })
    }
    start += run.text.length
  }
  return { text, items, widths, notExact: [...notExact] }
}
interface Part {
  readonly from: number
  readonly to: number
  readonly level: number
  readonly blank: boolean
  readonly small: boolean
}

function partsOf(run: TextRun, start: number, levels: Uint8Array | undefined): readonly Part[] {
  const { text } = run
  if (levels === undefined && run.caps !== 'small' && !/[\t\n\v\r\u00ad]/.test(text))
    return text === '' ? [] : [{ from: start, to: start + text.length, level: 0, blank: false, small: false }]
  const out: Part[] = []
  const kind = (i: number): Omit<Part, 'from' | 'to'> => {
    const c = text.charAt(i)
    return {
      level: levels?.[start + i] ?? 0,
      blank: c === '\t' || c === '\n' || c === '\v' || c === '\r' || c === '\u00ad',
      small: run.caps === 'small' && upper(c) !== c,
    }
  }
  for (let i = 0; i < text.length; ) {
    const here = kind(i)
    let end = i + 1
    while (!here.blank && end < text.length) {
      const next = kind(end)
      if (next.blank || next.level !== here.level || next.small !== here.small) break
      end++
    }
    out.push({ from: start + i, to: start + end, ...here })
    i = end
  }
  return out
}
