import type { FontBook } from '../fonts/font-book.ts'
import { breakLines, type LineRange } from './break-lines.ts'
import { visualOrder } from './directions.ts'
import type { Paragraph, TextRun } from './paragraph.ts'
import { shapeParagraph, type ShapedItem, type ShapedText } from './shape-paragraph.ts'

export interface LineMetrics {
  readonly ascent: number
  readonly descent: number
  readonly height: number
  readonly baseline: number
}
export interface LaidLine extends LineRange, LineMetrics {
  readonly x: number
  readonly stretch: number
}
export interface LaidBullet {
  readonly run: TextRun
  readonly item: ShapedItem | undefined
  readonly x: number
}
export interface LaidParagraph {
  readonly paragraph: Paragraph
  readonly shaped: ShapedText
  readonly lines: readonly LaidLine[]
  readonly bullet: LaidBullet | undefined
  readonly scale: number
  readonly height: number
}
export interface TextScale {
  readonly font: number
  readonly spacing: number
}
export const fullSize = { font: 1, spacing: 0 } as const
export const noLimit = 1e7

export function layParagraph(
  paragraph: Paragraph,
  width: number,
  fonts: FontBook,
  scale: TextScale = fullSize,
): LaidParagraph {
  const shaped = shapeParagraph(paragraph, fonts, scale.font),
    bullet = layBullet(paragraph, fonts, scale.font)
  const bulletEnd =
    bullet === undefined
      ? undefined
      : bullet.x +
        (bullet.item?.glyphs.reduce((sum, g) => sum + g.advance, 0) ?? 0) * paragraphBulletSize(paragraph, scale.font)
  const textStart =
    bulletEnd === undefined
      ? paragraph.left + paragraph.first
      : paragraph.first < 0 && bulletEnd <= paragraph.left
        ? paragraph.left
        : bulletEnd + (paragraph.first < 0 ? 0 : 4)
  const ranges = breakLines(shaped, paragraph, width, textStart)
  let height = 0
  const lines = ranges.map((range): LaidLine => {
    const metrics = measureLine(paragraph, shaped, range, fonts, scale),
      spare = (width >= noLimit ? range.start + range.width : width) - paragraph.right - range.start - range.width,
      free = Math.max(0, spare)
    const align = paragraph.rightToLeft ? mirrored(paragraph.align) : paragraph.align
    const stretched =
        align === 'distributed' ||
        (align === 'justify' &&
          (!range.ended || (paragraph.justify?.alsoBeforeBreaks === true && range.to < shaped.text.length))),
      squeezed = align === 'justify' && spare < 0 && range.tabs.size === 0,
      stretch = stretched || squeezed ? (squeezed ? spare : free) / Math.max(1, gapsIn(shaped, range)) : 0
    const x =
      range.start +
      (align === 'right' || (align === 'justify' && paragraph.rightToLeft && !stretched)
        ? free
        : align === 'center'
          ? free / 2
          : 0)
    height += metrics.height
    return { ...range, ...metrics, x, stretch }
  })
  return { paragraph, shaped, lines, bullet, scale: scale.font, height }
}
const mirrored = (align: Paragraph['align']): Paragraph['align'] =>
  align === 'left' ? 'right' : align === 'right' ? 'left' : align
const paragraphBulletSize = (paragraph: Paragraph, scale: number): number => (paragraph.bullet?.size ?? 0) * scale

