import type { Frame } from '../model/frame.ts'
import type { Mark } from './mark.ts'
import { fitted } from './measure.ts'
import { paletteOf, pensOf } from './palette.ts'
import type { Fault, Typeset } from './typeset.ts'

const { text } = pensOf(paletteOf())
let typeset: ((source: string) => Typeset | Fault) | undefined
let loading: Promise<void> | undefined
/** Gets the typesetter, which is large, so only a program that shows a formula asks for it. */
export function loadFormulas(): Promise<void> {
  loading ??= import('./typeset.ts').then(
    (module) => {
      typeset = module.typeset
    },
    (error: unknown) => {
      // The next one may try again.
      loading = undefined
      throw error
    },
  )
  return loading
}
export const areFormulasLoaded = (): boolean => typeset !== undefined
/** Before frames are drawn for a file, so that their formulas are in it. */
export const formulasOf = async (frames: Iterable<Pick<Frame, 'formula'>>): Promise<void> => {
  for (const { formula } of frames) if (formula !== undefined) return loadFormulas()
}

/** What is wrong with a formula. Nothing if it is fine, or if the typesetter is not there to say. */
export function formulaProblem(source: string): string | undefined {
  const set = typeset?.(source)
  return set !== undefined && 'problem' in set ? set.problem : undefined
}
const edge = 8
/** The size of a frame around a formula. */
export function formulaSize(source: string, size: number): { readonly width: number; readonly height: number } {
  const set = typeset?.(source),
    { width, height } =
      set === undefined || 'problem' in set ? { width: Math.min(24, 2 + source.length / 2), height: 2 } : set
  return { width: Math.ceil(width * size) + 2 * edge, height: Math.ceil(height * size) + 2 * edge }
}

interface Shown {
  readonly style?:
    | {
        readonly colour: string
        readonly size: number
        readonly align?: 'left' | 'center' | 'right' | undefined
        readonly verticalAlign?: 'top' | 'middle' | 'bottom' | undefined
      }
    | undefined
  readonly formula?: string | undefined
  readonly width: number
  readonly height: number
}
const share = { left: 0, center: 0.5, right: 1, top: 0, middle: 0.5, bottom: 1 } as const
const short = (n: number): number => Math.round(n * 1000) / 1000
/** A formula in the middle of its frame, smaller if it has no room. One that is wrong shows what somebody wrote, and why. */
export function formulaMarks({ formula = '', style, width, height }: Shown): readonly Mark[] {
  const set = typeset?.(formula),
    colour = style?.colour ?? '#192738',
    room = { width: width - 2 * Math.min(edge, width / 8), height: height - 2 * Math.min(edge, height / 8) }
  if (set === undefined || 'problem' in set) {
    const size = Math.min(14, room.height / 3),
      line = (says: string, y: number, fill: string, family: string): Mark =>
        text(width / 2, y, fitted(says.replace(/\s+/g, ' '), room.width * 0.9, size), {
          'text-anchor': 'middle',
          'font-size': size,
          'font-family': family,
          fill,
        })
    const source = line(formula, height / 2 + (set === undefined ? size * 0.35 : -size * 0.3), colour, 'Courier New')
    return set === undefined ? [source] : [source, line(set.problem, height / 2 + size, '#b42318', 'Arial')]
  }
  const size = Math.min(style?.size ?? 14, room.width / set.width, room.height / set.height),
    left = (width - room.width) / 2 + (room.width - set.width * size) * share[style?.align ?? 'center'],
    top = (height - room.height) / 2 + (room.height - set.height * size) * share[style?.verticalAlign ?? 'middle']
  return set.pieces.map((piece): Mark => {
    if ('text' in piece)
      return text(short(left + piece.x * size), short(top + piece.y * size), piece.text, {
        'font-size': short(piece.size * size),
        'font-family': 'Liberation Serif, Times New Roman, serif',
        ...(piece.italic ? { 'font-style': 'italic' } : {}),
        fill: colour,
      })
    const d = piece.steps.map(
      ([letter, ...at]) => letter + at.map((n, i) => short((i % 2 === 0 ? left : top) + n * size)).join(' '),
    )
    return { tag: 'path', at: { d: d.join(''), fill: colour } }
  })
}
