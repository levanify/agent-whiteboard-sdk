import { isRefusal } from '../../kernel/define/refusal.ts'
import { widthOf } from '../../layout/measure.ts'
import { shaded } from '../../layout/shape-marks.ts'
import { type Connector, connected } from '../../model/connector.ts'
import type { Block } from '../../model/merges.ts'
import { firstStyle } from '../../model/style.ts'
import { at, attribute, child, childrenOf, type Element, elementsOf, flagAt, numberAt } from '../../xml/element.ts'
import { Notes } from '../notes.ts'
import { tableFrom, writtenCell } from './cells.ts'
import { chartTable } from './chart-numbers.ts'
import { colourIn, mixed, type Palette } from './colours.ts'
import { freeOutlines, libraryOutlines } from './free-shape.ts'
import type { OfficePackage, Relations } from './package.ts'
import type { Draft, WithPicture } from './pictures.ts'
import { endsOf, type Place, type Point, placeIn, sideAt, type Through, throughGroup } from './places.ts'
import { type Border, borderFrom, cornerOf, type Fill, fillIn, perUnit, presetOf, themeFill } from './shape-looks.ts'
import { paragraphsIn, textPlace } from './slide-text.ts'
import type { Tall } from './tall.ts'
import { type Label, labelFrom, linkTo } from './words.ts'

/** Where the empty places of a slide take their looks from: its layout, and then the master. */
export interface Theme {
  readonly palette: Palette
  readonly fonts: Readonly<Record<'major' | 'minor', string>>
  readonly layout: Element | undefined
  readonly master: Element | undefined
  readonly usual: Element | undefined
}
const mostOnSlide = 900,
  largest = 1_000_000

const treeOf = (page: Element | undefined): Element | undefined => at(page, 'p:cSld', 'p:spTree')
const aboutOf = (shape: Element): Element | undefined => elementsOf(shape).find(({ name }) => /^p:nv\w*Pr$/.test(name))
const holderOf = (shape: Element): Element | undefined => at(aboutOf(shape), 'p:nvPr', 'p:ph')
const kindOf = (holder: Element | undefined): string => {
  const said = attribute(holder, 'type') ?? 'obj'
  if (said === 'ctrTitle') return 'title'
  return said === 'title' || said === 'dt' || said === 'ftr' || said === 'sldNum' ? said : 'body'
}

/** An outline is in parts of 10000 of its box. The tail of a callout is outside. */
const hangsOut = (outline = ''): boolean =>
  (outline.match(/-?[\d.]+/g) ?? []).some((said) => Number(said) < 0 || Number(said) > 10_000)

