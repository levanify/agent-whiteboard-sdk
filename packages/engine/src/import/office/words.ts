import { ifReads } from '../../kernel/define/read-as.ts'
import { webLink } from '../../model/link.ts'
import type { WrittenRun } from '../../model/run.ts'
import { joinedRuns, wordsOf } from '../../model/run.ts'
import type { fontNames, Style } from '../../model/style.ts'
import type { Notes } from '../notes.ts'

type FontName = (typeof fontNames)[number]
export interface Look {
  readonly size: number
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly colour: string
  readonly font: FontName
  readonly link?: string | undefined
}
export interface Piece extends Look {
  readonly text: string
}
export interface Paragraph {
  readonly pieces: readonly Piece[]
  readonly align: 'left' | 'center' | 'right'
  readonly list?: 'bullets' | 'numbers' | undefined
  /** How far in a point of a list is, from 0. */
  readonly level: number
}
const mostLetters = 32_767

const likeness: readonly (readonly [RegExp, FontName])[] = [
  [/^(?:arial|helvetica|liberation sans)$/i, 'Arial'],
  [/^(?:calibri|carlito|aptos.*)$/i, 'Calibri'],
  [/^(?:cambria|caladea)$/i, 'Cambria'],
  [/^(?:times new roman|times|liberation serif)$/i, 'Times New Roman'],
  [/^(?:courier new|courier|liberation mono)$/i, 'Courier New'],
  [/^(?:dejavu sans|verdana)$/i, 'DejaVu Sans'],
]
const even = /mono|consol|courier|code|menlo/i,
  serif = /serif|georgia|garamond|times|book|palatino|roman|didot|baskerville|playfair|merriweather/i
export function fontLike(said: string | undefined, notes: Notes): FontName {
  if (said === undefined || said === '') return 'Arial'
  const known = likeness.find(([shape]) => shape.test(said))?.[1]
  if (known !== undefined) return known
  notes.add(`The font ${said.slice(0, 60)} became a similar one`)
  return even.test(said) ? 'Courier New' : serif.test(said) && !/sans/i.test(said) ? 'Times New Roman' : 'Arial'
}
/** An address that people can open, or nothing. The file is never asked for it. */
export function linkTo(address: string | undefined, notes: Notes): string | undefined {
  if (address === undefined) return undefined
  const link = ifReads(webLink, address.trim())
  if (link === undefined) notes.add('A link that is not a web or mail address')
  return link
}

/** What most of the letters have. */
function usual<Value>(pieces: readonly Piece[], of: (piece: Piece) => Value): Value | undefined {
  const counts = new Map<Value, number>()
  for (const piece of pieces) counts.set(of(piece), (counts.get(of(piece)) ?? 0) + piece.text.trim().length)
  let best: Value | undefined,
    most = -1
  for (const [value, count] of counts)
    if (count > most) {
      best = value
      most = count
    }
  return best
}
const isBlank = ({ pieces }: Paragraph): boolean => pieces.every(({ text }) => text.trim() === '')
type Words = Pick<Style, 'bold' | 'italic'> &
  Partial<Pick<Style, 'underline' | 'strike' | 'font' | 'align' | 'list'>> & {
    readonly size: number
    readonly colour: string
  }

/**
 * A label with the look that most of it has, and the parts that look different. A frame has one size, one font, one
 * side and one kind of list, so the notes say where a text had more.
 */
export function labelFrom(paragraphs: readonly Paragraph[], notes: Notes) {
  const shown = paragraphs.filter((one) => !isBlank(one)),
    all = shown.flatMap(({ pieces }) => pieces),
    first = shown[0]
  if (first === undefined) return undefined
  const size = usual(all, (piece) => piece.size) ?? 18,
    font = usual(all, (piece) => piece.font) ?? 'Arial',
    colour =
      usual(
        all.filter(({ link }) => link === undefined),
        (piece) => piece.colour,
      ) ??
      all[0]?.colour ??
      '#192738'
  const has = (name: 'bold' | 'italic' | 'underline' | 'strike') => usual(all, (piece) => piece[name]) ?? false
  const base = { bold: has('bold'), italic: has('italic'), underline: has('underline'), strike: has('strike') }
  if (all.some((piece) => Math.abs(piece.size - size) > 0.5 && piece.text.trim() !== ''))
    notes.add('Letters of different sizes in one text became one size')
  if (all.some((piece) => piece.font !== font && piece.text.trim() !== ''))
    notes.add('Different fonts in one text became one font')
  const align = shown.every((one) => one.align === first.align) ? first.align : undefined
  if (align === undefined) notes.add('Paragraphs on different sides in one text went to one side')
  const list = shown.every((one) => one.list === first.list && one.level === 0) ? first.list : undefined

  const runs: WrittenRun[] = [],
    numbers: number[] = []
  for (const [index, paragraph] of paragraphs.entries()) {
    if (index > 0) runs.push({ text: '\n' })
    if (paragraph.list === undefined) numbers.length = 0
    else if (list === undefined && !isBlank(paragraph)) {
      numbers.length = Math.min(numbers.length, paragraph.level + 1)
      const number = (numbers[paragraph.level] ?? 0) + 1
      numbers[paragraph.level] = number
      const mark = paragraph.list === 'numbers' ? `${number}.` : '\u2022'
      runs.push({ text: `${'\u00a0\u00a0\u00a0'.repeat(paragraph.level)}${mark} ` })
    }
    for (const { text, link, ...piece } of paragraph.pieces)
      runs.push({
        text: text.toWellFormed().replaceAll(/[\r\v\f]/g, '\n'),
        ...(piece.bold === base.bold ? {} : { bold: piece.bold }),
        ...(piece.italic === base.italic ? {} : { italic: piece.italic }),
        ...(piece.strike === base.strike ? {} : { strike: piece.strike }),
        ...(link === undefined
          ? {
              ...(piece.colour === colour ? {} : { colour: piece.colour }),
              ...(piece.underline === base.underline ? {} : { underline: piece.underline }),
            }
          : { link }),
      })
  }
  const label = wordsOf(runs),
    parts = joinedRuns(runs)
  const words: Words = {
    size: Math.min(1_000, Math.max(1, Math.round(size * 100) / 100)),
    bold: base.bold,
    italic: base.italic,
    ...(base.underline ? { underline: true } : {}),
    ...(base.strike ? { strike: true } : {}),
    ...(font === 'Arial' ? {} : { font }),
    colour,
    align: align ?? first.align,
    ...(list === undefined ? {} : { list }),
  }
  const isLong = label.length > mostLetters
  if (isLong) notes.add(`A text is cut after ${mostLetters} letters`)
  const isPlain = parts.every((run) => Object.keys(run).length === 1)
  return {
    label: label.slice(0, mostLetters).toWellFormed(),
    ...(isPlain || isLong || parts.length > 5_000 ? {} : { runs: parts }),
    words,
  }
}
export type Label = NonNullable<ReturnType<typeof labelFrom>>
