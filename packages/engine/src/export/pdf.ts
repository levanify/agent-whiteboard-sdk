import type { FontBook } from '../drawing/fonts/font-book.ts'
import { rareFontFiles } from '../drawing/fonts/font-files.data.ts'
import { lackingSays } from '../drawing/fonts/lost-letters.ts'
import type { Instruction } from '../drawing/model/drawing.ts'
import { drawText, layoutText } from '../drawing/text/lay-text.ts'
import { plainParagraph, type TextRun } from '../drawing/text/paragraph.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { type Six, times, transformIn } from '../layout/transform.ts'
import { vectorOn } from '../layout/vector.ts'
import { fromBase64 } from '../xml/base64.ts'
import {
  attribute,
  child,
  type Element,
  elementsOf,
  everyElement,
  isElement,
  numberAt,
  textOf,
  withAttributes,
} from '../xml/element.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { readXml } from '../xml/read.ts'
import type { Pen, Sheet } from './part.ts'
import { pathSteps } from './path-steps.ts'
import { PdfFile, putFont, putPicture, short, type UsedFont, unicode } from './pdf-file.ts'

export interface Exported {
  readonly bytes: Uint8Array<ArrayBuffer>
  /** What does not look as it does on the board, in words for a person. */
  readonly leftOut: readonly string[]
}

/** A point is 1/72 inch and a board unit is 1/96 inch, as in a browser. */
const point = 0.75
/** The longest side that every program opens: 200 inches. */
const longest = 14_400
/** Farther out than anything on a page. */
const far = 100_000_000

/** Draws each page as the SVG export does, with lines and text that stay sharp and can be searched. */
export async function pdfOn(pages: readonly Sheet[], title: string, pen: Pen): Promise<Exported | Refusal> {
  if (pages.length === 0) return refuse('invalid', 'Choose something to export')
  const file = new PdfFile(),
    used = new Used(),
    leftOut = new Set<string>()
  const list = file.keep(),
    shared = file.keep(),
    ids: number[] = []
  for (const { state, area } of pages) {
    const drawn = vectorOn(state, area, pen.fonts, pen.today)
    if (isRefusal(drawn)) return drawn
    for (const warning of drawn.warnings) leftOut.add(warning)
    const scale = Math.min(point, longest / area.width, longest / area.height),
      width = short(Math.max(3, area.width * scale)),
      height = short(Math.max(3, area.height * scale))
    const start: Six = [scale, 0, 0, -scale, 0, area.height * scale],
      svg = textOfBytes(drawn.bytes),
      page = new Page(readXml(svg), start, await pen.fonts.toDraw(svg), used)
    const marks = `${start.map(short).join(' ')} cm\n${page.marks()}`,
      places = page.links.map(({ to, corners: [left, bottom, right, top] }) => {
        const box = [
          Math.max(0, left),
          Math.max(0, bottom),
          Math.min(Number(width), right),
          Math.min(Number(height), top),
        ]
        return `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${box.map(short).join(' ')}] /A << /S /URI /URI (${to.replaceAll(/[\\()]/g, '\\$&')}) >> >>`
      })
    for (const warning of page.leftOut) leftOut.add(warning)
    const contents = await file.packed('', bytesOfText(marks))
    ids.push(
      file.add(
        `<< /Type /Page /Parent ${list} 0 R /MediaBox [0 0 ${width} ${height}] /Resources ${shared} 0 R /Contents ${contents} 0 R${places.length === 0 ? '' : ` /Annots [${places.join(' ')}]`} >>`,
      ),
    )
  }
  if (used.missing.size > 0) leftOut.add(lackingSays([...used.missing]))
  const named: Record<'Font' | 'XObject' | 'ExtGState', string[]> = { Font: [], XObject: [], ExtGState: [] }
  for (const [index, font] of [...used.fonts.values()].entries())
    named.Font.push(`/${font.name} ${await putFont(file, font, index)} 0 R`)
  for (const [address, name] of used.pictures) {
    const id = await putPicture(file, fromBase64(address.slice(address.indexOf(',') + 1)))
    if (id === undefined) leftOut.add('A picture that this export cannot read shows as an empty place')
    named.XObject.push(
      `/${name} ${id ?? file.stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', new Uint8Array())} 0 R`,
    )
  }
  for (const [index, marks] of used.layers.entries()) {
    const about = `/Type /XObject /Subtype /Form /BBox [${-far} ${-far} ${far} ${far}] /Resources ${shared} 0 R /Group << /S /Transparency >>`
    named.XObject.push(`/L${index} ${await file.packed(about, bytesOfText(marks))} 0 R`)
  }
  for (const [solid, name] of used.solid) named.ExtGState.push(`/${name} << /ca ${solid} /CA ${solid} >>`)
  file.put(
    shared,
    `<< ${Object.entries(named)
      .map(([kind, all]) => `/${kind} << ${all.join(' ')} >>`)
      .join(' ')} >>`,
  )
  file.put(list, `<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /Count ${ids.length} >>`)
  const root = file.add(`<< /Type /Catalog /Pages ${list} 0 R >>`)
  return { bytes: file.done(root, title), leftOut: [...leftOut] }
}