/** Everything that one slide shows. Places are from its top left corner. */
export class SlideShapes {
  readonly drafts: WithPicture[] = []
  readonly connectors: Connector[] = []
  readonly #file: OfficePackage
  readonly #theme: Theme
  readonly #notes: Notes
  readonly #slide: Pick<Draft, 'id' | 'x' | 'y'>
  readonly #next: () => number
  readonly #tall: Tall
  /** The shapes that lines hold on to, by the number that they have on the slide. */
  readonly #byNumber = new Map<string, { readonly id: string; readonly place: Place }>()
  readonly #lines: Line[] = []
  constructor(
    file: OfficePackage,
    theme: Theme,
    notes: Notes,
    slide: Pick<Draft, 'id' | 'x' | 'y'>,
    next: () => number,
    tall: Tall,
  ) {
    this.#tall = tall
    this.#file = file
    this.#theme = theme
    this.#notes = notes
    this.#slide = slide
    this.#next = next
  }
  /** The shapes of a slide, or those that its layout or its master put on every slide. */
  async addAll(page: Element | undefined, part: string, isBelow: boolean): Promise<void> {
    const relations = await this.#file.relations(part)
    await this.#tree(treeOf(page), { relations, part, isBelow, through: (place) => place })
    if (isBelow) this.#byNumber.clear()
  }
  /** Lines come last, because they may hold on to a shape that is over them. */
  addLines(): void {
    for (const line of this.#lines) this.#connect(line)
  }

  async #tree(tree: Element | undefined, from: From): Promise<void> {
    for (const shape of tree === undefined ? [] : elementsOf(tree)) {
      this.#file.clock.check()
      if (from.isBelow && holderOf(shape) !== undefined) continue
      if (flagAt(child(aboutOf(shape), 'p:cNvPr'), 'hidden') === true) {
        this.#notes.add('A hidden shape')
        continue
      }
      if (this.drafts.length >= mostOnSlide) {
        this.#notes.add(`A slide has more than ${mostOnSlide} things on it. The rest are not here`)
        return
      }
      if (shape.name === 'p:grpSp') await this.#group(shape, from)
      else if (shape.name === 'p:sp') this.#shape(shape, from)
      else if (shape.name === 'p:pic') this.#picture(shape, from)
      else if (shape.name === 'p:cxnSp') this.#line(shape, from)
      else if (shape.name === 'p:graphicFrame') await this.#graphic(shape, from)
      else if (shape.name === 'p:contentPart') this.#notes.add('Something written with a pen')
    }
  }
  async #group(shape: Element, from: From): Promise<void> {
    const about = child(shape, 'p:grpSpPr')
    await this.#tree(shape, {
      ...from,
      through: throughGroup(child(about, 'a:xfrm'), from.through),
      group: from.group ?? `g_${this.#next()}`,
      fill: fillIn(about, this.#theme.palette, this.#notes) ?? from.fill,
    })
  }

  /** The shapes of the layout and the master that a placeholder stands for. */
  #inherited(holder: Element | undefined): readonly Element[] {
    if (holder === undefined) return []
    const kind = kindOf(holder),
      index = attribute(holder, 'idx')
    const find = (page: Element | undefined, isLike: (one: Element) => boolean) =>
      elementsOf(treeOf(page) ?? emptyTree).find((one) => {
        const other = holderOf(one)
        return other !== undefined && isLike(other)
      })
    const isKind = (one: Element) => kindOf(one) === kind,
      layout =
        (index === undefined ? undefined : find(this.#theme.layout, (one) => attribute(one, 'idx') === index)) ??
        find(this.#theme.layout, isKind)
    return [layout, find(this.#theme.master, isKind)].filter((one) => one !== undefined)
  }
  #link(shape: Element, { relations }: From): string | undefined {
    const link = at(aboutOf(shape), 'p:cNvPr', 'a:hlinkClick'),
      target = relations.get(attribute(link, 'r:id') ?? '')
    if (link !== undefined && target?.isOutside !== true) this.#notes.add('A link to another slide does nothing')
    return target?.isOutside === true ? linkTo(target.target, this.#notes) : undefined
  }
  /** Keeps a frame, turned as it was, and remembers it for the lines. */
  #keep(shape: Element, from: From, place: Place, draft: Partial<WithPicture>): void {
    const id = `b_${this.#next()}`,
      link = this.#link(shape, from),
      { width, height, degrees } = place
    if (Math.max(Math.abs(place.x), Math.abs(place.y), width, height) > largest) {
      this.#notes.add('Something far outside its slide')
      return
    }
    const turn = Math.round(degrees * 1_000) / 1_000,
      style = turn === 0 ? draft.style : { ...firstStyle('rect'), ...draft.style, degrees: turn }
    this.drafts.push({
      id,
      parent: this.#slide.id,
      x: place.x,
      y: place.y,
      width: Math.max(1, width),
      height: Math.max(1, height),
      label: '',
      clip: !hangsOut(draft.style?.outline),
      locked: false,
      ...(from.group === undefined ? {} : { group: from.group }),
      ...(link === undefined ? {} : { link }),
      ...draft,
      ...(style === undefined ? {} : { style }),
    })
    const number = attribute(child(aboutOf(shape), 'p:cNvPr'), 'id')
    if (number !== undefined && !this.#byNumber.has(number)) this.#byNumber.set(number, { id, place })
  }

  #shape(shape: Element, from: From): void {
    const about = child(shape, 'p:spPr'),
      holder = holderOf(shape),
      above = this.#inherited(holder),
      abouts = [about, ...above.map((one) => child(one, 'p:spPr'))],
      own = abouts.map((one) => placeIn(child(one, 'a:xfrm'))).find((one) => one !== undefined)
    if (own === undefined) return
    const place = from.through(own),
      form = abouts.map((one) => child(one, 'a:prstGeom')).find((one) => one !== undefined),
      free = child(about, 'a:custGeom'),
      style = child(shape, 'p:style'),
      { palette } = this.#theme
    if (form !== undefined && /^(?:line|\w+Connector\d)$/.test(attribute(form, 'prst') ?? '')) {
      const line = { shape, place, palette, from }
      if (!this.#drawn(line)) this.#lines.push(line)
      return
    }
    if (elementsOf(child(about, 'a:effectLst') ?? emptyTree).length > 0)
      this.#notes.add('Shadows and other effects are gone')
    let fill: Fill = 'none'
    for (const one of abouts) {
      const said = child(one, 'a:grpFill') === undefined ? fillIn(one, palette, this.#notes) : (from.fill ?? 'none')
      if (said === undefined) continue
      fill = said
      break
    }
    if (abouts.every((one) => fillIn(one, palette, silent) === undefined && child(one, 'a:grpFill') === undefined))
      fill = themeFill(style, palette) ?? 'none'
    const border = borderFrom(
        abouts.map((one) => child(one, 'a:ln')),
        style,
        palette,
        this.#notes,
      ),
      text = this.#words(shape, from, holder, above)
    if (typeof fill === 'object' && 'picture' in fill) {
      this.#pictureIn(shape, from, place, fill.picture, form, border)
      if (text !== undefined) this.#keep(shape, from, place, this.#textLook(text, place, true))
      return
    }
    const isBare = border === undefined && (fill === 'none' || fill.solidity === 0)
    if (isBare && text === undefined) return
    if (isBare && text !== undefined) {
      const { place: room, ...look } = this.#textLook(text, place, false)
      this.#keep(shape, from, room ?? place, look)
      return
    }
    const name = attribute(form, 'prst') ?? 'rect',
      known = free === undefined ? presetOf(form, place.flipX, place.flipY) : undefined
    let drawn: ReturnType<typeof freeOutlines>
    if (free !== undefined) {
      drawn = freeOutlines(free, place)
      if (drawn === undefined && text === undefined && childrenOf(at(free, 'a:pathLst'), 'a:path').length === 0) return
      if (drawn === undefined) this.#notes.add('A shape with too many points became a rectangle')
      if (border !== undefined && (border.fromHead !== 'none' || border.toHead !== 'none'))
        this.#notes.add('The heads of a line that somebody drew are gone')
    } else if (known === undefined) {
      drawn = libraryOutlines(form, name, place)
      if (drawn === undefined) this.#notes.add(`A shape of an unknown kind became a rectangle: ${name.slice(0, 40)}`)
    }
    const seen = fill === 'none' || fill.solidity === 0 ? undefined : fill,
      solidity = seen?.solidity ?? 1,
      hex =
        seen === undefined
          ? 'none'
          : solidity < 1 && text !== undefined
            ? mixed(seen.hex, '#ffffff', solidity)
            : seen.hex
    const look = {
      ...firstStyle(known ?? 'rect'),
      ...text?.words,
      verticalAlign: text?.place.vertical ?? 'middle',
      fill: hex,
      ...borderLook(border),
      ...(solidity < 1 && text === undefined ? { opacity: solidity } : {}),
    }
    if (drawn === undefined) {
      this.#keep(shape, from, place, { ...text?.label, style: look })
      return
    }
    const group = from.group ?? (drawn.length > 1 ? `g_${this.#next()}` : undefined)
    for (const [index, { outline, fill: shade, hasLine }] of drawn.entries())
      this.#keep(shape, { ...from, group }, roomFor(place, border), {
        ...(index === drawn.length - 1 ? text?.label : undefined),
        style: { ...look, outline, fill: shaded(hex, shade), ...(hasLine ? {} : { dash: 'none' }) },
      })
  }
  #words(shape: Element, from: From, holder: Element | undefined, above: readonly Element[]): Text | undefined {
    const body = child(shape, 'p:txBody'),
      others = above.map((one) => child(one, 'p:txBody')),
      kind = holder === undefined ? 'other' : kindOf(holder),
      styles = child(this.#theme.master, 'p:txStyles')
    const usual =
        kind === 'title'
          ? child(styles, 'p:titleStyle')
          : kind === 'body'
            ? child(styles, 'p:bodyStyle')
            : child(styles, 'p:otherStyle'),
      fontRef = child(child(shape, 'p:style'), 'a:fontRef')
    const paragraphs = paragraphsIn(
        body,
        {
          palette: this.#theme.palette,
          fonts: this.#theme.fonts,
          relations: from.relations,
          colour: colourIn(fontRef, this.#theme.palette)?.hex,
          levels: [...others.map((one) => child(one, 'a:lstStyle')), usual, this.#theme.usual],
        },
        this.#notes,
      ),
      made = labelFrom(paragraphs, this.#notes)
    if (made === undefined) return undefined
    const { words, ...label } = made
    return { label, words, place: textPlace([body, ...others], this.#notes) }
  }
  /** Text with nothing around it stands where its letters are, so that its lines break where they did. */
  #textLook(
    { label, words, place: room }: Text,
    place: Place,
    isOver: boolean,
  ): Partial<WithPicture> & { readonly place?: Place } {
    const style = { ...firstStyle('text'), ...words, verticalAlign: room.vertical }
    if (isOver) return { ...label, style }
    const isTurned = place.degrees !== 0,
      left = isTurned ? (room.left + room.right) / 2 : room.left,
      right = isTurned ? left : room.right,
      top = isTurned ? (room.top + room.bottom) / 2 : room.top,
      bottom = isTurned ? top : room.bottom
    let { x, y } = place,
      width = Math.max(8, place.width - left - right),
      height = Math.max(8, place.height - top - bottom)
    x += left
    y += top
    if (isTurned) return { ...label, style, place: { ...place, x, y, width, height } }
    const longest = Math.max(...label.label.split('\n').map((line) => widthOf(line, words.size, words.bold))) + 4
    if (room.isOneLine && longest > width) {
      const more = longest - width
      if (words.align === 'center') x -= more / 2
      else if (words.align === 'right') x -= more
      width = longest
    }
    const needed = this.#tall({ ...label, style }, width)
    if (needed > height) {
      if (room.vertical === 'middle') y -= (needed - height) / 2
      else if (room.vertical === 'bottom') y -= needed - height
      height = needed
    }
    return { ...label, style, place: { ...place, x, y, width, height } }
  }
  #picture(shape: Element, from: From): void {
    const about = child(shape, 'p:spPr'),
      own = [about, ...this.#inherited(holderOf(shape)).map((one) => child(one, 'p:spPr'))]
        .map((one) => placeIn(child(one, 'a:xfrm')))
        .find((one) => one !== undefined),
      fill = child(shape, 'p:blipFill')
    if (own === undefined || fill === undefined) return
    const extra = at(aboutOf(shape), 'p:nvPr')
    if (extra !== undefined && elementsOf(extra).some(({ name }) => /^a:(?:video|audio|wavAudio|quickTime)/.test(name)))
      this.#notes.add('A video or a sound is only a picture')
    const border = borderFrom([child(about, 'a:ln')], child(shape, 'p:style'), this.#theme.palette, this.#notes)
    this.#pictureIn(shape, from, from.through(own), fill, child(about, 'a:prstGeom'), border)
  }
  #pictureIn(
    shape: Element,
    from: From,
    place: Place,
    fill: Element,
    form: Element | undefined,
    border: Border | undefined,
  ): void {
    const blip = child(fill, 'a:blip'),
      target = from.relations.get(attribute(blip, 'r:embed') ?? '')
    if (target === undefined || target.isOutside) {
      if (attribute(blip, 'r:link') !== undefined || target?.isOutside)
        this.#notes.add('A picture that is not in the file but on another computer. It was not fetched')
      return
    }
    if (place.flipX || place.flipY) this.#notes.add('A mirrored picture is the right way round')
    const cut = child(fill, 'a:srcRect'),
      side = (name: string) => Math.min(0.99, Math.max(0, (numberAt(cut, name) ?? 0) / 100_000)),
      corner = cornerOf(form) * Math.min(place.width, place.height),
      alt = attribute(child(aboutOf(shape), 'p:cNvPr'), 'descr')
        ?.trim()
        .slice(0, 2_000)
        .toWellFormed()
    this.#keep(shape, from, place, {
      label: (alt || 'Picture').slice(0, 200).toWellFormed(),
      shown: {
        part: target.target,
        cut: cut && { left: side('l'), top: side('t'), right: side('r'), bottom: side('b') },
        look: {
          ...(corner < 1 ? {} : { corner }),
          ...(border === undefined ? {} : { border: { colour: border.colour, width: border.width } }),
          ...(alt === undefined || alt === '' ? {} : { alt }),
        },
      },
    })
  }

  async #graphic(shape: Element, from: From): Promise<void> {
    const own = placeIn(child(shape, 'p:xfrm')) ?? this.#inherited(holderOf(shape)).flatMap(ownPlace)[0],
      data = at(shape, 'a:graphic', 'a:graphicData'),
      { relations } = from
    if (own === undefined || data === undefined) return
    const place = from.through(own),
      table = child(data, 'a:tbl'),
      chart = child(data, 'c:chart'),
      art = child(data, 'dgm:relIds')
    if (table !== undefined) {
      const made = this.#table(table, from)
      if (made !== undefined) this.#keep(shape, from, { ...place, width: made.width, height: made.height }, made)
      return
    }
    if (chart !== undefined) {
      const part = relations.get(attribute(chart, 'r:id') ?? ''),
        matrix = part && !part.isOutside ? chartTable(await this.#file.xml(part.target), this.#notes) : undefined
      if (matrix !== undefined) this.#keep(shape, from, place, { matrix, label: matrix.plot?.title ?? 'Chart' })
      else this.#missing(shape, from, place, 'A chart of a kind that a board does not have')
      return
    }
    if (art !== undefined) {
      const drawing = await this.#artOf(art, relations)
      if (drawing === undefined) this.#missing(shape, from, place, 'A SmartArt drawing')
      else {
        this.#notes.add('A SmartArt drawing became plain shapes')
        await this.#tree(drawing.tree, {
          ...from,
          relations: drawing.relations,
          through: (inner) => from.through({ ...inner, x: inner.x + own.x, y: inner.y + own.y }),
          group: from.group ?? `g_${this.#next()}`,
        })
      }
      return
    }
    const picture = at(data, 'p:oleObj', 'p:pic')
    if (picture === undefined) this.#missing(shape, from, place, 'An object of another program')
    else {
      this.#notes.add('An object of another program is only a picture')
      this.#picture(picture, from)
    }
  }
  /** An empty box where something was, so that the slide keeps its order. */
  #missing(shape: Element, from: From, place: Place, what: string): void {
    this.#notes.add(`${what} became an empty box`)
    this.#keep(shape, from, place, { label: what, style: { ...firstStyle('rect'), dash: 'dashed' } })
  }
  /** Office keeps the shapes of its SmartArt beside it, for programs that cannot lay it out. */
  async #artOf(art: Element, relations: Relations) {
    const data = relations.get(attribute(art, 'r:dm') ?? '')
    if (data === undefined || data.isOutside) return undefined
    const text = await this.#file.text(data.target),
      id = /<(?:\w+:)?dataModelExt\b[^>]*\brelId="([^"]{1,60})"/.exec(text ?? '')?.[1],
      drawing = relations.get(id ?? '')
    if (drawing === undefined || drawing.isOutside) return undefined
    const tree = child(await this.#file.xml(drawing.target), 'p:spTree')
    return tree === undefined ? undefined : { tree, relations: await this.#file.relations(drawing.target) }
  }
  #table(table: Element, { relations }: From) {
    const widths = childrenOf(child(table, 'a:tblGrid'), 'a:gridCol').map((one) => (numberAt(one, 'w') ?? 0) / perUnit),
      rows = childrenOf(table, 'a:tr'),
      isTitled = flagAt(child(table, 'a:tblPr'), 'firstRow') === true,
      { palette, fonts, usual } = this.#theme,
      merges: Block[] = []
    const cells = rows.map((row, down) =>
      childrenOf(row, 'a:tc').map((cell, across) => {
        const [wide = 1, high = 1] = ['gridSpan', 'rowSpan'].map((name) => numberAt(cell, name) ?? 1)
        if (wide > 1 || high > 1)
          merges.push({ top: down, left: across, bottom: down + high - 1, right: across + wide - 1 })
        const source = { palette, fonts, relations, colour: undefined, levels: [usual] },
          paragraphs = paragraphsIn(child(cell, 'a:txBody'), source, silent),
          text = paragraphs.map(({ pieces }) => pieces.map((piece) => piece.text).join('')).join('\n'),
          words = paragraphs.flatMap(({ pieces }) => pieces.filter((piece) => piece.text.trim() !== '')),
          fill = fillIn(child(cell, 'a:tcPr'), palette, silent),
          align = paragraphs.find(({ pieces }) => pieces.length > 0)?.align
        return writtenCell(text, {
          bold: words.length > 0 && words.every(({ bold }) => bold) ? true : isTitled && down === 0,
          align: align === 'left' ? undefined : align,
          fill:
            typeof fill === 'object' && 'hex' in fill && fill.solidity > 0
              ? fill.hex
              : isTitled && down === 0
                ? '#eef2f7'
                : undefined,
        })
      }),
    )
    this.#notes.add('Text in a table has the size and the colour that all tables of a board have')
    const heights = rows.map((row) => (numberAt(row, 'h') ?? 0) / perUnit)
    return tableFrom({ rows: cells, widths, heights, merges }, this.#notes)
  }

  #line(shape: Element, from: From): void {
    const own = placeIn(at(shape, 'p:spPr', 'a:xfrm'))
    if (own === undefined) return
    const line = { shape, place: from.through(own), palette: this.#theme.palette, from },
      holds = at(aboutOf(shape), 'p:cNvCxnSpPr')
    if (child(holds, 'a:stCxn') === undefined && child(holds, 'a:endCxn') === undefined && this.#drawn(line)) return
    this.#lines.push(line)
  }
  /** A line that holds on to nothing is part of its slide, so it is a frame there. With a head it cannot be one. */
  #drawn({ shape, place, palette, from }: Line): boolean {
    const about = child(shape, 'p:spPr'),
      form = child(about, 'a:prstGeom'),
      border = borderFrom([child(about, 'a:ln')], child(shape, 'p:style'), palette, silent)
    if (border === undefined || border.fromHead !== 'none' || border.toHead !== 'none') return false
    const outline = libraryOutlines(form, attribute(form, 'prst') ?? 'line', place)?.[0]?.outline
    if (outline === undefined || (place.width < 1 && place.height < 1)) return false
    const style = { ...firstStyle('rect'), fill: 'none', ...borderLook(border), outline }
    this.#keep(shape, from, roomFor(place, border), { style })
    return true
  }
  #connect(line: Line): void {
    const { shape, place, palette } = line
    const about = child(shape, 'p:spPr'),
      border = borderFrom([child(about, 'a:ln')], child(shape, 'p:style'), palette, this.#notes)
    if (border === undefined) return
    const [first, last] = endsOf(place),
      holds = at(aboutOf(shape), 'p:cNvCxnSpPr'),
      form = attribute(child(about, 'a:prstGeom'), 'prst') ?? 'line'
    const end = (name: string, point: Point) => {
      const held = this.#byNumber.get(attribute(child(holds, name), 'id') ?? '')
      return held === undefined
        ? { x: this.#slide.x + point.x, y: this.#slide.y + point.y }
        : { id: held.id, side: sideAt(held.place, point) }
    }
    const from = end('a:stCxn', first),
      held = end('a:endCxn', last),
      to =
        'id' in from && 'id' in held && from.id === held.id
          ? { x: this.#slide.x + last.x, y: this.#slide.y + last.y }
          : held
    if (!('id' in from && 'id' in to) && Math.hypot(first.x - last.x, first.y - last.y) < 1) return
    if (!('id' in from) && !('id' in to)) {
      if (this.#drawn(line)) return
      this.#notes.add('An arrow that holds on to nothing does not move with its slide')
    }
    const boxOf = (id: string) => {
      const box = this.drafts.find((one) => one.id === id)
      return box && { x: this.#slide.x + box.x, y: this.#slide.y + box.y, width: box.width, height: box.height }
    }
    const made = connected(
      {
        id: `e_${this.#next()}`,
        from,
        to,
        colour: border.colour,
        width: Math.min(32, border.width),
        dash: border.dash,
        line: form.startsWith('bent') ? 'elbow' : form.startsWith('curved') ? 'curved' : 'straight',
        fromHead: border.fromHead,
        toHead: border.toHead,
      },
      boxOf,
    )
    if (isRefusal(made)) this.#notes.add('A line that could not be read')
    else this.connectors.push(made)
  }
}
interface Line {
  readonly shape: Element
  readonly place: Place
  readonly palette: Palette
  readonly from: From
}
interface Text {
  readonly label: Pick<Label, 'label' | 'runs'>
  readonly words: Label['words']
  readonly place: ReturnType<typeof textPlace>
}
interface From {
  readonly relations: Relations
  readonly part: string
  readonly isBelow: boolean
  readonly through: Through
  readonly group?: string | undefined
  readonly fill?: Fill | undefined
}
/** For what is looked at twice, or where a loss does not matter. */
const silent = new Notes()
const borderLook = (border: Border | undefined) =>
  border === undefined
    ? { dash: 'none' as const }
    : { borderColour: border.colour, borderWidth: border.width, dash: border.dash }
/** On a slide half of a border lies outside of its shape, and on a board all of it lies in the frame. */
function roomFor(place: Place, border: Border | undefined): Place {
  const more = border?.width ?? 0,
    width = Math.max(1, place.width) + more,
    height = Math.max(1, place.height) + more
  return {
    ...place,
    x: place.x + (place.width - width) / 2,
    y: place.y + (place.height - height) / 2,
    width,
    height,
  }
}
const emptyTree: Element = { name: '', attributes: {}, children: [] }
const ownPlace = (shape: Element): readonly Place[] => {
  const place = placeIn(at(shape, 'p:spPr', 'a:xfrm') ?? child(shape, 'p:xfrm'))
  return place === undefined ? [] : [place]
}
