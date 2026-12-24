import type { FontBook } from '../drawing/fonts/font-book.ts'
import type { DrawnHead } from '../drawing/layout/arrow-heads.ts'
import { shapePath } from '../drawing/layout/shape-path.ts'
import { cosine, sine } from '../drawing/layout/turning.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { type CellLook, cellLooks } from '../layout/cell-look.ts'
import { blockSize, cellLines, cellRoom, contentMarks, faultColour, type Mark, resultText } from '../layout/content.ts'
import {
  frameExtras,
  labelLayout,
  labelMarks,
  labelParts,
  labelPlace,
  languageMark,
  type Part,
  plain,
} from '../layout/label.ts'
import { labelsOf } from '../layout/line-labels.ts'
import { wrapped } from '../layout/measure.ts'
import { artworkPaint, highlighterOpacity, segments } from '../layout/media.ts'
import { mapDiagram } from '../layout/mind-map.ts'
import { lettersOn } from '../layout/palette.ts'
import { connectorAt, type Route, routes, semanticLabels } from '../layout/routes.ts'
import { headFill, headLine } from '../layout/shape-marks.ts'
import { chosenLine } from '../layout/table.ts'
import { altOf } from '../model/about.ts'
import { type Background, patternColour } from '../model/background.ts'
import type { End } from '../model/connector.ts'
import { filterHeight, filterSays, seenTable, tableSize } from '../model/filter.ts'
import { type BoardReader, scene } from '../model/frame.ts'
import { headingHeight, type Matrix } from '../model/matrix.ts'
import type { Artwork, Picture } from '../model/media.ts'
import { blockAt } from '../model/merges.ts'
import { contentName } from '../model/restyle.ts'
import { adjustOf, outlineBox, type ShapeKind, shapeIn, shapeKinds, titleHeight } from '../model/shape.ts'
import { borderOf, fontNames, type Style } from '../model/style.ts'
import { laneHead } from '../model/swimlanes.ts'
import { fromBase64 } from '../xml/base64.ts'
import { type Attributes, type Element, element, elementsOf, mapElements, withAttributes } from '../xml/element.ts'
import { bytesOfText } from '../xml/encoding.ts'
import { escapeText, writeXml } from '../xml/write.ts'
import type { Area, Sheet } from './part.ts'
import { type PathStep, pathSteps } from './path-steps.ts'
import type { Exported } from './pdf.ts'
import {
  contentTypes,
  core,
  type Link,
  layout,
  links,
  master,
  presentationXml,
  root,
  slideHeight,
  slideWidth,
  spaces,
  theme,
} from './pptx-parts.ts'
import { type ZipFile, zip } from './zip.ts'

type Placed = ReturnType<typeof scene>[number]
type Ink = Extract<Artwork, { readonly kind: 'ink' }>
interface Point {
  readonly x: number
  readonly y: number
}

/** One board unit is one pixel of 1/96 inch. */
const perUnit = 9_525
/** A small frame grows on its slide, but not until it looks silly. */
const largest = 3
/** Slides grow, up to the 56 inches of PowerPoint, before what is on them is drawn at less than this part of its size. */
const smallest = 0.75,
  largestSlide = 4.2
const fits = ({ width, height }: Area): number =>
  Math.min(slideWidth / perUnit / width, slideHeight / perUnit / height, largest)
const ink = '#192738',
  paper = '#ffffff'

const pathNames = { M: 'a:moveTo', L: 'a:lnTo', C: 'a:cubicBezTo', Q: 'a:quadBezTo', Z: 'a:close' } as const