/** What the pages share. Each font and picture is in the file once. */
class Used {
  readonly fonts = new Map<string, UsedFont>()
  readonly pictures = new Map<string, string>()
  readonly solid = new Map<string, string>()
  readonly missing = new Set<string>()
  /** What is see-through as a whole, so that its own parts do not show through each other. */
  readonly layers: string[] = []
  readonly nameOf = (names: Map<string, string>, key: string, letter: string): string => {
    const name = names.get(key) ?? `${letter}${names.size}`
    names.set(key, name)
    return name
  }
}

const inherited = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'fill-opacity',
  'stroke-opacity',
  'fill-rule',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'text-decoration',
  'dominant-baseline',
  'paint-order',
] as const
type Look = Readonly<Partial<Record<(typeof inherited)[number], string>>>

const caps: Readonly<Record<string, number>> = { butt: 0, round: 1, square: 2 },
  joins: Readonly<Record<string, number>> = { miter: 0, round: 1, bevel: 2 }
const words: Readonly<Record<string, string>> = { white: '#ffffff', black: '#000000' }

interface PageLink {
  readonly to: string
  readonly corners: readonly [left: number, bottom: number, right: number, top: number]
}

class Page {
  readonly leftOut = new Set<string>()
  readonly links: PageLink[] = []
  readonly #svg: Element
  readonly #fonts: FontBook
  readonly #used: Used
  readonly #clips = new Map<string, Element>()
  /** Where what is being drawn now stands on the page. */
  #at: Six
  /** Where the words lead that are drawn now. */
  #wordsTo: string | undefined
  #out: string[] = []
  constructor(svg: Element, start: Six, fonts: FontBook, used: Used) {
    this.#svg = svg
    this.#at = start
    this.#fonts = fonts
    this.#used = used
    for (const one of everyElement(svg)) {
      const id = attribute(one, 'id')
      if (one.name === 'clipPath' && id !== undefined) this.#clips.set(id, one)
    }
  }
  marks(): string {
    this.#inside(this.#svg, {})
    return this.#out.join('\n')
  }
  #inside(parent: Element, look: Look): void {
    for (const one of elementsOf(parent)) this.#draw(one, look)
  }
  #draw(one: Element, from: Look): void {
    if (['defs', 'clipPath', 'title', 'desc'].includes(one.name)) return
    const own = Object.fromEntries(
      inherited.flatMap((name) => (one.attributes[name] === undefined ? [] : [[name, one.attributes[name]]])),
    )
    const look: Look = { ...from, ...own },
      opacity = numberAt(one, 'opacity') ?? 1
    if (opacity < 1) {
      const before = this.#out
      this.#out = []
      this.#draw(withAttributes(one, { opacity: undefined }), from)
      const name = `L${this.#used.layers.push(this.#out.join('\n')) - 1}`
      this.#out = before
      this.#out.push('q')
      this.#solid(opacity)
      this.#out.push(`/${name} Do Q`)
      return
    }
    const matrix = transformIn(attribute(one, 'transform')),
      clip = this.#clips.get(/^url\(#(.+)\)$/.exec(attribute(one, 'clip-path') ?? '')?.[1] ?? '')
    const isApart = matrix !== undefined || clip !== undefined,
      before = this.#at
    if (matrix !== undefined) this.#at = times(before, matrix)
    if (isApart) this.#out.push('q')
    if (matrix !== undefined) this.#out.push(`${matrix.map(short).join(' ')} cm`)
    if (clip !== undefined) this.#out.push(...elementsOf(clip).map((shape) => this.#outline(shape)), 'W n')
    switch (one.name) {
      case 'a':
        this.#link(one)
        this.#inside(one, look)
        this.#wordsTo = undefined
        break
      case 'g': {
        const alt = textOf(child(one, 'title'))
        // Programs that read a page aloud say this in the place of what is drawn.
        if (alt !== '') this.#out.push(`/Span << /Alt <feff${unicode(alt)}> >> BDC`)
        this.#inside(one, look)
        if (alt !== '') this.#out.push('EMC')
        break
      }
      case 'text':
        this.#text(one, look)
        break
      case 'image':
        this.#picture(one)
        break
      default:
        this.#paint(this.#outline(one), look, one.name === 'line')
    }
    if (isApart) this.#out.push('Q')
    this.#at = before
  }
  /** The place to click is what the frame inside may paint on, or the words that the link is around. */
  #link(one: Element): void {
    const inside = elementsOf(one)[0],
      clip = this.#clips.get(/^url\(#(.+)\)$/.exec(attribute(inside, 'clip-path') ?? '')?.[1] ?? ''),
      box = clip && elementsOf(clip)[0],
      to = attribute(one, 'href') ?? '',
      n = (name: string): number => numberAt(box, name) ?? 0
    if (!URL.canParse(to)) this.leftOut.add('A link does not work in the PDF')
    else if (inside?.name === 'text') this.#wordsTo = new URL(to).href
    else if (box === undefined) this.leftOut.add('A link does not work in the PDF')
    else {
      const place = times(this.#at, transformIn(attribute(inside, 'transform')) ?? [1, 0, 0, 1, 0, 0])
      this.#leads(new URL(to).href, place, n('x'), n('y'), n('width'), n('height'))
    }
  }
  /** A place on the page to click, around a box that can be turned. */
  #leads(to: string, [a, b, c, d, x, y]: Six, left: number, top: number, width: number, height: number): void {
    const corners = [left, left + width].flatMap((across) =>
        [top, top + height].map((down) => ({ x: x + a * across + c * down, y: y + b * across + d * down })),
      ),
      xs = corners.map((corner) => corner.x),
      ys = corners.map((corner) => corner.y)
    this.links.push({ to, corners: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] })
  }
  #outline(one: Element): string {
    const n = (name: string): number => numberAt(one, name) ?? 0
    switch (one.name) {
      case 'rect': {
        const x = n('x'),
          y = n('y'),
          width = n('width'),
          height = n('height')
        const across = Math.min(numberAt(one, 'rx') ?? n('ry'), width / 2),
          down = Math.min(numberAt(one, 'ry') ?? n('rx'), height / 2)
        if (across <= 0 || down <= 0) return `${[x, y, width, height].map(short).join(' ')} re`
        const right = x + width,
          bottom = y + height,
          a = across * round,
          b = down * round
        return this.#path(
          `M${x + across} ${y}L${right - across} ${y}C${right - across + a} ${y} ${right} ${y + down - b} ${right} ${y + down}L${right} ${bottom - down}C${right} ${bottom - down + b} ${right - across + a} ${bottom} ${right - across} ${bottom}L${x + across} ${bottom}C${x + across - a} ${bottom} ${x} ${bottom - down + b} ${x} ${bottom - down}L${x} ${y + down}C${x} ${y + down - b} ${x + across - a} ${y} ${x + across} ${y}Z`,
        )
      }
      case 'line':
        return this.#path(`M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`)
      case 'circle':
      case 'ellipse': {
        const x = n('cx'),
          y = n('cy'),
          across = one.name === 'circle' ? n('r') : n('rx'),
          down = one.name === 'circle' ? n('r') : n('ry'),
          a = across * round,
          b = down * round
        return this.#path(
          `M${x + across} ${y}C${x + across} ${y + b} ${x + a} ${y + down} ${x} ${y + down}C${x - a} ${y + down} ${x - across} ${y + b} ${x - across} ${y}C${x - across} ${y - b} ${x - a} ${y - down} ${x} ${y - down}C${x + a} ${y - down} ${x + across} ${y - b} ${x + across} ${y}Z`,
        )
      }
      case 'polyline':
      case 'polygon':
        return this.#path(`M${attribute(one, 'points') ?? ''}${one.name === 'polygon' ? 'Z' : ''}`)
      case 'path':
        return this.#path(attribute(one, 'd') ?? '')
      default:
        this.leftOut.add(`Something is missing here that the PDF export does not know yet: ${one.name}`)
        return ''
    }
  }
  #path(d: string): string {
    const drawn = pathMarks(d)
    if (drawn === undefined) this.leftOut.add('A line of a kind that the PDF export does not know yet is missing')
    return drawn ?? ''
  }
  #colour(said: string | undefined, ifNone: string): string | undefined {
    const colour = said ?? ifNone
    if (colour === 'none' || colour === 'transparent') return undefined
    const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(words[colour] ?? colour)?.[1]
    if (digits === undefined) {
      this.leftOut.add(`The colour ${colour.slice(0, 40)} shows as black`)
      return '0 0 0'
    }
    const six = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits
    return [0, 2, 4].map((at) => short(Number.parseInt(six.slice(at, at + 2), 16) / 255)).join(' ')
  }
  #solid(share: number): void {
    this.#out.push(`/${this.#used.nameOf(this.#used.solid, short(share), 'S')} gs`)
  }
  #paint(outline: string, look: Look, isLine = false): void {
    const fill = isLine ? undefined : this.#colour(look.fill, '#000000'),
      stroke = this.#colour(look.stroke, 'none'),
      wide = Number(look['stroke-width'] ?? 1)
    if (outline === '') return
    const once = (share: number, marks: readonly string[]): void => {
      this.#out.push('q')
      if (share < 1) this.#solid(share)
      this.#out.push(...marks, 'Q')
    }
    if (fill !== undefined)
      once(Number(look['fill-opacity'] ?? 1), [`${fill} rg`, outline, look['fill-rule'] === 'evenodd' ? 'f*' : 'f'])
    if (stroke === undefined || !(wide > 0)) return
    const dash = (look['stroke-dasharray'] ?? 'none').match(/[\d.]+/g) ?? []
    once(Number(look['stroke-opacity'] ?? 1), [
      `${stroke} RG ${short(wide)} w ${caps[look['stroke-linecap'] ?? ''] ?? 0} J ${joins[look['stroke-linejoin'] ?? ''] ?? 0} j [${dash.join(' ')}] ${short(Number(look['stroke-dashoffset'] ?? 0))} d`,
      outline,
      'S',
    ])
  }
  #picture(one: Element): void {
    const n = (name: string): number => numberAt(one, name) ?? 0
    const name = this.#used.nameOf(this.#used.pictures, attribute(one, 'href') ?? '', 'P')
    if (attribute(one, 'aria-label') !== undefined)
      this.leftOut.add('The description of a picture for people who cannot see it')
    this.#out.push(
      `q ${[n('width'), 0, 0, -n('height'), n('x'), n('y') + n('height')].map(short).join(' ')} cm /${name} Do Q`,
    )
  }
  /** A line of text starts again wherever a part of it has its own x. */
  #text(one: Element, from: Look): void {
    let x = numberAt(one, 'x') ?? 0,
      y = numberAt(one, 'y') ?? 0,
      runs: TextRun[] = []
    const line = (): void => {
      this.#words(runs, x, y, from)
      runs = []
    }
    const read = (parent: Element, look: Look): void => {
      for (const part of parent.children) {
        if (!isElement(part)) {
          // Not \s, which also has the hard spaces that keep the indents of code.
          const text = part.replaceAll(/[ \t\r\n]+/g, ' '),
            lines = look['text-decoration'] ?? ''
          if (text === '') continue
          runs.push({
            text: runs.length === 0 ? text.replace(/^ /, '') : text,
            font: {
              family: (look['font-family'] ?? 'Arial').split(',')[0]?.replaceAll(/["']/g, '').trim() ?? 'Arial',
              bold: look['font-weight'] === 'bold' || Number(look['font-weight'] ?? 400) >= 600,
              italic: look['font-style'] === 'italic',
            },
            size: Number.parseFloat(look['font-size'] ?? '16'),
            colour: look.fill ?? '#000000',
            opacity: Number(look['fill-opacity'] ?? 1),
            ...(lines.includes('underline') ? { underline: 'single' } : {}),
            ...(lines.includes('line-through') ? { strike: 'single' } : {}),
          })
          continue
        }
        const toX = numberAt(part, 'x')
        if (toX !== undefined) {
          line()
          x = toX
        }
        y = (numberAt(part, 'y') ?? y) + Number.parseFloat(attribute(part, 'dy') ?? '0')
        const own = Object.fromEntries(
          inherited.flatMap((name) => (part.attributes[name] === undefined ? [] : [[name, part.attributes[name]]])),
        )
        read(part, { ...look, ...own })
      }
    }
    read(one, from)
    line()
  }
  #words(runs: readonly TextRun[], x: number, y: number, look: Look): void {
    if (runs.every(({ text }) => text.trim() === '')) return
    const frame = { x: 0, y: 0, width: 0, height: 0 },
      layout = layoutText([plainParagraph(runs)], { frame, wrap: false, anchor: 'top' }, this.#fonts)
    if (layout.notExact.length > 0)
      for (const { text, font } of runs)
        for (const letter of this.#fonts.lacks(text, font)) this.#used.missing.add(letter)
    for (const { text, font } of runs) {
      if (!rareFontFiles.some(({ letters }) => letters.test(text))) continue
      for (const { face } of this.#fonts.shape(text, font)) {
        const { family } = face.key
        if (family === 'Noto Emoji') this.leftOut.add('Emoji have no colours in a PDF')
        else if ((font.bold || font.italic) && rareFontFiles.some((rare) => rare.family === family))
          this.leftOut.add('Bold and italic do not show on Chinese, Japanese, Korean and Tamil letters in a PDF')
      }
    }
    const share = look['text-anchor'] === 'middle' ? 0.5 : look['text-anchor'] === 'end' ? 1 : 0,
      isMiddle = ['middle', 'central'].includes(look['dominant-baseline'] ?? ''),
      baseline = (layout.lines[0]?.line.baseline ?? 0) - (isMiddle ? (runs[0]?.size ?? 0) * 0.35 : 0)
    const left = x - share * layout.width,
      size = runs[0]?.size ?? 0
    if (this.#wordsTo !== undefined) this.#leads(this.#wordsTo, this.#at, left, y - size, layout.width, size * 1.25)
    this.#out.push('q', `1 0 0 1 ${short(left)} ${short(y - baseline)} cm`)
    const marks = drawText(layout),
      rim = this.#colour(look.stroke, 'none')
    if (rim !== undefined && look['paint-order'] === 'stroke')
      for (const mark of marks) this.#rim(mark, rim, Number(look['stroke-width'] ?? 1))
    else if (rim !== undefined) this.leftOut.add('The outline of letters')
    for (const mark of marks) this.#mark(mark)
    this.#out.push('Q')
  }
  /** The outlines of letters as plain lines, because the same words written twice would be found and copied twice. */
  #rim(mark: Instruction, colour: string, wide: number): void {
    if (mark.kind !== 'glyphs') return
    const face = this.#fonts.face(mark.font),
      scale = mark.size / face.unitsPerEm
    for (const { id, x, y } of mark.glyphs)
      this.#out.push(
        `q ${scale.toFixed(8)} 0 0 ${(-scale).toFixed(8)} ${short(x)} ${short(y)} cm`,
        `${colour} RG ${short(wide / scale)} w 1 j ${this.#path(face.outline(id))} S Q`,
      )
  }
  #mark(mark: Instruction): void {
    if (mark.kind === 'path') {
      if (mark.stroke !== undefined)
        this.#paint(this.#path(mark.path), {
          fill: 'none',
          stroke: mark.stroke.colour,
          'stroke-width': String(mark.stroke.width),
        })
      return
    }
    if (mark.kind !== 'glyphs') return
    const colour = this.#colour(mark.colour, '#000000')
    if (colour === undefined) return
    const { size, glyphs, text } = mark,
      face = this.#fonts.face(mark.font),
      key = JSON.stringify(face.key)
    const font = this.#used.fonts.get(key) ?? { name: `F${this.#used.fonts.size}`, face, glyphs: new Map() }
    this.#used.fonts.set(key, font)
    const starts = [...new Set(glyphs.map(({ from }) => from))].sort((a, b) => a - b),
      meant = new Set<number>()
    for (const { id, from } of glyphs) {
      const says = meant.has(from) ? '' : text.slice(from, starts[starts.indexOf(from) + 1] ?? text.length)
      meant.add(from)
      if ((font.glyphs.get(id) ?? '') === '') font.glyphs.set(id, says)
    }
    this.#out.push('q')
    if (mark.opacity !== undefined && mark.opacity < 1) this.#solid(mark.opacity)
    this.#out.push(`BT /${font.name} ${short(size)} Tf ${short(face.squeeze * 100)} Tz ${colour} rg`)
    let row = '',
      expected = Number.NaN,
      level = Number.NaN
    const flush = (): void => {
      if (row !== '') this.#out.push(`<${row}> Tj`)
      row = ''
    }
    for (const { id, x, y } of glyphs) {
      if (!(Math.abs(x - expected) < 0.005 && y === level)) {
        flush()
        this.#out.push(`1 0 0 -1 ${short(x)} ${short(y)} Tm`)
      }
      row += id.toString(16).padStart(4, '0')
      expected = x + face.advanceOf(id) * size
      level = y
    }
    flush()
    this.#out.push('ET Q')
  }
}

/** How far the handles of a curve reach to make a quarter of a circle. */
const round = 0.5523

/** An SVG path as PDF writes it, or nothing if there is a step in it that it does not know. */
export function pathMarks(d: string): string | undefined {
  let x = 0,
    y = 0
  return pathSteps(d)
    ?.map(({ kind, at }) => {
      const [a = 0, b = 0, toX = 0, toY = 0] = at,
        [beforeX, beforeY] = [x, y]
      x = at.at(-2) ?? x
      y = at.at(-1) ?? y
      if (kind === 'Z') return 'h'
      const all =
        kind === 'Q'
          ? [
              ...[beforeX + (2 / 3) * (a - beforeX), beforeY + (2 / 3) * (b - beforeY)],
              ...[toX + (2 / 3) * (a - toX), toY + (2 / 3) * (b - toY), toX, toY],
            ]
          : at
      return `${all.map(short).join(' ')} ${{ M: 'm', L: 'l', C: 'c', Q: 'c' }[kind]}`
    })
    .join('\n')
}
