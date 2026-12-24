import type { Mark } from './mark.ts'
import { widthOf } from './measure.ts'
import type { Palette, pensOf } from './palette.ts'

/** Something in a chart to point at, and what it stands for. */
export interface Spot {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly says: string
}
export interface Drawn {
  readonly marks: readonly Mark[]
  readonly spots: readonly Spot[]
}
export interface Series {
  readonly colour: string
  readonly name: string
  readonly values: readonly (number | undefined)[]
  /** Drawn as a line on the axis at the right, over columns. */
  readonly isLine: boolean
}
export interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
export type Pen = { readonly marks: Mark[]; readonly spots: Spot[]; readonly look: Palette } & ReturnType<typeof pensOf>

export const seriesAt = ({ series, accent }: Palette, index: number): string => series[index % series.length] ?? accent
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
export const swatch = (x: number, y: number, fill: string): Mark => ({
  tag: 'rect',
  at: { x, y, width: 10, height: 10, rx: 2, fill },
})
/** A different shape for each series, so that points differ by more than their colour. */
export function point(x: number, y: number, index: number, fill: string, stroke: string, size = 4.5): Mark {
  const at = { fill, stroke, 'stroke-width': 1.5 }
  if (index % 4 === 0) return { tag: 'circle', at: { cx: x, cy: y, r: size, ...at } }
  const corners = [
    [],
    [`${x - size} ${y - size}`, `${x + size} ${y - size}`, `${x + size} ${y + size}`, `${x - size} ${y + size}`],
    [`${x} ${y - size * 1.4}`, `${x + size * 1.4} ${y}`, `${x} ${y + size * 1.4}`, `${x - size * 1.4} ${y}`],
    [`${x} ${y - size * 1.3}`, `${x + size * 1.3} ${y + size}`, `${x - size * 1.3} ${y + size}`],
  ][index % 4]
  return { tag: 'path', at: { d: `M${corners?.join('L')}Z`, ...at } }
}

/** Numbers beside the marks of a chart. One that would lie on another is left out: the reader can point at the mark. */
export class Numbers {
  readonly #pen: Pen
  readonly #box: Box
  readonly #taken: Box[] = []
  constructor(pen: Pen, box: Box) {
    this.#pen = pen
    this.#box = box
  }
  write(
    x: number,
    y: number,
    says: string,
    anchor: 'start' | 'middle' | 'end' = 'middle',
    fill?: string,
    isOver = false,
  ): void {
    const wide = widthOf(says, 11),
      left = anchor === 'start' ? x : anchor === 'end' ? x - wide : x - wide / 2,
      place = { left: left - 1, right: left + wide + 1, top: y - 9, bottom: y + 2 }
    const { left: least, right: most, top, bottom } = this.#box
    if (place.left < least - 4 || place.right > most + 4 || place.top < top - 20 || place.bottom > bottom + 2) return
    if (
      this.#taken.some(
        (one) => one.left < place.right && one.right > place.left && one.top < place.bottom && one.bottom > place.top,
      )
    )
      return
    this.#taken.push(place)
    // Over bars of any colour it needs a ground of its own.
    if (isOver)
      this.#pen.marks.push({
        tag: 'rect',
        at: {
          x: left - 2,
          y: y - 10,
          width: wide + 4,
          height: 13,
          rx: 2,
          fill: this.#pen.look.base,
          'fill-opacity': 0.85,
        },
      })
    this.#pen.marks.push(
      this.#pen.text(x, y, says, {
        'font-size': 11,
        ...(anchor === 'start' ? {} : { 'text-anchor': anchor }),
        ...(fill === undefined ? {} : { fill }),
      }),
    )
  }
}