function layBullet(paragraph: Paragraph, fonts: FontBook, scale: number): LaidBullet | undefined {
  const { bullet } = paragraph
  if (bullet === undefined || bullet.text === '') return undefined
  const run: TextRun = { text: bullet.text, font: bullet.font, size: bullet.size * scale, colour: bullet.colour }
  const piece = fonts.shape(bullet.text, bullet.font)[0]
  return {
    run,
    x: paragraph.left + paragraph.first,
    item:
      piece === undefined
        ? undefined
        : { from: 0, to: bullet.text.length, run, face: piece.face, size: run.size, level: 0, glyphs: piece.glyphs },
  }
}
function measureLine(
  paragraph: Paragraph,
  shaped: ShapedText,
  range: LineRange,
  fonts: FontBook,
  scale: TextScale,
): LineMetrics {
  let ascent = 0,
    descent = 0,
    gap = 0
  const grow = (
    metrics: { readonly ascent: number; readonly descent: number; readonly gap: number },
    size: number,
    raise: number,
  ): void => {
    ascent = Math.max(ascent, metrics.ascent * size + raise)
    descent = Math.max(descent, metrics.descent * size - raise)
    gap = Math.max(gap, metrics.gap * size)
  }
  let box = 0
  for (const item of shaped.items)
    if (item.from < Math.max(range.to, range.from + 1) && item.to > range.from) {
      grow(item.face.metrics, item.size, (item.run.raise ?? 0) * item.run.size * scale.font)
      box = Math.max(box, item.run.box?.height ?? 0)
    }
  if (ascent === 0) {
    const last = shaped.items.at(-1)
    grow(
      last === undefined ? fonts.face(paragraph.empty.font).metrics : last.face.metrics,
      last?.size ?? paragraph.empty.size * scale.font,
      0,
    )
  }
  const words = ascent + descent + gap,
    { line } = paragraph
  ascent = Math.max(ascent, box)
  const natural = ascent + descent + gap
  const height =
    line.kind === 'percent'
      ? natural + words * (Math.max(0.1, line.value / 100 - scale.spacing) - 1)
      : line.kind === 'exactly'
        ? line.value * scale.font
        : Math.max(natural, line.value)
  const baseline = line.kind === 'exactly' ? height * 0.8 : height - natural + ascent
  return { ascent, descent, height, baseline }
}
const isGap = (shaped: ShapedText, at: number): boolean => {
  const code = shaped.text.charCodeAt(at)
  return code === 32 || (code >= 0x3000 && code <= 0x9fff)
}
export const stretchAt = (shaped: ShapedText, line: LaidLine, at: number): number =>
  line.stretch !== 0 && at < line.shownTo - 1 && isGap(shaped, at) ? line.stretch : 0
function gapsIn(shaped: ShapedText, range: LineRange): number {
  let count = 0
  for (let i = range.from; i < range.shownTo - 1; i++) if (isGap(shaped, i)) count++
  return count
}

export interface PlacedItem {
  readonly item: ShapedItem
  readonly from: number
  readonly to: number
  readonly x: number
  readonly width: number
  readonly level: number
}
export const advanceAt = (shaped: ShapedText, line: LaidLine, at: number): number =>
  line.tabs.get(at)?.width ??
  (shaped.widths[at] ?? 0) + stretchAt(shaped, line, at) + (at === line.to - 1 ? (line.hyphen ?? 0) : 0)

export function placeItems(laid: LaidParagraph, line: LaidLine): readonly PlacedItem[] {
  const { shaped } = laid,
    inside: Omit<PlacedItem, 'x'>[] = []
  for (const item of shaped.items) {
    if (item.to <= line.from || item.from >= line.to) continue
    const from = Math.max(item.from, line.from),
      to = Math.min(item.to, Math.max(line.shownTo, from))
    let width = 0
    for (let i = from; i < to; i++) width += advanceAt(shaped, line, i)
    if (to > from) inside.push({ item, from, to, width, level: item.level })
  }
  let x = line.x
  return visualOrder(inside).map((placed) => {
    const here = { ...placed, x }
    x += placed.width
    return here
  })
}
export class ParagraphCache {
  readonly #fonts: FontBook
  readonly #laid = new WeakMap<
    Paragraph,
    { readonly width: number; readonly scale: TextScale; readonly laid: LaidParagraph }
  >()
  constructor(fonts: FontBook) {
    this.#fonts = fonts
  }
  get fonts(): FontBook {
    return this.#fonts
  }
  readonly lay = (paragraph: Paragraph, width: number, scale: TextScale = fullSize): LaidParagraph => {
    const known = this.#laid.get(paragraph)
    if (
      known !== undefined &&
      known.width === width &&
      known.scale.font === scale.font &&
      known.scale.spacing === scale.spacing
    )
      return known.laid
    const laid = layParagraph(paragraph, width, this.#fonts, scale)
    this.#laid.set(paragraph, { width, scale, laid })
    return laid
  }
}
