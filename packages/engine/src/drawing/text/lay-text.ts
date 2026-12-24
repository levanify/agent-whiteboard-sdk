import type { FontBook } from '../fonts/font-book.ts'
import type { Frame, Instruction, Matrix } from '../model/drawing.ts'
import { drawLine } from './draw-line.ts'
import {
  fullSize,
  type LaidLine,
  type LaidParagraph,
  noLimit,
  ParagraphCache,
  type TextScale,
} from './lay-paragraph.ts'
import type { Paragraph } from './paragraph.ts'

export interface TextBox {
  readonly frame: Frame
  readonly wrap: boolean
  readonly anchor: 'top' | 'middle' | 'bottom'
  readonly centred?: boolean | undefined
  readonly turn?: 0 | 90 | 270 | undefined
  readonly columns?: { readonly count: number; readonly gap: number } | undefined
  readonly scale?: TextScale | undefined
}
export interface PlacedLine {
  readonly paragraph: number
  readonly line: LaidLine
  readonly laid: LaidParagraph
  readonly left: number
  readonly top: number
  readonly column: number
}
export interface TextLayout {
  readonly baseline?: (x: number) => number
  readonly lines: readonly PlacedLine[]
  readonly width: number
  readonly height: number
  readonly overflow: number
  readonly matrix: Matrix | undefined
  readonly notExact: readonly string[]
}

export function layoutText(
  paragraphs: readonly Paragraph[],
  box: TextBox,
  fonts: FontBook | ParagraphCache,
): TextLayout {
  const cache = fonts instanceof ParagraphCache ? fonts : new ParagraphCache(fonts),
    { frame } = box,
    turned = box.turn === 90 || box.turn === 270
  const width = turned ? frame.height : frame.width,
    height = turned ? frame.width : frame.height,
    count = Math.max(1, box.columns?.count ?? 1),
    gap = count > 1 ? (box.columns?.gap ?? 0) : 0
  const columnWidth = (width - gap * (count - 1)) / count,
    scale = box.scale ?? fullSize
  let laid = paragraphs.map((p) => cache.lay(p, box.wrap ? columnWidth : noLimit, scale))
  const widest = laid.reduce(
    (most, p) => p.lines.reduce((m, l) => Math.max(m, l.start + l.width + p.paragraph.right), most),
    0,
  )
  if (!box.wrap) laid = paragraphs.map((p) => cache.lay(p, widest, scale))
  const lines: PlacedLine[] = []
  let y = 0,
    column = 0,
    tallest = 0
  laid.forEach((p, index) => {
    if (index > 0)
      y += (p.paragraph.before + (laid[index - 1]?.paragraph.after ?? 0)) * (1 - scale.spacing) * scale.font
    for (const line of p.lines) {
      if (count > 1 && column < count - 1 && y > 0 && y + line.height > height + 0.01) {
        column++
        y = 0
      }
      lines.push({ paragraph: index, line, laid: p, left: column * (columnWidth + gap), top: y, column })
      y += line.height
      tallest = Math.max(tallest, y)
    }
  })
  const textWidth = box.wrap ? columnWidth : widest,
    across = box.wrap
      ? box.centred === true
        ? (columnWidth - widest) / 2
        : 0
      : box.centred === true
        ? (width - widest) / 2
        : free(paragraphs[0], width - widest)
  const down = box.anchor === 'top' ? 0 : box.anchor === 'middle' ? (height - tallest) / 2 : height - tallest
  const x = turned ? 0 : frame.x,
    top = turned ? 0 : frame.y
  return {
    lines: lines.map((l) => ({ ...l, left: l.left + x + across, top: l.top + top + down })),
    width: textWidth,
    height: tallest,
    overflow: Math.max(0, tallest - height),
    matrix:
      box.turn === 90
        ? [0, 1, -1, 0, frame.x + frame.width, frame.y]
        : box.turn === 270
          ? [0, -1, 1, 0, frame.x, frame.y + frame.height]
          : undefined,
    notExact: [...new Set(laid.flatMap((p) => p.shaped.notExact))],
  }
}
const free = (first: Paragraph | undefined, room: number): number =>
  first?.align === 'center' ? room / 2 : first?.align === 'right' ? room : 0

export function drawText(layout: TextLayout): readonly Instruction[] {
  const out = layout.lines.flatMap(({ laid, line, left, top }) => drawLine(laid, line, left, top))
  return layout.matrix === undefined ? out : [{ kind: 'group', matrix: layout.matrix, inside: out }]
}

const steps: readonly TextScale[] = [
  fullSize,
  { font: 1, spacing: 0.1 },
  { font: 0.925, spacing: 0.1 },
  { font: 0.925, spacing: 0.2 },
  { font: 0.85, spacing: 0.2 },
  { font: 0.775, spacing: 0.2 },
  { font: 0.7, spacing: 0.2 },
  { font: 0.625, spacing: 0.2 },
  { font: 0.55, spacing: 0.2 },
  { font: 0.475, spacing: 0.2 },
  { font: 0.4, spacing: 0.2 },
  { font: 0.325, spacing: 0.2 },
  { font: 0.25, spacing: 0.2 },
]
export function scaleToFit(paragraphs: readonly Paragraph[], box: TextBox, fonts: FontBook): TextScale {
  let last: TextScale = fullSize
  for (const scale of steps) {
    last = scale
    if (layoutText(paragraphs, { ...box, scale }, fonts).overflow < 0.01) break
  }
  return last
}