/** Slides with shapes, text, tables, pictures and connectors that people can go on editing in PowerPoint. */
export async function pptx(slides: readonly Sheet[], title: string, fonts: FontBook): Promise<Exported | Refusal> {
  if (slides.length === 0) return refuse('invalid', 'Choose something to export')
  const media = new Map<string, string>(),
    leftOut = new Set<string>(),
    files: ZipFile[] = []
  const put = (name: string, text: string): void => {
    files.push({ name, bytes: bytesOfText(text) })
  }
  put('[Content_Types].xml', contentTypes(slides.length))
  put('_rels/.rels', root)
  put('docProps/core.xml', core(escapeText(title)))
  const larger = Math.min(largestSlide, Math.max(1, ...slides.map(({ area }) => smallest / fits(area))))
  put('ppt/presentation.xml', presentationXml(slides.length, larger))
  put(
    'ppt/_rels/presentation.xml.rels',
    links([
      { id: 'rId1', kind: 'slideMaster', to: 'slideMasters/slideMaster1.xml' },
      { id: 'rId2', kind: 'theme', to: 'theme/theme1.xml' },
      ...slides.map((_, i) => ({ id: `rId${i + 3}`, kind: 'slide', to: `slides/slide${i + 1}.xml` })),
    ]),
  )
  put('ppt/theme/theme1.xml', theme)
  put('ppt/slideMasters/slideMaster1.xml', master)
  put(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    links([
      { id: 'rId1', kind: 'slideLayout', to: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', kind: 'theme', to: '../theme/theme1.xml' },
    ]),
  )
  put('ppt/slideLayouts/slideLayout1.xml', layout)
  put(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    links([{ id: 'rId1', kind: 'slideMaster', to: '../slideMasters/slideMaster1.xml' }]),
  )
  for (const [index, slide] of slides.entries()) {
    const drawn = new Slide(slide.area, larger, fonts, media, leftOut),
      problem = drawn.fill(slide.state)
    if (problem !== undefined) return problem
    const tree = element('p:spTree', {}, [
      element('p:nvGrpSpPr', {}, [element('p:cNvPr', { id: 1, name: '' }), element('p:cNvGrpSpPr'), element('p:nvPr')]),
      element('p:grpSpPr'),
      ...drawn.shapes,
    ])
    const sheet = element('p:sld', { ...spaces, ...(slide.isHidden ? { show: false } : {}) }, [
      element('p:cSld', { name: slide.name }, [behind(slide.state.background, leftOut), tree]),
      element('p:clrMapOvr', {}, [element('a:masterClrMapping')]),
    ])
    put(`ppt/slides/slide${index + 1}.xml`, writeXml(sheet))
    put(
      `ppt/slides/_rels/slide${index + 1}.xml.rels`,
      links([{ id: 'rId1', kind: 'slideLayout', to: '../slideLayouts/slideLayout1.xml' }, ...drawn.links]),
    )
  }
  for (const [data, name] of media) files.push({ name: `ppt/media/${name}`, bytes: fromBase64(data) })
  return { bytes: await zip(files), leftOut: [...leftOut] }
}

/** PowerPoint has patterns of its own, which are finer than the ones here. */
const patternNames = { dots: 'dotGrid', lines: 'ltHorz', squares: 'lgGrid' } as const
function behind(background: Background | undefined, leftOut: Set<string>): Element | undefined {
  if (background === undefined) return undefined
  const { colour = '#ffffff', pattern = 'plain' } = background,
    solid = (hex: string) => element('a:srgbClr', { val: hex.slice(1).toUpperCase() })
  if (pattern !== 'plain') leftOut.add('The dots or lines of the background are finer in PowerPoint')
  const fill =
    pattern === 'plain'
      ? element('a:solidFill', {}, [solid(colour)])
      : element('a:pattFill', { prst: patternNames[pattern] }, [
          element('a:fgClr', {}, [solid(patternColour(colour))]),
          element('a:bgClr', {}, [solid(colour)]),
        ])
  return element('p:bg', {}, [element('p:bgPr', {}, [fill, element('a:effectLst')])])
}

interface Box extends Point {
  readonly width: number
  readonly height: number
  readonly degrees?: number | undefined
  readonly flipX?: boolean | undefined
  readonly flipY?: boolean | undefined
}
interface Words {
  readonly text: string
  /** The same text where parts of it look different, line by line. */
  readonly parts?: readonly (readonly Part[])[]
  readonly link?: string | undefined
  readonly size: number
  readonly colour: string
  readonly font?: string | undefined
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean | undefined
  readonly strike?: boolean | undefined
  readonly align?: Style['align']
  readonly vertical?: Style['verticalAlign']
  readonly list?: Style['list']
  /** The room between the text and the box around it. */
  readonly inside?:
    | { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
    | undefined
  readonly stays?: boolean
}
type Heads = Pick<Route['look'], 'fromHead' | 'toHead'>
interface Line extends Partial<Heads> {
  readonly colour: string
  readonly width: number
  readonly dash?: 'solid' | 'dashed' | 'dotted' | 'dashDot'
  readonly round?: boolean
}
interface Hold {
  readonly id: number
  readonly index: number
}
/** PowerPoint has only filled heads. It has no bar, cross or crow’s foot. */
const heads: Readonly<Record<Heads['toHead'], string | undefined>> = {
  none: undefined,
  arrow: 'arrow',
  triangle: 'triangle',
  triangleOpen: 'triangle',
  circle: 'oval',
  circleOpen: 'oval',
  diamond: 'diamond',
  diamondOpen: 'diamond',
  bar: undefined,
  bars: undefined,
  cross: undefined,
  one: undefined,
  many: undefined,
  zeroOrOne: undefined,
  oneOrMany: undefined,
  zeroOrMany: undefined,
}

/** Heads that are drawn next to the line. */
const ownHeads: ReadonlySet<Heads['toHead']> = new Set([
  ...(['bars', 'cross', 'one', 'many', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'] as const),
])

/** The size whose heads come closest to those of the board. PowerPoint draws none for a line below two points. */
function headSize(width: number, shown: number): 'sm' | 'med' | 'lg' {
  const wanted = (5 * Math.max(width, 2) * shown) / width,
    unit = Math.max(shown, 8 / 3),
    off = (times: number) => Math.abs(times * unit - wanted)
  return off(5) <= off(3) ? 'lg' : off(3) <= off(2) ? 'med' : 'sm'
}

class Slide {
  readonly shapes: Element[] = []
  readonly links: Link[] = []
  readonly #fonts: FontBook
  readonly #media: Map<string, string>
  readonly #leftOut: Set<string>
  readonly #scale: number
  readonly #left: number
  readonly #top: number
  /** The shape of each frame, for the connectors that hold on to it. */
  readonly #shapeOf = new Map<string, { readonly id: number; readonly frame: Placed }>()
  #last = 1
  /** How solid the frame is that is being drawn, and the link on it. */
  #solidity = 1
  #link: string | undefined
  constructor(area: Area, larger: number, fonts: FontBook, media: Map<string, string>, leftOut: Set<string>) {
    const { x, y, width, height } = area,
      wide = (slideWidth * larger) / perUnit,
      high = (slideHeight * larger) / perUnit
    this.#fonts = fonts
    this.#media = media
    this.#leftOut = leftOut
    this.#scale = fits(area) * larger
    this.#left = (wide - width * this.#scale) / 2 - x * this.#scale
    this.#top = (high - height * this.#scale) / 2 - y * this.#scale
  }

  fill(state: BoardReader): Refusal | undefined {
    for (const frame of scene(state)) {
      this.#solidity = frame.style?.opacity ?? 1
      this.#link = this.#address(frame.artwork?.kind === 'link' ? frame.artwork.address : frame.link)
      const from = this.shapes.length
      this.#frame(frame)
      this.#describe(frame, from)
      if (frame.paint !== null) this.#extras(frame)
    }
    this.#solidity = 1
    this.#link = undefined
    // Above all frames and below the lines, as on the screen.
    for (const frame of scene(state)) if (frame.branches !== undefined) this.#map(frame)
    const lines = routes(state)
    if (isRefusal(lines)) return lines
    for (const line of lines) this.#connector(line, state)
    return undefined
  }

  /** Puts the description on the one of its shapes that shows what it is about: a table or chart lies on its frame. */
  #describe(frame: Placed, from: number): void {
    const alt = altOf(frame),
      at = contentName(frame) === undefined ? from : this.shapes.length - 1,
      shape = this.shapes[at]
    if (alt === undefined || shape === undefined || at < from) return
    this.shapes[at] = mapElements(shape, (one) =>
      one.name === 'p:cNvPr' && one === elementsOf(elementsOf(shape)[0] ?? one)[0]
        ? withAttributes(one, { descr: alt })
        : one,
    )
  }
  #frame(frame: Placed): void {
    const { paint, x, y, width, height, artwork, matrix } = frame
    if (paint === null) return
    const look = frame.style ?? plain,
      degrees = look.degrees ?? 0,
      box = { x, y, width, height, degrees },
      flips = { flipX: look.flipX, flipY: look.flipY }
    if (degrees === 0 && (paint.right - paint.left < width - 0.01 || paint.bottom - paint.top < height - 0.01))
      this.#leftOut.add('Content that a frame cuts off on the board shows completely in PowerPoint')
    const name = frame.label.split('\n')[0]?.slice(0, 60) || 'Shape'
    const id = this.#next()
    this.#shapeOf.set(frame.id, { id, frame })
    if (artwork?.kind === 'picture') {
      this.shapes.push(this.#picture(id, name, { ...box, ...flips }, artwork))
      return
    }
    if (artwork?.kind === 'ink') {
      this.shapes.push(this.#stroked(id, { ...box, ...flips }, artwork))
      return
    }
    if (artwork?.kind === 'link') {
      const marks = artworkPaint(frame).map(
        ({ name: tag, attributes: at, children: [text] }) =>
          ({ tag, at, ...(typeof text === 'string' ? { text } : {}) }) as Mark,
      )
      this.shapes.push(this.#marks(name, box, marks))
      return
    }
    const isSequence = frame.entity === 'sequence',
      marks = matrix !== undefined && matrix.plot === undefined ? [] : contentMarks(frame)
    const isTitled = titleHeight(frame) > 0,
      face = this.#face(frame),
      kind: ShapeKind = shapeKinds[look.preset],
      border = borderOf(look),
      // A table has the border itself, because its rows can grow in PowerPoint.
      isTable = matrix !== undefined && matrix.plot === undefined,
      label = marks !== undefined || isTitled ? undefined : this.#label(frame),
      // PowerPoint would turn the words of a shape upside down with it.
      isApart = look.flipY === true && label !== undefined && label.words.text.trim() !== '',
      isLane = frame.lane !== undefined
    this.shapes.push(
      this.#shape(
        id,
        name,
        { ...turnedWith(box, face.box), ...flips },
        look.outline === undefined
          ? preset(kind.drawn, adjustOf(look.preset, width, height, contentName(frame) !== undefined))
          : outlined(look.outline),
        look.fill,
        isTable && degrees === 0 ? undefined : border,
        isApart || isLane ? undefined : label?.words,
      ),
    )
    if (isLane) {
      const at = turnedWith(box, { x, y, ...laneHead(frame) }),
        line = border ?? headLine
      this.shapes.push(
        this.#shape(this.#next(), `${name} heading`, at, preset('rect'), headFill(look.fill), line, label?.words),
      )
    }
    if (isApart) {
      const at = turnedWith(box, { ...label.area, x: x + label.area.x, y: y + label.area.y }),
        words = { ...label.words, inside: undefined }
      this.shapes.push(this.#shape(this.#next(), `${name} text`, at, preset('rect'), undefined, undefined, words))
    }
    if (isTitled && marks === undefined && frame.label.trim() !== '')
      this.shapes.push(this.#title(name, box, frame, look))
    if (isSequence && height > 40)
      this.#straight(
        { x: x + width / 2, y: y + 40 },
        { x: x + width / 2, y: y + height },
        { colour: look.colour, width: 1, dash: 'dashed' },
      )
    if (matrix !== undefined && matrix.plot === undefined) {
      if (degrees !== 0) this.#leftOut.add('A turned table stands straight in PowerPoint')
      if (this.#link !== undefined) this.#leftOut.add('The link on a table')
      this.shapes.push(this.#table(name, x, y, matrix, frame.style, degrees === 0 ? border : undefined))
    } else if (frame.formula !== undefined) this.#formula(box, frame.formula, marks ?? [])
    else if (marks !== undefined && marks.length > 0) {
      if (frame.calendar !== undefined || frame.chart !== undefined || matrix !== undefined)
        this.#leftOut.add('Charts and schedules are groups of shapes in PowerPoint, not charts with data')
      this.shapes.push(this.#marks(name, box, marks))
    }
  }
  #map(frame: Placed): void {
    const font = frame.style?.font,
      everything = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
    // The sides of a frame, and of a rounded rectangle, that lines go out of and into. So they follow a branch that is moved.
    const sides = {
      right: { side: 'right', out: 3, into: 1 },
      left: { side: 'left', out: 1, into: 3 },
      down: { side: 'bottom', out: 2, into: 0 },
    } as const
    for (const { node, preview, visible, points, look, badge } of mapDiagram(frame, everything)) {
      const [start, second, third, end] = points
      if (!visible || start === undefined) continue
      const box = { x: node.x - 84, y: node.y - 26, width: 168, height: 52 },
        { side, out, into } = sides[node.way],
        from = node.parent === null ? undefined : this.#branches.get(node.parent),
        id = this.#next()
      this.#branches.set(node.id, id)
      const isCurved = frame.mapStyle?.line === 'curved' && second && third && end
      this.#line(
        this.#next(),
        'Branch line',
        isCurved ? { curve: [start, second, third, end] } : points,
        { colour: look.stroke, width: 2, toHead: 'triangle' },
        {
          start: from === undefined ? this.#site({ id: frame.id, side }, start) : { id: from, index: out },
          end: { id, index: into },
        },
      )
      this.shapes.push(
        this.#shape(
          id,
          preview,
          box,
          preset('roundRect'),
          look.fill,
          { colour: look.stroke, width: 1 },
          { text: node.label, size: 13, colour: look.ink, font, ...(node.bold === true ? { bold: true } : {}) },
        ),
      )
      if (badge === undefined) continue
      const { x, y, width, height } = badge.box
      this.shapes.push(
        this.#shape(
          this.#next(),
          `${badge.says} folded into ${preview}`,
          { x: node.x + x, y: node.y + y, width, height },
          preset('roundRect', { adj: 50_000 }),
          look.stroke,
          undefined,
          { text: badge.says, size: 12, colour: look.onStroke, font },
        ),
      )
    }
  }
  readonly #branches = new Map<string, number>()

  /** The box of a shape without its label. On a board the border does not reach over the edge of the frame. */
  #face({ x, y, width, height, style, entity }: Placed): { readonly box: Box; readonly inset: number } {
    const look = style ?? plain,
      high = entity === 'sequence' ? Math.min(40, height) : height,
      inset = Math.min((borderOf(look)?.width ?? 0) / 2, width / 4, high / 4),
      kind: ShapeKind = shapeKinds[look.preset],
      tall = (high - 2 * inset) * (kind.tall ?? 1),
      // The tail of a callout is above it when it is upside down.
      top = look.flipY === true ? high - inset - tall : inset
    const box = { x: x + inset, y: y + top, width: width - 2 * inset, height: tall }
    return { box, inset }
  }
  /**
   * PowerPoint breaks the lines of our fonts where a board does. Letters that they do not have are drawn there in
   * another font, so their lines are written down, with \v between the lines of one paragraph.
   */
  #parts(frame: Placed): readonly (readonly Part[])[] {
    const { layout } = labelLayout(frame, this.#fonts),
      paragraphs = labelParts(frame)
    if (layout.notExact.length === 0) return paragraphs
    const all = [...new Set(layout.lines.map(({ laid }) => laid))]
    return paragraphs.map((parts, i) => {
      const starts = layout.lines.flatMap(({ line, laid }) => (laid === all[i] && line.from > 0 ? [line.from] : []))
      let from = 0
      return parts.map((part) => {
        const cuts = starts.filter((at) => at >= from && at < from + part.text.length).map((at) => at - from),
          pieces = [0, ...cuts].map((at, k) => part.text.slice(at, cuts[k]))
        from += part.text.length
        return { ...part, text: pieces.map((text, k) => (k < cuts.length ? text.trimEnd() : text)).join('\v') }
      })
    })
  }
  /** The words of a frame, and the box in the frame that they stand in. */
  #label(frame: Placed): { readonly words: Words; readonly area: Box } {
    const { label, entity } = frame,
      { width, height } = frame.lane === undefined ? frame : laneHead(frame),
      { look, frame: box, family, align, vertical, isListed } = labelPlace(frame, this.#fonts)
    const { text } = shapeIn(look, width, entity === 'sequence' ? Math.min(40, height) : height, borderOf(look)?.width)
    // The items of a list start below each other on a board, wherever the list as a whole is.
    const starts =
      !isListed || align === 'left' ? [] : labelMarks(frame, this.#fonts).marks.map(({ at }) => Number(at.x ?? 0))
    const left = Math.max(box.x, starts.length === 0 ? 0 : Math.min(...starts))
    const area = { x: left, y: box.y, width: box.x + box.width - left, height: box.height }
    const words = {
      text: label,
      parts: this.#parts(frame),
      size: look.size,
      colour: look.colour,
      font: family,
      align: isListed ? 'left' : align,
      vertical,
      list: isListed ? look.list : undefined,
      inside: {
        left: left - text.x,
        top: box.y - text.y,
        right: text.x + text.width - box.x - box.width,
        bottom: text.y + text.height - box.y - box.height,
      },
    }
    return { words, area }
  }
  /** What is drawn over a frame, each part as a shape of its own. */
  #extras(frame: Placed): void {
    const extras = frameExtras(frame, this.#fonts),
      language = languageMark(frame, this.#fonts)
    if (extras.length > 0) this.#leftOut.add('Tags and reactions are shapes of their own in PowerPoint')
    const { x, y, width, height, style } = frame,
      marks = language === undefined ? extras : [...extras, language]
    if (marks.length === 0) return
    const name = extras.length === 0 ? 'Language of the code' : 'Tags and reactions'
    this.shapes.push(this.#marks(name, { x, y, width, height, degrees: style?.degrees ?? 0 }, marks))
  }
  /** The title of a section stands above it, so it is a text of its own. */
  #title(name: string, frame: Box, item: Placed, look: Style): Element {
    const above = titleHeight({ style: look }),
      { size, colour, font, align = 'left' } = look
    const box = turnedWith(frame, { x: frame.x, y: frame.y - above, width: frame.width, height: above - 4 })
    return this.#shape(this.#next(), `${name} title`, box, preset('rect'), undefined, undefined, {
      ...{ text: item.label, parts: labelParts(item), size, colour, font, align },
      vertical: 'bottom',
    })
  }
  #stroked(id: number, box: Box, { samples, width, colour, smooth, highlighter }: Ink): Element {
    const pressure = samples.reduce((sum, sample) => sum + sample.pressure, 0) / samples.length
    if (samples.some((sample) => Math.abs(sample.pressure - pressure) > 0.05))
      this.#leftOut.add('Pen strokes have the same width from end to end in PowerPoint')
    if (highlighter === true) this.#solidity *= highlighterOpacity
    const even = samples.map((sample) => ({ ...sample, pressure: 1 })),
      path =
        smooth === true
          ? segments(even, 1, colour, true)
              .map(({ path }) => path)
              .join('')
          : through(even)
    return this.#shape(id, 'Pen stroke', box, this.#path(path, box.width, box.height), undefined, {
      colour,
      width: width * pressure,
      round: true,
    })
  }

  #connector(line: Route, state: BoardReader): void {
    const edge = connectorAt(state, line.id)
    const { look, points, origin } = line,
      first = points[0],
      last = points.at(-1)
    if (edge === undefined || first === undefined || last === undefined) return
    const { colour, width, dash, fromHead, toHead } = look,
      solidity = this.#solidity
    this.#solidity *= look.opacity
    for (const head of [fromHead, toHead])
      if (head.endsWith('Open')) this.#leftOut.add('The hollow head of a line is filled in PowerPoint')
    this.#line(
      this.#next(),
      edge.label.split('\n')[0]?.slice(0, 60) || 'Connector',
      line,
      { colour, width, dash, fromHead, toHead },
      { start: this.#site(edge.from, first), end: this.#site(edge.to, last) },
    )
    for (const [head, tip, near] of [
      [fromHead, first, points[1]],
      [toHead, last, points.at(-2)],
    ] as const) {
      if (head !== 'bar' || near === undefined) continue
      this.#leftOut.add('The bar at the end of a line is a line of its own in PowerPoint')
      const long = Math.hypot(near.x - tip.x, near.y - tip.y) || 1,
        x = ((near.y - tip.y) / long) * width * 2.5,
        y = ((near.x - tip.x) / long) * width * 2.5
      this.#straight({ x: tip.x + x, y: tip.y - y }, { x: tip.x - x, y: tip.y + y }, { colour, width })
    }
    // The heads that are drawn are in the same order as those that are asked for: the end and then the start.
    for (const [at, head] of [toHead, fromHead].filter((head) => head !== 'none').entries()) {
      const drawn = line.arrow.heads[at]
      if (!ownHeads.has(head) || drawn === undefined) continue
      this.#leftOut.add('A cross, two bars or a crow’s foot at the end of a line is a drawing of its own in PowerPoint')
      this.shapes.push(this.#head(drawn, origin, { colour, width }))
    }
    this.#solidity = solidity
    for (const { x, y, text } of semanticLabels(line))
      this.shapes.push(this.#text({ x: x + origin.x, y: y + origin.y }, { text, size: 12, colour: ink }, paper))
    if (look.flow !== undefined) this.#leftOut.add('The dots that move along a line do not show in PowerPoint')
    for (const label of labelsOf(line)) {
      const words = { text: label.text, size: look.labelSize, colour: look.labelColour },
        count = label.text.split('\n').length
      this.shapes.push(
        this.#text(
          { x: label.x, y: label.y + (0.355 - (count - 1) * 0.575) * words.size },
          words,
          look.labelFill ?? paper,
        ),
      )
    }
  }
  #head({ path, look }: DrawnHead, origin: Point, line: Line): Element {
    const numbers = (path.match(/-?[\d.]+/g) ?? []).map(Number),
      xs = numbers.filter((_, at) => at % 2 === 0),
      ys = numbers.filter((_, at) => at % 2 === 1),
      [x, y] = [Math.min(...xs), Math.min(...ys)]
    const box = {
      ...{ x: x + origin.x, y: y + origin.y },
      ...{ width: Math.max(1, Math.max(...xs) - x), height: Math.max(1, Math.max(...ys) - y) },
    }
    let at = 0
    const inBox = path.replaceAll(/-?[\d.]+/g, (n) => String(Number(n) - (at++ % 2 === 0 ? x : y)))
    return this.#shape(
      this.#next(),
      'Line head',
      box,
      this.#path(inBox, box.width, box.height),
      look === 'open' ? paper : undefined,
      line,
    )
  }
  /**
   * The point of this shape that the line touches, if PowerPoint lets a line hold on there. Where several lines share a
   * side, each ends beside that point and still holds on to it.
   */
  #site(end: End, at: Point): Hold | undefined {
    const known = 'id' in end ? this.#shapeOf.get(end.id) : undefined
    // A shape of its own has no such points.
    if (known === undefined || known.frame.style?.outline !== undefined) return undefined
    const { frame } = known,
      { box, inset } = this.#face(frame),
      kind: ShapeKind = shapeKinds[frame.style?.preset ?? 'rect']
    const { flipX, flipY } = frame.style ?? {}
    const sites = shapePath(kind.drawn, box.width, box.height, kind.adjust)?.connections ?? []
    const beside =
      (frame.style?.degrees ?? 0) === 0 && 'side' in end && end.side === 'auto'
        ? Math.min(Math.abs(at.x - box.x - box.width / 2), Math.abs(at.y - box.y - box.height / 2))
        : 0
    let index = 0,
      best = Infinity
    for (const [place, site] of sites.entries()) {
      const far = Math.hypot(
        box.x + (flipX ? box.width - site.x : site.x) - at.x,
        box.y + (flipY ? box.height - site.y : site.y) - at.y,
      )
      if (far < best) {
        best = far
        index = place
      }
    }
    return best > 1 + inset + 2 * beside ? undefined : { id: known.id, index }
  }

  #next(): number {
    return ++this.#last
  }
  #size(units: number): number {
    return Math.max(0, Math.round(units * this.#scale * perUnit))
  }
  #place(box: Box, tag = 'a:xfrm', inside: readonly Element[] = []): Element {
    const turn = ((box.degrees ?? 0) % 360) * 60_000
    return element(
      tag,
      {
        ...(turn === 0 ? {} : { rot: Math.round(turn) }),
        ...(box.flipX === true ? { flipH: true } : {}),
        ...(box.flipY === true ? { flipV: true } : {}),
      },
      [
        element('a:off', {
          x: Math.round((this.#left + box.x * this.#scale) * perUnit),
          y: Math.round((this.#top + box.y * this.#scale) * perUnit),
        }),
        element('a:ext', { cx: this.#size(box.width), cy: this.#size(box.height) }),
        ...inside,
      ],
    )
  }
  #colour(colour: string): Element {
    const see = this.#solidity < 1 ? [element('a:alpha', { val: Math.round(this.#solidity * 100_000) })] : []
    return element('a:solidFill', {}, [element('a:srgbClr', { val: colour.slice(1).toUpperCase() }, see)])
  }
  #stroke({ colour, width, dash = 'solid', round, fromHead, toHead }: Line, tag = 'a:ln'): Element {
    const size = headSize(width, width * this.#scale)
    const head = (end: string, kind: Heads['toHead'] | undefined) => {
      const type = heads[kind ?? 'none']
      return type === undefined ? [] : [element(end, { type, w: size, len: size })]
    }
    return element(
      tag,
      { w: Math.max(1, this.#size(width)), ...(round === true || dash === 'dotted' ? { cap: 'rnd' } : {}) },
      [
        this.#colour(colour),
        ...(dash === 'solid'
          ? []
          : [element('a:prstDash', { val: { dashed: 'dash', dotted: 'sysDot', dashDot: 'dashDot' }[dash] })]),
        element('a:round'),
        ...head('a:headEnd', fromHead),
        ...head('a:tailEnd', toHead),
      ],
    )
  }
  #run({ text, size, colour, font = 'Arial', bold = false, italic = false, underline, strike, link }: Words) {
    if (font === 'DejaVu Sans')
      this.#leftOut.add('DejaVu Sans shows as another font on a computer that does not have it')
    const points = Math.round(size * this.#scale * 75),
      about = {
        lang: 'en-US',
        sz: Math.min(400_000, Math.max(100, points)),
        b: bold,
        i: italic,
        ...(underline === true ? { u: 'sng' } : {}),
        ...(strike === true ? { strike: 'sngStrike' } : {}),
        dirty: false,
      }
    // An empty line is as high as its letters would be.
    if (text === '') return element('a:endParaRPr', about)
    if (link !== undefined && underline === false)
      this.#leftOut.add('PowerPoint draws a line under every link in a text')
    const look = [this.#colour(colour), element('a:latin', { typeface: font })],
      to = this.#address(link)
    return element('a:r', {}, [
      element('a:rPr', about, to === undefined ? look : [...look, this.#linked(to)]),
      element('a:t', {}, [text]),
    ])
  }
  /** PowerPoint refuses a whole file with an address that is not written as addresses are. */
  #address(link: string | undefined): string | undefined {
    if (link === undefined) return undefined
    if (URL.canParse(link)) return new URL(link).href
    this.#leftOut.add('A link does not work in PowerPoint')
    return undefined
  }
  /** A link in a text, in the colour that the text has and not in the one of the theme. */
  #linked(to: string): Element {
    const colour = element('ahyp:hlinkClr', {
      'xmlns:ahyp': 'http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor',
      val: 'tx',
    })
    return element('a:hlinkClick', { 'r:id': this.#relation({ kind: 'hyperlink', to, isOutside: true }) }, [
      element('a:extLst', {}, [element('a:ext', { uri: '{A12FA001-AC4F-418D-AE19-62706E023703}' }, [colour])]),
    ])
  }
  #words(words: Words, tag: 'p:txBody' | 'a:txBody' = 'p:txBody'): Element {
    const { left = 0, top = 0, right = 0, bottom = 0 } = words.inside ?? {},
      lines: readonly (readonly Pick<Words, 'text'>[])[] =
        words.parts ?? words.text.split(/\r\n?|\n/).map((text) => (text === '' ? [] : [{ text }]))
    const inside =
      tag === 'a:txBody'
        ? {}
        : {
            wrap: words.stays === true ? 'none' : 'square',
            lIns: this.#size(left),
            tIns: this.#size(top),
            rIns: this.#size(right),
            bIns: this.#size(bottom),
            anchor: { top: 't', middle: 'ctr', bottom: 'b' }[words.vertical ?? 'middle'],
          }
    const algn = { left: 'l', center: 'ctr', right: 'r' }[words.align ?? 'center'],
      indent = this.#size(words.size * (words.list === 'numbers' ? 1 + 0.56 * String(lines.length).length : 1.2))
    let number = 0,
      isAfterGap = false
    const about = (text: string): Element => {
      if (words.list === undefined) return element('a:pPr', { algn })
      const isGap = text.trim() === '',
        at = { marL: indent, indent: isGap ? 0 : -indent, algn }
      if (isGap) {
        isAfterGap = true
        return element('a:pPr', at, [element('a:buNone')])
      }
      number++
      const start = isAfterGap ? { startAt: number } : {}
      isAfterGap = false
      return element('a:pPr', at, [
        element('a:buFont', { typeface: words.font ?? 'Arial' }),
        words.list === 'numbers'
          ? element('a:buAutoNum', { type: 'arabicPeriod', ...start })
          : element('a:buChar', { char: '\u2022' }),
      ])
    }
    return element(tag, {}, [
      element('a:bodyPr', inside),
      element('a:lstStyle'),
      ...lines.map((parts) =>
        element('a:p', {}, [
          about(parts.map(({ text }) => text).join('')),
          ...(parts.length === 0 && words.text !== '' ? [{ text: '' }] : parts).flatMap((part) =>
            part.text
              .split('\v')
              .flatMap((text, i) => [
                ...(i === 0 ? [] : [element('a:br')]),
                ...(i > 0 && text === '' ? [] : [this.#run({ ...words, ...part, text })]),
              ]),
          ),
        ]),
      ),
    ])
  }
  /** What a person can click or hear about a shape. */
  #about(id: number, name: string, descr?: string): Element {
    const to = this.#link
    if (to === undefined) return element('p:cNvPr', { id, name, descr })
    return element('p:cNvPr', { id, name, descr }, [
      element('a:hlinkClick', { 'r:id': this.#relation({ kind: 'hyperlink', to, isOutside: true }) }),
    ])
  }
  #relation(link: Omit<Link, 'id'>): string {
    const id = `rId${this.links.length + 2}`
    this.links.push({ ...link, id })
    return id
  }
  #shape(
    id: number,
    name: string,
    box: Box,
    form: Element,
    fill: string | undefined,
    line: Line | undefined,
    words?: Words,
    descr?: string,
  ): Element {
    return element('p:sp', {}, [
      element('p:nvSpPr', {}, [this.#about(id, name, descr), element('p:cNvSpPr'), element('p:nvPr')]),
      element('p:spPr', {}, [
        this.#place(box),
        form,
        fill === undefined || fill === 'none' ? element('a:noFill') : this.#colour(fill),
        line === undefined ? element('a:ln', {}, [element('a:noFill')]) : this.#stroke(line),
      ]),
      this.#words(words ?? { text: '', size: 14, colour: ink }),
    ])
  }
  /** Text by itself. Like SVG text it has a point on its base line instead of a box. */
  #text(at: Point, words: Words, fill?: string, degrees = 0): Element {
    const lines = words.text.split('\n'),
      font = { family: words.font ?? 'Arial', bold: words.bold === true, italic: false },
      width = Math.max(...lines.map((line) => this.#fonts.width(line, font))) * words.size + 2
    const left = words.align === 'left' ? at.x : words.align === 'right' ? at.x - width : at.x - width / 2
    const upright = { x: left, y: at.y - words.size * 0.93, width, height: words.size * 1.15 * lines.length },
      box = turnedWith({ ...at, width: 0, height: 0, degrees }, upright)
    const name = lines[0]?.slice(0, 60) || 'Text'
    return this.#shape(this.#next(), name, box, preset('rect'), fill, undefined, { ...words, stays: true })
  }
  /** A formula as one shape, with letters that the typesetter has no outline of as texts beside it. */
  #formula(box: Box, source: string, marks: readonly Mark[]): void {
    const outlines = marks.filter(({ tag }) => tag === 'path'),
      letters = marks.filter(({ tag }) => tag !== 'path'),
      form = this.#path(
        outlines.map(({ at }) => String(at.d)),
        box.width,
        box.height,
      )
    if (outlines.length > 0)
      this.shapes.push(
        this.#shape(this.#next(), 'Formula', box, form, String(outlines[0]?.at.fill), undefined, undefined, source),
      )
    if (letters.length > 0) this.shapes.push(this.#marks('Formula', box, letters))
  }
  /** A shape of its own from an SVG path, or from several that may lie over each other. */
  #path(d: string | readonly string[], width: number, height: number): Element {
    return customShape((typeof d === 'string' ? [d] : d).map((one) => this.#outline(one, width, height)))
  }
  #outline(d: string, width: number, height: number): Element {
    const known = pathSteps(d)
    if (known === undefined) this.#leftOut.add('A line of a kind that the PowerPoint export does not know is missing')
    const about = {
      w: String(this.#size(width)),
      h: String(this.#size(height)),
      fill: d.endsWith('Z') ? 'norm' : 'none',
    }
    return pathOf(known ?? [], about, this.#scale * perUnit)
  }
  #picture(id: number, name: string, box: Box, { data, type, corner, border, alt }: Picture): Element {
    const file = this.#media.get(data) ?? `image${this.#media.size + 1}.${type.slice('image/'.length)}`
    this.#media.set(data, file)
    const { width, height } = box,
      thick = Math.min(border?.width ?? 0, width / 2, height / 2),
      round = Math.max(0, Math.min(corner ?? 0, width / 2, height / 2) - thick / 2),
      // On a board the border lies inside the picture.
      inner = { ...box, x: box.x + thick / 2, y: box.y + thick / 2, width: width - thick, height: height - thick }
    const see = this.#solidity < 1 ? [element('a:alphaModFix', { amt: Math.round(this.#solidity * 100_000) })] : []
    return element('p:pic', {}, [
      element('p:nvPicPr', {}, [
        this.#about(id, name, alt ?? name),
        element('p:cNvPicPr', {}, [element('a:picLocks', { noChangeAspect: true })]),
        element('p:nvPr'),
      ]),
      element('p:blipFill', {}, [
        element('a:blip', { 'r:embed': this.#relation({ kind: 'image', to: `../media/${file}` }) }, see),
        element('a:stretch', {}, [element('a:fillRect')]),
      ]),
      element('p:spPr', {}, [
        this.#place(inner),
        round === 0 ? preset('rect') : preset('roundRect', { adj: roundness(round, inner) }),
        ...(border === undefined ? [] : [this.#stroke({ colour: border.colour, width: thick })]),
      ]),
    ])
  }
  #table(name: string, x: number, y: number, whole: Matrix, style: Style | undefined, outer: Line | undefined) {
    const { table: source, shown: table } = seenTable(whole),
      filter = filterSays(whole)
    if (source.rows.length < whole.rows.length)
      this.#leftOut.add('Rows that a filter takes out of sight are not on the slide')
    const looks = cellLooks(source, style),
      { ink, heading, rule, scale } = looks.palette
    const { columns, rows, faults } = table,
      { width, height } = tableSize(whole)
    const side = this.#size(8),
      first = table.heading === false ? 0 : -1,
      foot = rows.length + (filter === undefined ? 0 : 1)
    /** One that was chosen for the cell, then that of the frame around the table, then the usual thin one. */
    const border = (tag: string, colour: string, isOuter: boolean) => {
      if (colour !== rule && colour !== 'none') return this.#stroke({ colour, width: chosenLine }, tag)
      if (isOuter && outer !== undefined) return this.#stroke(outer, tag)
      return colour === 'none'
        ? element(tag, { w: Math.max(1, this.#size(1)) }, [element('a:noFill')])
        : this.#stroke({ colour, width: 1 }, tag)
    }
    const cell = (
      value: string | number | null,
      look: Partial<CellLook>,
      merged: Readonly<Record<string, number | boolean>> = {},
      isFault = false,
      [down, at]: readonly [down: number, at: number] = [0, 0],
      [left, right, above, below] = [rule, rule, rule, rule],
    ): Element =>
      element('a:tc', merged, [
        this.#words(
          {
            text: value === null ? '' : String(value),
            size: (look.size ?? 12) * scale,
            font: style?.font,
            colour: isFault ? faultColour : (look.colour ?? ink),
            bold: look.bold === true,
            italic: look.italic === true,
            underline: look.underline === true,
            align: look.align ?? (typeof value === 'number' ? 'right' : 'left'),
          },
          'a:txBody',
        ),
        element(
          'a:tcPr',
          {
            ...{ marL: side, marR: side, marT: 0, marB: 0 },
            anchor: { top: 't', middle: 'ctr', bottom: 'b' }[look.vertical ?? 'middle'],
          },
          [
            border('a:lnL', left ?? rule, at === 0),
            border('a:lnR', right ?? rule, at + Number(merged['gridSpan'] ?? 1) === columns.length),
            border('a:lnT', above ?? rule, down === first),
            border('a:lnB', below ?? rule, down + Number(merged['rowSpan'] ?? 1) === foot),
            look.fill === undefined ? element('a:noFill') : this.#colour(look.fill),
          ],
        ),
      ])
    const isCut = (value: string | number | null, wide: number, high: number, bold = false, size = 12): boolean =>
      wrapped(String(value ?? ''), cellRoom(wide), Infinity, size, bold).length > cellLines(high, size)
    /** A cell on its own, or the place of a merged one that starts here, or one that lies under it. */
    const cellAt = (down: number, at: number) => {
      const one = rows[down],
        block = blockAt(source, down, at),
        isFirst = block === undefined || (block.top === down && block.left === at),
        { width, height } =
          block === undefined ? { width: columns[at]?.width ?? 0, height: one?.height ?? 0 } : blockSize(source, block),
        { bold, size } = looks.at(down, at)
      const found = one?.cells[at] ?? null,
        isResult = typeof source.rows[down]?.cells[at] === 'object',
        words = isResult && typeof found === 'number' ? resultText(found, width, bold, size) : found
      const merged =
        block === undefined
          ? {}
          : {
              ...(block.right > block.left && at === block.left ? { gridSpan: block.right - block.left + 1 } : {}),
              ...(block.bottom > block.top && down === block.top ? { rowSpan: block.bottom - block.top + 1 } : {}),
              ...(at > block.left ? { hMerge: true } : {}),
              ...(down > block.top ? { vMerge: true } : {}),
            }
      // A merged cell has the lines of its far sides.
      const [last, end] = block !== undefined && isFirst ? [block.bottom, block.right] : [down, at]
      return { value: isFirst ? words : null, isNumber: typeof found === 'number', width, height, merged, last, end }
    }
    if (
      (table.heading !== false && columns.some(({ label, width }) => isCut(label, width, 0, true))) ||
      rows.some(({ cells }, down) =>
        cells.some((_, at) => {
          const { value, width, height } = cellAt(down, at)
          return isCut(value, width, height, false, looks.at(down, at).size)
        }),
      )
    )
      this.#leftOut.add('Text that a table cell cuts off on the board makes its row higher in PowerPoint')
    const row = (high: number, cells: readonly Element[]) => element('a:tr', { h: this.#size(high) }, cells)
    return element('p:graphicFrame', {}, [
      element('p:nvGraphicFramePr', {}, [
        element('p:cNvPr', { id: this.#next(), name }),
        element('p:cNvGraphicFramePr', {}, [element('a:graphicFrameLocks', { noGrp: true })]),
        element('p:nvPr'),
      ]),
      this.#place({ x, y, width, height }, 'p:xfrm'),
      element('a:graphic', {}, [
        element('a:graphicData', { uri: 'http://schemas.openxmlformats.org/drawingml/2006/table' }, [
          element('a:tbl', {}, [
            element('a:tblPr', {
              firstRow: table.heading !== false,
              ...(source.headingColumn === true ? { firstCol: true } : {}),
              ...(source.footer === true ? { lastRow: true } : {}),
              ...(source.stripes === true ? { bandRow: true } : {}),
            }),
            element(
              'a:tblGrid',
              {},
              columns.map((column) => element('a:gridCol', { w: this.#size(column.width) })),
            ),
            ...(table.heading === false
              ? []
              : [
                  row(
                    headingHeight,
                    columns.map((column, at) =>
                      cell(column.label, { fill: heading, bold: true, colour: lettersOn(heading, ink) }, {}, false, [
                        -1,
                        at,
                      ]),
                    ),
                  ),
                ]),
            ...rows.map((one, down) =>
              row(
                one.height,
                one.cells.map((_, at) => {
                  const { value, isNumber, merged, last, end } = cellAt(down, at),
                    look = looks.at(down, at)
                  return cell(
                    value,
                    isNumber ? { ...look, align: look.align ?? 'right' } : look,
                    merged,
                    faults.has(`${one.id}/${columns[at]?.id}`),
                    [down, at],
                    [
                      looks.before(down, at),
                      looks.before(down, end + 1),
                      looks.above(down, at),
                      looks.above(last + 1, at),
                    ],
                  )
                }),
              ),
            ),
            ...(filter === undefined
              ? []
              : [
                  row(
                    filterHeight,
                    columns.map((_, at) =>
                      at === 0
                        ? cell(filter, { size: 11, colour: looks.palette.soft }, { gridSpan: columns.length }, false, [
                            rows.length,
                            0,
                          ])
                        : cell(null, {}, { hMerge: true }),
                    ),
                  ),
                ]),
          ]),
        ]),
      ]),
    ])
  }
  #marks(name: string, box: Box, marks: readonly Mark[]): Element {
    const solidity = this.#solidity,
      inside = marks.map((mark) => {
        this.#solidity = solidity * Number(mark.at['fill-opacity'] ?? 1)
        return this.#mark(box, mark)
      })
    this.#solidity = solidity
    const whole = this.#place(box)
    const [from, size] = whole.children.filter((one) => typeof one !== 'string')
    return element('p:grpSp', {}, [
      element('p:nvGrpSpPr', {}, [
        element('p:cNvPr', { id: this.#next(), name }),
        element('p:cNvGrpSpPr'),
        element('p:nvPr'),
      ]),
      element('p:grpSpPr', {}, [
        this.#place(box, 'a:xfrm', [element('a:chOff', from?.attributes), element('a:chExt', size?.attributes)]),
      ]),
      ...inside,
    ])
  }

  #mark(box: Box, { tag, at, text }: Mark): Element {
    const n = (key: string): number => Number(at[key] ?? 0),
      said = (key: string): string | undefined => (at[key] === undefined ? undefined : String(at[key])),
      here = { x: box.x + n('x'), y: box.y + n('y') },
      fill = said('fill') === 'none' ? undefined : said('fill'),
      stroke = said('stroke')
    const line =
      stroke === undefined || stroke === 'none' ? undefined : { colour: stroke, width: n('stroke-width') || 1 }
    const drawn = (name: string, x: number, y: number, width: number, height: number, form: Element) =>
      this.#shape(this.#next(), name, { x: box.x + x, y: box.y + y, width, height }, form, fill, line)
    if (tag === 'text') {
      const solidity = this.#solidity
      this.#solidity *= Number(at.opacity ?? 1)
      const drawn = this.#text(
        here,
        {
          text: text ?? '',
          size: n('font-size'),
          colour: fill ?? ink,
          font: fontNames.find((name) => said('font-family')?.includes(name)),
          bold: said('font-weight') === 'bold',
          align: at['text-anchor'] === 'middle' ? 'center' : at['text-anchor'] === 'end' ? 'right' : 'left',
        },
        undefined,
        // Such as the title of an upright axis, which turns around its own point.
        Number(/^rotate\((-?[\d.]+)/.exec(said('transform') ?? '')?.[1] ?? 0),
      )
      this.#solidity = solidity
      return drawn
    }
    if (tag === 'rect') {
      const size = { width: n('width'), height: n('height') },
        form = n('rx') > 0 ? preset('roundRect', { adj: roundness(n('rx'), size) }) : preset('rect')
      return drawn('Bar', n('x'), n('y'), size.width, size.height, form)
    }
    if (tag === 'circle')
      return drawn('Point', n('cx') - n('r'), n('cy') - n('r'), 2 * n('r'), 2 * n('r'), preset('ellipse'))
    if (tag === 'path')
      return drawn('Shape', 0, 0, box.width, box.height, this.#path(said('d') ?? '', box.width, box.height))
    const points =
      tag === 'line'
        ? [
            { x: n('x1'), y: n('y1') },
            { x: n('x2'), y: n('y2') },
          ]
        : (said('points') ?? '').split(' ').map((pair) => {
            const [x = 0, y = 0] = pair.split(',').map(Number)
            return { x, y }
          })
    const { x, y, width, height } = around(points)
    return this.#shape(
      this.#next(),
      'Line',
      { x: box.x + x, y: box.y + y, width, height },
      this.#path(through(points, { x, y }), width, height),
      undefined,
      line,
    )
  }

  #straight(from: Point, to: Point, line: Line): void {
    this.#line(this.#next(), 'Line', [from, to], line)
  }
  /** A connector with the corners it has on the board. PowerPoint finds a new way once somebody moves an end. */
  #line(
    id: number,
    name: string,
    route: readonly Point[] | Route | { readonly curve: Curve },
    line: Line,
    holds: { readonly start?: Hold | undefined; readonly end?: Hold | undefined } = {},
  ): void {
    const hold = (tag: string, to: Hold | undefined) =>
      to === undefined ? undefined : element(tag, { id: to.id, idx: to.index })
    const { box, form } =
      'curve' in route
        ? this.#curves([route.curve], route.curve)
        : 'look' in route && route.look.line === 'curved'
          ? this.#curves(route.legs.map(curveOf), route.points)
          : this.#bends(
              corners('look' in route ? route.points : route),
              holds.start !== undefined || holds.end !== undefined,
            )
    // Programs find a way of their own for a connector whose form is not one of theirs. A drawn line stays as it is.
    if (form.name === 'a:custGeom') {
      if (holds.start !== undefined || holds.end !== undefined)
        this.#leftOut.add('A line with bends of its own does not move with its shapes in PowerPoint')
      this.shapes.push(this.#shape(id, name, box, form, undefined, line))
      return
    }
    this.shapes.push(
      element('p:cxnSp', {}, [
        element('p:nvCxnSpPr', {}, [
          this.#about(id, name),
          element('p:cNvCxnSpPr', {}, [hold('a:stCxn', holds.start), hold('a:endCxn', holds.end)]),
          element('p:nvPr'),
        ]),
        element('p:spPr', {}, [this.#place(box), form, this.#stroke(line)]),
      ]),
    )
  }
  /** A curve with a bend like one of PowerPoint is that one, so that it moves with its shapes. Others keep their form. */
  #curves(curves: readonly Curve[], points: readonly Point[]): { readonly box: Box; readonly form: Element } {
    const [first, second, third, last] = curves[0] ?? []
    if (curves.length === 1 && first && second && third && last) {
      const wide = last.x - first.x,
        high = last.y - first.y,
        out = { x: second.x - first.x, y: second.y - first.y },
        into = { x: last.x - third.x, y: last.y - third.y }
      const isLevel = (way: Point) => Math.abs(way.y) < 0.01 && way.x * wide > 0,
        isUpright = (way: Point) => Math.abs(way.x) < 0.01 && way.y * high > 0
      const kind =
        (isLevel(out) && isLevel(into)) || (isUpright(out) && isUpright(into))
          ? 'curvedConnector3'
          : (isLevel(out) && isUpright(into)) || (isUpright(out) && isLevel(into))
            ? 'curvedConnector2'
            : undefined
      if (kind !== undefined) return { box: placeOfBend(first, last, isUpright(out)), form: preset(kind) }
    }
    const box = around(points),
      said = ({ x, y }: Point) => `${x - box.x} ${y - box.y}`
    const path = curves.map(([, b, c, d]) => `C${said(b)} ${said(c)} ${said(d)}`).join('')
    return { box, form: this.#path(`M${said(points[0] ?? box)}${path}`, box.width, box.height) }
  }
  /** LibreOffice finds a way of its own for a bent connector, so one that holds on to nothing is a drawn line. */
  #bends(points: readonly Point[], isHeld: boolean): { readonly box: Box; readonly form: Element } {
    const first = points[0] ?? { x: 0, y: 0 },
      last = points.at(-1) ?? first,
      second = points[1] ?? last,
      count = points.length - 1
    if (count <= 1) return { box: placeOfBend(first, last, false), form: preset('straightConnector1') }
    const isSquare = points.every((point, i) => {
      const before = points[i - 1]
      return before === undefined || before.x === point.x || before.y === point.y
    })
    if (!isHeld || !isSquare || count > 5) {
      const box = around(points)
      return { box, form: this.#path(through(points, box), box.width, box.height) }
    }
    const isUpright = second.x === first.x,
      wide = last.x - first.x,
      high = last.y - first.y,
      along = Math.max(thinnest, Math.abs(isUpright ? high : wide)),
      across = Math.max(thinnest, Math.abs(isUpright ? wide : high))
    const forward = Math.sign(isUpright ? high : wide) || 1,
      sideways = Math.sign(isUpright ? wide : high) || 1
    const adjust = points.slice(2, -1).map((point, i) => {
      const isAlong = i % 2 === 0
      const from = isAlong === isUpright ? point.y - first.y : point.x - first.x
      return [
        `adj${i + 1}`,
        Math.round(((from * (isAlong ? forward : sideways)) / (isAlong ? along : across)) * 100_000),
      ]
    })
    return {
      box: placeOfBend(first, last, isUpright, thinnest),
      form: preset(`bentConnector${count}`, Object.fromEntries(adjust)),
    }
  }
}

/** The corners of a connector are shares of its box, so a box without width or height would lose them. */
const thinnest = 0.25

/** A bent or curved connector starts level. One that starts upright is the same shape turned by a quarter. */
function placeOfBend(first: Point, last: Point, isUpright: boolean, least = 0): Box {
  const wide = last.x - first.x,
    high = last.y - first.y,
    along = Math.max(least, Math.abs(isUpright ? high : wide)),
    across = Math.max(least, Math.abs(isUpright ? wide : high))
  if (!isUpright)
    return {
      x: Math.min(first.x, last.x),
      y: Math.min(first.y, last.y),
      width: along,
      height: across,
      flipX: wide < 0,
      flipY: high < 0,
    }
  return {
    x: (first.x + last.x) / 2 - along / 2,
    y: (first.y + last.y) / 2 - across / 2,
    width: along,
    height: across,
    degrees: 90,
    flipX: high < 0,
    flipY: wide > 0,
  }
}
type Curve = readonly [Point, Point, Point, Point]
/** The curve that a leg is drawn from, found again from its points at one and two thirds of the way. */
function curveOf(leg: readonly Point[]): Curve {
  const at = (share: number): Point => leg[Math.round((leg.length - 1) * share)] ?? { x: 0, y: 0 },
    [a, b, c, d] = [at(0), at(1 / 3), at(2 / 3), at(1)]
  const mix = (p: number, q: number, r: number, s: number): Point => ({
    x: (p * a.x + q * b.x + r * c.x + s * d.x) / 6,
    y: (p * a.y + q * b.y + r * c.y + s * d.y) / 6,
  })
  return [a, mix(-5, 18, -9, 2), mix(2, -9, 18, -5), d]
}
function around(points: readonly Point[]): Box {
  const xs = points.map(({ x }) => x),
    ys = points.map(({ y }) => y),
    x = xs.reduce((a, b) => Math.min(a, b), Infinity),
    y = ys.reduce((a, b) => Math.min(a, b), Infinity)
  return {
    x,
    y,
    width: xs.reduce((a, b) => Math.max(a, b), -Infinity) - x,
    height: ys.reduce((a, b) => Math.max(a, b), -Infinity) - y,
  }
}
const through = (points: readonly Point[], from: Point = { x: 0, y: 0 }): string =>
  points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x - from.x} ${y - from.y}`).join('')
/** A part of a turned frame. PowerPoint turns each shape around its own middle. */
function turnedWith(frame: Box, part: Box): Box {
  const degrees = frame.degrees ?? 0,
    x = part.x + part.width / 2 - frame.x - frame.width / 2,
    y = part.y + part.height / 2 - frame.y - frame.height / 2,
    c = cosine(degrees),
    s = sine(degrees)
  return {
    ...part,
    degrees,
    x: frame.x + frame.width / 2 + x * c - y * s - part.width / 2,
    y: frame.y + frame.height / 2 + x * s + y * c - part.height / 2,
  }
}
const roundness = (radius: number, { width, height }: Pick<Box, 'width' | 'height'>): number =>
  Math.round(Math.min(0.5, radius / Math.min(width, height)) * 100_000)
const preset = (name: string, adjust: Readonly<Record<string, number>> = {}): Element =>
  element('a:prstGeom', { prst: name }, [
    element(
      'a:avLst',
      {},
      Object.entries(adjust).map(([name, value]) => element('a:gd', { name, fmla: `val ${Math.round(value)}` })),
    ),
  ])

function pathOf(steps: readonly PathStep[], about: Attributes, scale: number): Element {
  const drawn = steps.map(({ kind, at }) =>
    element(
      pathNames[kind],
      {},
      Array.from({ length: at.length / 2 }, (_, i) =>
        element('a:pt', { x: Math.round((at[2 * i] ?? 0) * scale), y: Math.round((at[2 * i + 1] ?? 0) * scale) }),
      ),
    ),
  )
  return element('a:path', about, drawn)
}
const customShape = (paths: readonly Element[]): Element =>
  element('a:custGeom', {}, [
    ...['a:avLst', 'a:gdLst', 'a:ahLst', 'a:cxnLst'].map((name) => element(name)),
    element('a:rect', { l: '0', t: '0', r: 'r', b: 'b' }),
    element('a:pathLst', {}, paths),
  ])
const outlined = (outline: string): Element =>
  customShape([pathOf(pathSteps(outline) ?? [], { w: String(outlineBox), h: String(outlineBox) }, 1)])

/** The points where the line turns. */
function corners(route: readonly Point[]): readonly Point[] {
  const kept: Point[] = []
  for (const point of route) {
    const a = kept.at(-2),
      b = kept.at(-1)
    if (b !== undefined && b.x === point.x && b.y === point.y) continue
    if (a !== undefined && b !== undefined && ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y)))
      kept.pop()
    kept.push(point)
  }
  return kept
}
