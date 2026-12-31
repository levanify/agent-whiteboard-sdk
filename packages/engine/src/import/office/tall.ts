import type { FontBook } from '../../drawing/fonts/font-book.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { labelLayout } from '../../layout/label.ts'
import type { Frame } from '../../model/frame.ts'
import { type Style, style } from '../../model/style.ts'
import type { Draft } from './pictures.ts'

/** How high a text is at a width. */
export type Tall = (text: Pick<Draft, 'label' | 'runs' | 'style'>, width: number) => number
export const tallWith =
  (fonts: FontBook): Tall =>
  ({ label, runs, style: look }, width) => {
    const known: Style = mustBe(style, look),
      item = { label, style: known, width, height: 100, ...(runs === undefined ? {} : { runs: runs as Frame['runs'] }) }
    return Math.ceil(labelLayout(item as Parameters<typeof labelLayout>[0], fonts).layout.height)
  }
