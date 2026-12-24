import { z } from 'zod'
import type { FontBook } from '../drawing/fonts/font-book.ts'
import { layoutText } from '../drawing/text/lay-text.ts'
import { plainParagraph } from '../drawing/text/paragraph.ts'
import { record } from '../kernel/define/ids.ts'

export const crop = record({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
}).refine(
  (box) =>
    Number.isFinite(box.x + box.width) &&
    Number.isFinite(box.y + box.height) &&
    box.x + box.width > box.x &&
    box.y + box.height > box.y,
)
export const plain = Object.freeze({
  preset: 'rect',
  fill: '#ffffff',
  colour: '#192738',
  bold: false,
  italic: false,
  size: 14,
})
type Box = z.output<typeof crop>

export function labelLayout(
  text: string,
  font: { readonly family: string; readonly bold: boolean; readonly italic: boolean },
  colour: string,
  size: number,
  frame: Box,
  fonts: FontBook,
) {
  const paragraphs = text
    .split(/\r\n?|\n/)
    .map((line) => plainParagraph([{ font, colour, size, text: line }], { align: 'center' }))
  return layoutText(paragraphs, { frame, wrap: true, anchor: 'middle' }, fonts)
}
