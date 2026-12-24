import {
  at,
  attribute,
  child,
  childrenOf,
  type Element,
  elementsOf,
  flagAt,
  numberAt,
  textOf,
} from '../../xml/element.ts'
import type { Notes } from '../notes.ts'
import { colourIn, type Palette } from './colours.ts'
import type { Relations } from './package.ts'
import { fontLike, linkTo, type Paragraph, type Piece } from './words.ts'

export interface TextSource {
  readonly palette: Palette
  readonly fonts: Readonly<Record<'major' | 'minor', string>>
  readonly relations: Relations
  /** The colour that the theme gives to text on this shape. */
  readonly colour: string | undefined
  /** Where the look of each level comes from, nearest first. */
  readonly levels: readonly (Element | undefined)[]
}
const pixels = (hundredths: number): number => (hundredths / 100) * (96 / 72)

/** The paragraphs of a text in a slide, each piece with all of its look. */
export function paragraphsIn(body: Element | undefined, source: TextSource, notes: Notes): readonly Paragraph[] {
  const fit = at(body, 'a:bodyPr', 'a:normAutofit'),
    shrunk = (numberAt(fit, 'fontScale') ?? 100_000) / 100_000,
    own = child(body, 'a:lstStyle')
  return childrenOf(body, 'a:p').map((paragraph) => {
    const about = child(paragraph, 'a:pPr'),
      level = Math.min(8, Math.max(0, numberAt(about, 'lvl') ?? 0)),
      looks = [own, ...source.levels].flatMap((list) => {
        const one = child(list, `a:lvl${level + 1}pPr`) ?? child(list, 'a:defPPr')
        return one === undefined ? [] : [one]
      })
    const abouts = about === undefined ? looks : [about, ...looks],
      letters = abouts.map((one) => child(one, 'a:defRPr'))
    const pieceOf = (run: Element | undefined, text: string): Piece => {
      const from = [run, ...letters]
      const first = <Value>(read: (one: Element) => Value | undefined): Value | undefined => {
        for (const one of from) {
          const value = one && read(one)
          if (value !== undefined) return value
        }
        return undefined
      }
      const said = first((one) => attribute(child(one, 'a:latin'), 'typeface')) ?? '+mn-lt',
        family = said.startsWith('+mj') ? source.fonts.major : said.startsWith('+mn') ? source.fonts.minor : said
      const link = child(run, 'a:hlinkClick'),
        target = source.relations.get(attribute(link, 'r:id') ?? '')
      const line = first((one) => attribute(one, 'u')),
        strike = first((one) => attribute(one, 'strike')),
        cased = first((one) => attribute(one, 'cap'))
      if ((first((one) => numberAt(one, 'baseline')) ?? 0) !== 0) notes.add('Raised or lowered letters are on the line')
      return {
        text: cased === 'all' ? text.toUpperCase() : text,
        size: pixels((first((one) => numberAt(one, 'sz')) ?? 1_800) * shrunk),
        bold: first((one) => flagAt(one, 'b')) ?? false,
        italic: first((one) => flagAt(one, 'i')) ?? false,
        underline: line !== undefined && line !== 'none',
        strike: strike !== undefined && strike !== 'noStrike',
        colour:
          colourIn(child(run, 'a:solidFill'), source.palette)?.hex ??
          source.colour ??
          first((one) => colourIn(child(one, 'a:solidFill'), source.palette))?.hex ??
          source.palette.theme.get(source.palette.means.tx1 ?? 'dk1') ??
          '#000000',
        font: fontLike(family, notes),
        ...(target?.isOutside === true ? { link: linkTo(target.target, notes) } : {}),
      }
    }
    if (link(paragraph)) notes.add('A link to another slide does nothing')
    const pieces = elementsOf(paragraph).flatMap((one) => {
      if (one.name === 'a:br') return [pieceOf(child(one, 'a:rPr'), '\n')]
      if (one.name !== 'a:r' && one.name !== 'a:fld') return []
      return [pieceOf(child(one, 'a:rPr'), textOf(child(one, 'a:t')))]
    })
    const mark = abouts
      .flatMap(elementsOf)
      .find(
        ({ name }) => name === 'a:buNone' || name === 'a:buChar' || name === 'a:buAutoNum' || name === 'a:buBlip',
      )?.name
    const side = abouts.map((one) => attribute(one, 'algn')).find((one) => one !== undefined)
    return {
      pieces,
      level,
      align: side === 'ctr' ? 'center' : side === 'r' ? 'right' : 'left',
      ...(mark === undefined || mark === 'a:buNone' ? {} : { list: mark === 'a:buAutoNum' ? 'numbers' : 'bullets' }),
    }
  })
}
const link = (paragraph: Element): boolean =>
  childrenOf(paragraph, 'a:r').some((run) => /slide/.test(attribute(at(run, 'a:rPr', 'a:hlinkClick'), 'action') ?? ''))

/** Where the text stands in its shape, and how much room there is around it. */
export function textPlace(bodies: readonly (Element | undefined)[], notes: Notes) {
  const abouts = bodies.map((body) => child(body, 'a:bodyPr')),
    first = <Value>(read: (one: Element | undefined) => Value | undefined): Value | undefined =>
      abouts.map(read).find((value) => value !== undefined)
  const anchor = first((one) => attribute(one, 'anchor')),
    upright = first((one) => attribute(one, 'vert')),
    room = (name: string, usual: number) => (first((one) => numberAt(one, name)) ?? usual) / 9_525
  if (upright !== undefined && upright !== 'horz') notes.add('Text that runs up or down runs across')
  if ((first((one) => numberAt(one, 'numCol')) ?? 1) > 1) notes.add('Text in columns is in one column')
  return {
    vertical: anchor === 'ctr' ? ('middle' as const) : anchor === 'b' ? ('bottom' as const) : ('top' as const),
    left: room('lIns', 91_440),
    top: room('tIns', 45_720),
    right: room('rIns', 91_440),
    bottom: room('bIns', 45_720),
    isOneLine: first((one) => attribute(one, 'wrap')) === 'none',
  }
}
