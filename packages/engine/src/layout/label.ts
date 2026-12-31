import { Schema } from 'effect'
import type { FontBook } from '../drawing/fonts/font-book.ts'
import { type PlacedItem, placeItems } from '../drawing/text/lay-paragraph.ts'
import { layoutText } from '../drawing/text/lay-text.ts'
import { plainParagraph, type TextRun } from '../drawing/text/paragraph.ts'
import { record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import type { Frame } from '../model/frame.ts'
import type { WrittenRun } from '../model/run.ts'
import { shapeIn, titleHeight } from '../model/shape.ts'
import { borderOf, firstStyle, type Style, style } from '../model/style.ts'
import { laneHead } from '../model/swimlanes.ts'
import { colouredCode, withoutTabs } from './code.ts'
import { contentMarks } from './content.ts'
import { boxWithTags, extraMarks } from './extras.ts'
import { isDark } from './ink.ts'
import { roomForWords } from './long-words.ts'
import type { Mark } from './mark.ts'
import { cssFont } from './palette.ts'

export const crop = record({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
}).check(
  Schema.makeFilter(
    (box) =>
      Number.isFinite(box.x + box.width) &&
      Number.isFinite(box.y + box.height) &&
      box.x + box.width > box.x &&
      box.y + box.height > box.y,
  ),
)
type Labelled = Pick<
  Frame,
  | 'label'
  | 'style'
  | 'entity'
  | 'matrix'
  | 'calendar'
  | 'chart'
  | 'card'
  | 'kanban'
  | 'lane'
  | 'formula'
  | 'artwork'
  | 'runs'
  | 'tags'
  | 'reactions'
> & { readonly width: number; readonly height: number }

/** A frame that nobody has styled. */
export const plain: Style = mustBe(style, firstStyle('rect'))

function labelBox({ style, entity, lane, ...item }: Labelled) {
  const look = style ?? plain,
    above = titleHeight({ style }),
    { width, height } = lane === undefined ? item : laneHead({ ...item, lane })
  if (above > 0) return { x: 0, y: -above, width, height: above - 4 }
  const { text } = shapeIn(look, width, entity === 'sequence' ? Math.min(40, height) : height, borderOf(look)?.width)
  const pad = look.preset === 'text' ? 0 : Math.min(8, text.width * 0.06, text.height * 0.06)
  return { x: text.x + pad, y: text.y + pad, width: text.width - 2 * pad, height: text.height - 2 * pad }
}

/** The text box of a label, if a frame shows its label inside. */
function insideBox(item: Labelled) {
  const isShown = contentMarks(item) === undefined && item.artwork === undefined
  return isShown && titleHeight(item) === 0 && item.entity !== 'sequence' ? labelBox(item) : undefined
}
/** The tags and the reactions of a frame, for the screen and for every export. A card shows its tags itself. */
export const frameExtras = ({ tags, ...item }: Labelled, fonts: FontBook): readonly Mark[] => {
  const marked = tags === undefined || item.card !== undefined ? item : { ...item, tags }
  return extraMarks(marked, insideBox(marked), fonts)
}

/** A part of a label with all of its look, its own or that of the frame. */
export interface Part {
  readonly text: string
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly colour: string
  readonly link: string | undefined
}
/** A label line by line, for the screen and for every export. An empty line has no parts. */
export function labelParts(item: Labelled): readonly (readonly Part[])[] {
  const look = item.style ?? plain,
    { label, runs = [{ text: label }] } = item
  const written: readonly WrittenRun[] =
    look.preset === 'code' ? withoutTabs(item.runs ?? colouredCode(label, look.language, look.fill)) : runs
  const lines: Part[][] = [[]],
    linkColour = isDark(look.fill) ? '#a9c8ff' : '#1f5eff'
  for (const { text, link, ...run } of written) {
    const part = {
      bold: run.bold ?? look.bold,
      italic: run.italic ?? look.italic,
      underline: run.underline ?? (link !== undefined || look.underline === true),
      strike: run.strike ?? look.strike ?? false,
      colour: run.colour ?? (link === undefined ? look.colour : linkColour),
      link,
    }
    for (const [i, says] of text.split(/\r\n?|\n/).entries()) {
      if (i > 0) lines.push([])
      if (says !== '') lines.at(-1)?.push({ ...part, text: says })
    }
  }
  return lines
}
/** SVG draws several spaces as one, and none at the ends. */
const keptSpaces = (text: string): string => text.replace(/^ | $|(?<= ) /g, '\u00a0')
/** A piece is drawn as text that runs to the right. In one that runs to the left, the signs at an end are at its other side. */
const turnedEnds = (text: string): string => {
  const [, start = '', words = '', end = ''] = /^([\s.,:;!?–—-]*)(.*?)([\s.,:;!?–—-]*)$/su.exec(text) ?? []
  return [...end].reverse().join('') + words + [...start].reverse().join('')
}

/** A part of a label that leads somewhere, in the measures of its frame. */
export interface LabelLink {
  readonly link: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
interface Drawn {
  readonly marks: readonly Mark[]
  readonly links: readonly LabelLink[]
  readonly notExact: readonly string[]
}
/** How far the text of a list is from its left side. */
const indentOf = ({ list, size }: Style, lines: number): number =>
  size * (list === 'numbers' ? 1 + 0.56 * String(lines).length : 1.2)
/** The box that a label has to stay in, and how it stands there. The size is smaller where a long word needs that. */
export function labelPlace(item: Labelled, fonts: FontBook) {
  const asked = item.style ?? plain,
    isTitle = asked.preset === 'section',
    isCode = asked.preset === 'code',
    isListed = asked.list !== undefined && !isTitle && !isCode,
    whole = boxWithTags(item, insideBox(item), fonts).label ?? labelBox(item),
    // The language stands above the code.
    head = isCode && asked.language !== undefined ? asked.size * 1.2 : 0,
    family = asked.font ?? (isCode ? 'Courier New' : 'Arial')
  const lines = isTitle || isCode || item.label === '' ? [] : labelParts(item)
  const { wider, size } = roomForWords(
    lines,
    {
      width: whole.width - (isListed ? indentOf(asked, lines.length) : 0),
      edge: asked.preset === 'text' ? 0 : Math.min(8, whole.width * 0.06, whole.height * 0.06) * 0.8,
      size: asked.size,
    },
    (text, bold) => fonts.width(text, { family, bold, italic: asked.italic }),
  )
  const look = size === asked.size ? asked : { ...asked, size: size as Style['size'] }
  return {
    look,
    /** The size that somebody chose. */
    asked: asked.size,
    whole,
    head,
    frame: {
      x: whole.x - wider,
      y: whole.y + head,
      width: whole.width + 2 * wider,
      height: whole.height - head,
    },
    family,
    align: look.align ?? (isTitle || isCode ? 'left' : 'center'),
    vertical: isTitle ? 'top' : (look.verticalAlign ?? (isCode ? 'top' : 'middle')),
    isTitle,
    isCode,
    isListed,
  } as const
}
/** The label of a frame in lines. */
export function labelLayout(item: Labelled, fonts: FontBook) {
  const place = labelPlace(item, fonts),
    { look, frame, family, align, vertical, isListed } = place,
    { colour, size, bold, italic, list } = look
  const font = { family, bold, italic },
    lines = labelParts(item),
    looks = new Map<TextRun, Part>()
  const indent = indentOf(look, lines.length)
  let number = 0
  const paragraphs = lines.map((line) => {
    const texts = line.map((part) => {
      const run: TextRun = {
        font: { ...font, bold: part.bold, italic: part.italic },
        colour: part.colour,
        size,
        text: part.text,
      }
      looks.set(run, part)
      return run
    })
    if (texts.length === 0) texts.push({ font, colour, size, text: '' })
    if (!isListed) return plainParagraph(texts, { align })
    if (line.every(({ text }) => text.trim() === '')) return plainParagraph(texts, { left: indent })
    number++
    const bullet = { text: list === 'numbers' ? `${number}.` : '\u2022', font, size, colour }
    return plainParagraph(texts, { left: indent, first: -indent, bullet })
  })
  return { ...place, layout: layoutText(paragraphs, { frame, wrap: true, anchor: vertical }, fonts), font, looks }
}

/** The language of code, at the top right. */
export function languageMark(item: Labelled, fonts: FontBook): Mark | undefined {
  const { look, whole, head, family } = labelPlace(item, fonts),
    { size, colour, language } = look
  if (head === 0 || language === undefined) return undefined
  const at = { x: whole.x + whole.width, y: whole.y + size * 0.75, 'text-anchor': 'end', 'font-size': size * 0.8 }
  return {
    tag: 'text',
    at: { ...at, 'font-family': cssFont({ font: family }), fill: colour, opacity: 0.6 },
    text: language,
  }
}

/** The lines of a label, for the screen and for every export. */
export function labelMarks(item: Labelled, fonts: FontBook): Drawn {
  if (item.label === '') return { marks: [], links: [], notExact: [] }
  const { layout, frame, font, looks, look, align, isTitle, isListed, isCode } = labelLayout(item, fonts),
    { size } = look
  const share = align === 'left' ? 0 : align === 'center' ? 0.5 : 1
  // The items of a list start below each other, so the list is moved as one block.
  const widest = isListed ? Math.max(...layout.lines.map(({ line }) => line.start + line.width)) : frame.width,
    left = frame.x + (frame.width - widest) * share
  const css = cssFont({ font: font.family })
  const text = (run: TextRun, says: string, x: number, y: number, anchor = 'start'): Mark => {
    const { underline, strike, link } = { link: undefined, ...(looks.get(run) ?? look) }
    const decoration = [underline ? 'underline' : '', strike ? 'line-through' : ''].join(' ').trim()
    return {
      tag: 'text',
      at: {
        x,
        y,
        'text-anchor': anchor,
        'font-size': size,
        'font-family': css,
        'font-weight': run.font.bold ? 'bold' : 'normal',
        'font-style': run.font.italic ? 'italic' : 'normal',
        ...(decoration === '' ? {} : { 'text-decoration': decoration }),
        fill: run.colour,
      },
      text: says,
      ...(link === undefined ? {} : { link }),
    }
  }
  const shown = isTitle ? layout.lines.slice(0, 1) : layout.lines,
    links: LabelLink[] = []
  const marks = shown.flatMap(({ line, laid, top }) => {
    const y = top + line.baseline,
      says = laid.shaped.text.slice(line.from, line.to),
      ending = shown.length < layout.lines.length ? '\u2026' : '',
      point = line.from === 0 ? laid.bullet : undefined,
      [only] = laid.paragraph.runs
    const bullet = point === undefined ? [] : [text(point.run, point.run.text, left + point.x, y)]
    if (item.runs === undefined && !isCode && only !== undefined && !/^ | {2}/.test(says)) {
      if (isListed) return [...bullet, text(only, says, left + line.start, y)]
      return [
        text(
          only,
          ending === '' ? says : `${says.trimEnd()}${ending}`,
          frame.x + frame.width * share,
          y,
          share === 0 ? 'start' : share === 1 ? 'end' : 'middle',
        ),
      ]
    }
    const pieces: PlacedItem[] = []
    for (const piece of placeItems(laid, line)) {
      const last = pieces.at(-1)
      if (last?.item.run === piece.item.run && last.to === piece.from && last.level % 2 === 0 && piece.level % 2 === 0)
        pieces[pieces.length - 1] = { ...last, to: piece.to, width: last.width + piece.width }
      else pieces.push(piece)
    }
    return [
      ...bullet,
      ...pieces.map(({ item: { run }, level, from, to, x, width }, i) => {
        const at = (isListed ? left : frame.x) + x,
          { link } = looks.get(run) ?? {}
        if (link !== undefined) links.push({ link, x: at, y: top, width, height: line.height })
        const piece = laid.shaped.text.slice(from, to),
          words = keptSpaces(level % 2 === 0 ? piece : turnedEnds(piece))
        return text(run, i === pieces.length - 1 ? words + ending : words, at, y)
      }),
    ]
  })
  const language = languageMark(item, fonts)
  return { marks: language === undefined ? marks : [...marks, language], links, notExact: layout.notExact }
}
