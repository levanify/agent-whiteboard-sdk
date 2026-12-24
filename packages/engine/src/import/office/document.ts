import type { Block as Merged } from '../../model/merges.ts'
import { firstStyle } from '../../model/style.ts'
import {
  at,
  attribute,
  child,
  childrenOf,
  type Element,
  elementsOf,
  everyElement,
  numberAt,
  textOf,
} from '../../xml/element.ts'
import type { Notes } from '../notes.ts'
import { type Cell, tableFrom, writtenCell } from './cells.ts'
import { themeColours } from './colours.ts'
import type { OfficePackage, Relations } from './package.ts'
import type { Draft, WithPicture } from './pictures.ts'
import { perUnit } from './shape-looks.ts'
import type { Tall } from './tall.ts'
import { Unreadable } from './unreadable.ts'
import { fontLike, labelFrom, linkTo, type Paragraph, type Piece } from './words.ts'

const across = 640,
  tallest = 1_600,
  gap = 80,
  mostTogether = 3_000,
  mostBlocks = 5_000,
  /** Word measures in twentieths of a point. */
  perTwip = 96 / 1_440

type Block =
  | { readonly kind: 'text'; readonly heading: number; readonly paragraph: Paragraph }
  | { readonly kind: 'table'; readonly table: Element }
  | {
      readonly kind: 'picture'
      readonly width: number
      readonly height: number
      readonly shown: NonNullable<WithPicture['shown']>
    }

/** A property that is on by being there, unless it says otherwise. */
const isOn = (about: Element | undefined, name: string): boolean | undefined => {
  const one = child(about, name)
  return one === undefined ? undefined : !/^(?:0|false|off|none)$/.test(attribute(one, 'w:val') ?? '1')
}

class Styles {
  readonly #byId = new Map<string, Element>()
  readonly #usual: Element | undefined
  readonly #plain: string | undefined
  constructor(styles: Element | undefined) {
    this.#usual = child(styles, 'w:docDefaults')
    for (const one of childrenOf(styles, 'w:style')) this.#byId.set(attribute(one, 'w:styleId') ?? '', one)
    this.#plain = [...this.#byId].find(
      ([, one]) => attribute(one, 'w:type') === 'paragraph' && /^(?:1|true)$/.test(attribute(one, 'w:default') ?? ''),
    )?.[0]
  }
  /** A style and those that it goes back to, nearest first. */
  chain(id: string | undefined): readonly Element[] {
    const chain: Element[] = []
    for (let one = this.#byId.get(id ?? this.#plain ?? ''); one !== undefined && chain.length < 20; ) {
      chain.push(one)
      one = this.#byId.get(attribute(child(one, 'w:basedOn'), 'w:val') ?? '')
    }
    return chain
  }
  get letters(): Element | undefined {
    return at(this.#usual, 'w:rPrDefault', 'w:rPr')
  }
}
function headingOf(chain: readonly Element[], about: Element | undefined): number {
  const level = [about, ...chain.map((one) => child(one, 'w:pPr'))]
    .map((one) => numberAt(child(one, 'w:outlineLvl'), 'w:val'))
    .find((one) => one !== undefined)
  if (level !== undefined) return level < 9 ? level + 1 : 0
  const names = chain.map((one) => attribute(child(one, 'w:name'), 'w:val') ?? ''),
    number = names.map((name) => /^heading (\d)$/i.exec(name)?.[1]).find((one) => one !== undefined)
  return number !== undefined ? Number(number) : names.some((name) => /^title$/i.test(name)) ? 1 : 0
}

class Reading {
  readonly blocks: Block[] = []
  readonly #file: OfficePackage
  readonly #styles: Styles
  readonly #numbering: Element | undefined
  readonly #colours: ReadonlyMap<string, string>
  readonly #relations: Relations
  readonly #notes: Notes
  constructor(
    file: OfficePackage,
    styles: Styles,
    numbering: Element | undefined,
    colours: ReadonlyMap<string, string>,
    relations: Relations,
    notes: Notes,
  ) {
    this.#file = file
    this.#styles = styles
    this.#numbering = numbering
    this.#colours = colours
    this.#relations = relations
    this.#notes = notes
  }
  body(holder: Element | undefined): void {
    for (const one of holder === undefined ? [] : elementsOf(holder)) {
      this.#file.clock.check()
      if (this.blocks.length > mostBlocks)
        throw new Unreadable('too_large', `This document has more than ${mostBlocks} paragraphs. Split it first`)
      if (one.name === 'w:p') this.#paragraph(one)
      else if (one.name === 'w:tbl') this.blocks.push({ kind: 'table', table: one })
      else if (one.name === 'w:sdt') this.body(child(one, 'w:sdtContent'))
      else if (/^w:(?:ins|moveTo|customXml|smartTag)$/.test(one.name)) this.body(one)
      else if (one.name === 'w:altChunk') this.#notes.add('Another document inside this one')
    }
  }
  #paragraph(one: Element): void {
    const about = child(one, 'w:pPr'),
      chain = this.#styles.chain(attribute(child(about, 'w:pStyle'), 'w:val')),
      abouts = [about, ...chain.map((style) => child(style, 'w:pPr'))],
      heading = headingOf(chain, about),
      side = abouts.map((from) => attribute(child(from, 'w:jc'), 'w:val')).find((from) => from !== undefined),
      count = abouts.map((from) => child(from, 'w:numPr')).find((from) => from !== undefined),
      level = Math.min(8, Math.max(0, numberAt(child(count, 'w:ilvl'), 'w:val') ?? 0)),
      list = heading > 0 ? undefined : this.#listOf(attribute(child(count, 'w:numId'), 'w:val'), level)
    const after: Block[] = [],
      pieces = this.#pieces(one, chain, after)
    this.blocks.push({
      kind: 'text',
      heading,
      paragraph: {
        pieces,
        level: list === undefined ? 0 : level,
        align: side === 'center' ? 'center' : side === 'right' || side === 'end' ? 'right' : 'left',
        ...(list === undefined ? {} : { list }),
      },
    })
    this.blocks.push(...after)
  }
  #listOf(id: string | undefined, level: number): 'bullets' | 'numbers' | undefined {
    if (id === undefined || id === '0') return undefined
    const number = childrenOf(this.#numbering, 'w:num').find((one) => attribute(one, 'w:numId') === id),
      kind = attribute(child(number, 'w:abstractNumId'), 'w:val'),
      list = childrenOf(this.#numbering, 'w:abstractNum').find((one) => attribute(one, 'w:abstractNumId') === kind),
      own = childrenOf(list, 'w:lvl').find((one) => attribute(one, 'w:ilvl') === String(level)),
      format = attribute(child(own, 'w:numFmt'), 'w:val')
    return format === undefined || format === 'bullet' ? 'bullets' : format === 'none' ? undefined : 'numbers'
  }
  /** The text of a paragraph. Pictures and boxes that are in it come after it. */
  #pieces(holder: Element, chain: readonly Element[], after: Block[], link?: string): readonly Piece[] {
    return elementsOf(holder).flatMap((one): readonly Piece[] => {
      switch (one.name) {
        case 'w:r':
          return this.#run(one, chain, after, link)
        case 'w:hyperlink': {
          const target = this.#relations.get(attribute(one, 'r:id') ?? ''),
            to = target?.isOutside === true ? linkTo(target.target, this.#notes) : undefined
          return this.#pieces(one, chain, after, to)
        }
        case 'w:ins':
        case 'w:moveTo':
        case 'w:smartTag':
        case 'w:fldSimple':
        case 'w:customXml':
        case 'w:dir':
        case 'w:bdo':
          return this.#pieces(one, chain, after, link)
        case 'w:sdt':
          return this.#pieces(child(one, 'w:sdtContent') ?? nothing, chain, after, link)
        case 'w:del':
        case 'w:moveFrom':
          this.#notes.add('Words that a tracked change took away')
          return []
        case 'm:oMath':
        case 'm:oMathPara': {
          this.#notes.add('A formula became plain letters')
          const text = [...everyElement(one)]
            .filter(({ name }) => name === 'm:t')
            .map(textOf)
            .join('')
          return [this.#piece(undefined, chain, text, link)]
        }
        default:
          return []
      }
    })
  }
  #run(run: Element, chain: readonly Element[], after: Block[], link: string | undefined): readonly Piece[] {
    const about = child(run, 'w:rPr')
    if (isOn(about, 'w:vanish') === true) {
      this.#notes.add('Hidden words')
      return []
    }
    let text = ''
    for (const one of elementsOf(run)) {
      if (one.name === 'w:t') text += textOf(one)
      else if (one.name === 'w:tab') text += '    '
      else if (one.name === 'w:cr' || (one.name === 'w:br' && !/page|column/.test(attribute(one, 'w:type') ?? '')))
        text += '\n'
      else if (one.name === 'w:noBreakHyphen') text += '-'
      else if (one.name === 'w:sym') this.#notes.add('A sign from a font of pictures')
      else if (/^w:(?:foot|end)noteReference$/.test(one.name)) this.#notes.add('A footnote')
      else if (one.name === 'w:commentReference') this.#notes.add('A comment in the document')
      else if (one.name === 'w:drawing' || one.name === 'w:pict' || one.name === 'w:object') this.#drawing(one, after)
    }
    return text === '' ? [] : [this.#piece(about, chain, text, link)]
  }
  #piece(about: Element | undefined, chain: readonly Element[], text: string, link: string | undefined): Piece {
    const named = this.#styles.chain(attribute(child(about, 'w:rStyle'), 'w:val') ?? ' '),
      from = [about, ...[...named, ...chain].map((one) => child(one, 'w:rPr')), this.#styles.letters]
    const first = <Value>(read: (one: Element | undefined) => Value | undefined): Value | undefined => {
      for (const one of from) {
        const value = one && read(one)
        if (value !== undefined) return value
      }
      return undefined
    }
    const colour = first((one) => attribute(child(one, 'w:color'), 'w:val')),
      fonts = first((one) => child(one, 'w:rFonts')),
      place = first((one) => attribute(child(one, 'w:vertAlign'), 'w:val'))
    if (place !== undefined && place !== 'baseline') this.#notes.add('Raised or lowered letters are on the line')
    if (first((one) => child(one, 'w:highlight')) !== undefined) this.#notes.add('Words with a marked background')
    return {
      text: first((one) => isOn(one, 'w:caps')) === true ? text.toUpperCase() : text,
      size: ((first((one) => numberAt(child(one, 'w:sz'), 'w:val')) ?? 20) / 2) * (96 / 72),
      bold: first((one) => isOn(one, 'w:b')) ?? false,
      italic: first((one) => isOn(one, 'w:i')) ?? false,
      underline: first((one) => isOn(one, 'w:u')) ?? false,
      strike: first((one) => isOn(one, 'w:strike')) ?? false,
      colour: /^[0-9a-f]{6}$/i.test(colour ?? '') ? `#${colour?.toLowerCase()}` : ink,
      font: fontLike(attribute(fonts, 'w:ascii') ?? this.#themeFont(attribute(fonts, 'w:asciiTheme')), this.#notes),
      ...(link === undefined ? {} : { link }),
    }
  }
  #themeFont(said: string | undefined): string | undefined {
    if (said === undefined) return undefined
    return this.#colours.get(said.startsWith('major') ? 'majorFont' : 'minorFont')
  }
  #drawing(holder: Element, after: Block[]): void {
    const all = [...everyElement(holder)],
      find = (name: string) => all.find((one) => one.name === name),
      box = find('w:txbxContent')
    if (box !== undefined) {
      this.#notes.add('A text box stands below the paragraph that it was next to')
      const own = this.blocks.splice(0)
      this.body(box)
      after.push(...this.blocks.splice(0))
      this.blocks.push(...own)
      return
    }
    const fill = find('pic:blipFill'),
      blip = child(fill, 'a:blip') ?? find('a:blip'),
      old = find('v:imagedata'),
      target = this.#relations.get(attribute(blip, 'r:embed') ?? attribute(old, 'r:id') ?? '')
    if (target === undefined || target.isOutside) {
      const isLinked = target !== undefined || attribute(blip, 'r:link') !== undefined
      this.#notes.add(
        isLinked
          ? 'A picture that is not in the file but on another computer. It was not fetched'
          : 'A drawing or a chart in the document',
      )
      return
    }
    const size = find('wp:extent'),
      shape = attribute(find('v:shape'), 'style') ?? '',
      points = (name: string) => Number(new RegExp(`(?:^|;)${name}:([\\d.]{1,9})pt`).exec(shape)?.[1] ?? 0) * (96 / 72),
      width = (numberAt(size, 'cx') ?? 0) / perUnit || points('width') || 320,
      height = (numberAt(size, 'cy') ?? 0) / perUnit || points('height') || 240,
      scale = Math.min(1, across / width),
      cut = child(fill, 'a:srcRect'),
      side = (name: string) => Math.min(0.99, Math.max(0, (numberAt(cut, name) ?? 0) / 100_000)),
      alt = attribute(find('wp:docPr'), 'descr')?.trim().slice(0, 2_000).toWellFormed()
    after.push({
      kind: 'picture',
      width: Math.max(1, width * scale),
      height: Math.max(1, height * scale),
      shown: {
        part: target.target,
        cut: cut && { left: side('l'), top: side('t'), right: side('r'), bottom: side('b') },
        look: alt === undefined || alt === '' ? {} : { alt },
      },
    })
  }

  table(table: Element) {
    const widths = childrenOf(child(table, 'w:tblGrid'), 'w:gridCol').map(
        (one) => (numberAt(one, 'w:w') ?? 0) * perTwip,
      ),
      merges: Merged[] = [],
      rows = childrenOf(table, 'w:tr').map((row, down) => this.#cells(row, down, merges)),
      whole = widths.reduce((sum, width) => sum + width, 0),
      scale = whole > across * 1.5 ? (across * 1.5) / whole : 1
    this.#notes.add('Text in a table has the size and the colour that all tables of a board have')
    return tableFrom({ rows, widths: widths.map((width) => width * scale), merges }, this.#notes)
  }
  /** Adds the merged cells that begin in this row, and makes those that go on in it larger. */
  #cells(row: Element, down: number, merges: Merged[]): readonly Cell[] {
    let across = 0
    return childrenOf(row, 'w:tc').flatMap((cell) => {
      const about = child(cell, 'w:tcPr'),
        span = Math.min(64, numberAt(child(about, 'w:gridSpan'), 'w:val') ?? 1),
        below = child(about, 'w:vMerge'),
        left = across,
        right = across + span - 1,
        over = merges.findIndex((one) => one.bottom === down - 1 && one.left === left && one.right === right),
        isMore = below !== undefined && (attribute(below, 'w:val') ?? 'continue') === 'continue',
        above = isMore ? merges[over] : undefined
      across += span
      if (above !== undefined) merges[over] = { ...above, bottom: down }
      else if (below !== undefined || span > 1) merges.push({ top: down, bottom: down, left, right })
      const own = this.blocks.splice(0)
      this.body(cell)
      const inside = this.blocks.splice(0)
      this.blocks.push(...own)
      if (inside.some(({ kind }) => kind !== 'text')) this.#notes.add('A picture or a table in a cell of a table')
      const pieces = inside.flatMap((one) => (one.kind === 'text' ? [one.paragraph.pieces] : [])),
        words = pieces.flat().filter(({ text }) => text.trim() !== ''),
        fill = attribute(child(about, 'w:shd'), 'w:fill'),
        align = inside.flatMap((one) =>
          one.kind === 'text' && one.paragraph.pieces.length > 0 ? [one.paragraph.align] : [],
        )[0]
      const made = writtenCell(pieces.map((line) => line.map(({ text }) => text).join('')).join('\n'), {
        bold: words.length > 0 && words.every(({ bold }) => bold),
        align: align === 'left' ? undefined : align,
        fill:
          /^[0-9a-f]{6}$/i.test(fill ?? '') && !/^ffffff$/i.test(fill ?? '') ? `#${fill?.toLowerCase()}` : undefined,
      })
      return [made, ...Array.from({ length: span - 1 }, (): Cell => ({ value: null }))]
    })
  }
}
const ink = '#192738'
/** The side that the words stand on so far. An empty line has none. */
const sideOf = (paragraphs: readonly Paragraph[]): Paragraph['align'] | undefined =>
  paragraphs.find(({ pieces }) => pieces.some(({ text }) => text.trim() !== ''))?.align
const nothing: Element = { name: '', attributes: {}, children: [] }

/**
 * The text, tables and pictures of a document, below each other in columns. A new column starts at each main heading,
 * and where one gets too long to look at.
 */
export async function readDocument(file: OfficePackage, notes: Notes, next: () => number, tall: Tall) {
  const document = await file.xml(file.main),
    body = child(document, 'w:body'),
    [styles, numbering, theme, comments] = await Promise.all(
      ['styles', 'numbering', 'theme', 'comments'].map(async (type) => {
        const part = await file.related(file.main, type)
        return part === undefined ? undefined : file.xml(part)
      }),
    )
  if (body === undefined) throw new Unreadable('invalid', 'There is no text in this file')
  const fonts = at(theme, 'a:themeElements', 'a:fontScheme'),
    names = new Map(themeColours(theme))
  for (const name of ['majorFont', 'minorFont'])
    names.set(name, attribute(at(fonts, `a:${name}`, 'a:latin'), 'typeface') ?? 'Arial')
  const reading = new Reading(file, new Styles(styles), numbering, names, await file.relations(file.main), notes)
  reading.body(body)
  if ([...(await file.relations(file.main)).values()].some(({ type }) => type === 'header' || type === 'footer'))
    notes.add('What stands at the top and the bottom of each page')
  if (comments !== undefined && childrenOf(comments, 'w:comment').length > 0) notes.add('The comments')

  const drafts: WithPicture[] = []
  let x = 0,
    y = 0,
    isFresh = true
  const newColumn = (): void => {
    if (isFresh) return
    x += Math.max(across, ...drafts.filter((one) => one.x === x).map(({ width }) => width)) + gap
    y = 0
    isFresh = true
  }
  const put = (draft: Pick<WithPicture, 'width' | 'height'> & Partial<WithPicture>, room: number): void => {
    if (y > 0 && y + draft.height > tallest) newColumn()
    drafts.push({ id: `b_${next()}`, parent: null, x, y, label: '', clip: true, locked: false, ...draft } as Draft)
    y += draft.height + room
    isFresh = false
  }
  let waiting: Paragraph[] = [],
    letters = 0
  const putText = (paragraphs: readonly Paragraph[], room: number): void => {
    const made = labelFrom(paragraphs, notes)
    if (made === undefined) return
    const { words, ...label } = made,
      style = { ...firstStyle('text'), ...words, verticalAlign: 'top' as const }
    put({ ...label, style, width: across, height: Math.max(8, tall({ ...label, style }, across)) }, room)
  }
  const flush = (): void => {
    while (waiting.at(-1)?.pieces.every(({ text }) => text.trim() === '')) waiting.pop()
    putText(waiting, 16)
    waiting = []
    letters = 0
  }
  const blocks = reading.blocks.splice(0)
  for (const block of blocks) {
    file.clock.check()
    if (block.kind === 'text') {
      const { heading, paragraph } = block,
        long = paragraph.pieces.reduce((sum, { text }) => sum + text.length, 0)
      const isBlank = paragraph.pieces.every(({ text }) => text.trim() === '')
      if (heading > 0 && !isBlank) {
        flush()
        if (heading === 1) newColumn()
        putText([paragraph], 8)
        continue
      }
      const isOther =
        (waiting.length > 0 && waiting.at(-1)?.list !== paragraph.list) ||
        (sideOf(waiting) ?? paragraph.align) !== paragraph.align
      if (letters + long > mostTogether || (isOther && !isBlank)) flush()
      if (isBlank && waiting.length === 0) continue
      waiting.push(paragraph)
      letters += long
      continue
    }
    flush()
    if (block.kind === 'picture') {
      const { width, height, shown } = block
      put({ width, height, shown, label: shown.look?.alt?.slice(0, 200) ?? 'Picture' }, 16)
      continue
    }
    const made = reading.table(block.table)
    if (made !== undefined) put(made, 24)
  }
  flush()
  if (drafts.length === 0) throw new Unreadable('invalid', 'There is nothing in this document that a board can show')
  return drafts
}
