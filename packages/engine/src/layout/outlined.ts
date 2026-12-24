import type { FontBook } from '../drawing/fonts/font-book.ts'
import type { Instruction } from '../drawing/model/drawing.ts'
import { drawText, layoutText } from '../drawing/text/lay-text.ts'
import { plainParagraph, type TextRun } from '../drawing/text/paragraph.ts'
import { type Attributes, type Element, element, withAttributes } from '../xml/element.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { readXml } from '../xml/read.ts'
import { writeXml } from '../xml/write.ts'

/** What text takes from the elements around it. */
const passedOn = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'text-decoration',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linejoin',
] as const
const inherited = (from: Attributes, own: Attributes): Attributes => ({
  ...Object.fromEntries(passedOn.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]]))),
  ...own,
})

interface Piece {
  readonly run: TextRun
  readonly said: Attributes
}
/** The runs of a text that stand after each other. A piece with its own x or y starts a new row. */
function rowsIn(text: Element, around: Attributes): Piece[][] {
  const rows: Piece[][] = []
  const visit = (at: Element, outer: Attributes, isRow: boolean): void => {
    const said = inherited(outer, at.attributes)
    if (isRow) rows.push([])
    for (const child of at.children) {
      if (typeof child !== 'string') {
        const moves = child.attributes['x'] !== undefined || child.attributes['y'] !== undefined
        const { x: _x, y: _y, ...rest } = said
        visit(child, moves ? said : rest, moves)
        continue
      }
      const weight = said['font-weight'] ?? 'normal',
        line = said['text-decoration'] ?? ''
      rows.at(-1)?.push({
        said,
        run: {
          // Not \s, which also has the hard spaces that keep the indents of code.
          text: child.replace(/[ \t\r\n]+/g, ' '),
          font: {
            family: (said['font-family'] ?? 'Arial').split(',')[0]?.replace(/["']/g, '').trim() || 'Arial',
            bold: weight === 'bold' || Number(weight) >= 600,
            italic: said['font-style'] === 'italic',
          },
          size: Number.parseFloat(said['font-size'] ?? '16') || 16,
          colour: said['fill'] ?? '#000000',
          ...(line.includes('underline') ? { underline: 'single' as const } : {}),
          ...(line.includes('line-through') ? { strike: 'single' as const } : {}),
        },
      })
    }
  }
  visit(text, around, true)
  return rows.filter((row) => row.length > 0)
}

const round = (n: number) => Math.round(n * 100) / 100
/** Letters smaller than this many pixels are only a grey line, and take much less time. */
const legible = 3.5

class Pen {
  readonly #fonts: FontBook
  readonly #scale: number
  /** Each letter once, however often it is used. */
  readonly letters = new Map<string, Element>()
  /** Characters that none of the fonts has. They come out as empty boxes. */
  readonly missing = new Set<string>()
  constructor(fonts: FontBook, scale: number) {
    this.#fonts = fonts
    this.#scale = scale
  }
  #shapes(instruction: Instruction, said: Attributes): Element[] {
    if (instruction.kind === 'path' && instruction.stroke !== undefined) {
      const { path, stroke } = instruction
      return [element('path', { d: path, stroke: stroke.colour, 'stroke-width': stroke.width, fill: 'none' })]
    }
    if (instruction.kind !== 'glyphs') return []
    const { font, size, colour, glyphs } = instruction,
      face = this.#fonts.face(font),
      scale = size / face.unitsPerEm
    const used = glyphs.flatMap(({ id, x, y }) => {
      const name = `${face.key.family}-${face.key.bold ? 'b' : ''}${face.key.italic ? 'i' : ''}-${id}`.replaceAll(
        ' ',
        '',
      )
      const d = face.outline(id)
      if (d === '') return []
      if (!this.letters.has(name)) this.letters.set(name, element('path', { id: name, d }))
      return [
        element('use', { href: `#${name}`, transform: `translate(${round(x)} ${round(y)}) scale(${scale} ${-scale})` }),
      ]
    })
    const letters = element('g', { fill: colour }, used),
      { stroke, 'stroke-width': wide, 'stroke-linejoin': linejoin } = said
    if (stroke === undefined || stroke === 'none') return [letters]
    // The rim is under the letters, and grows with them.
    const rim = { fill: 'none', stroke, 'stroke-width': Number(wide ?? 1) / scale, 'stroke-linejoin': linejoin }
    return [element('g', rim, used), letters]
  }
  row(row: readonly Piece[]): Element[] {
    const first = row[0]
    if (first === undefined) return []
    const { said, run } = first,
      share = said['text-anchor'] === 'middle' ? 0.5 : said['text-anchor'] === 'end' ? 1 : 0,
      x = Number(said['x'] ?? 0) + Number(said['dx'] ?? 0),
      y = Number(said['y'] ?? 0) + Number(said['dy'] ?? 0)
    if (run.size * this.#scale < legible) {
      const width = row.reduce((sum, { run }) => sum + this.#fonts.width(run.text.trim(), run.font) * run.size, 0)
      const line = {
        x: round(x - width * share),
        y: round(y - run.size * 0.5),
        width: round(width),
        height: run.size * 0.4,
      }
      return [element('rect', { ...line, fill: run.colour, opacity: 0.4 })]
    }
    const box = { frame: { x: 0, y: 0, width: 0, height: 0 }, wrap: false, anchor: 'top' } as const
    const laid = layoutText([plainParagraph(row.map(({ run }) => run))], box, this.#fonts),
      line = laid.lines[0]?.line
    if (line === undefined) return []
    if (laid.notExact.length > 0)
      for (const { run } of row) for (const letter of this.#fonts.lacks(run.text, run.font)) this.missing.add(letter)
    const left = x - line.width * share,
      top = y - line.baseline
    return drawText({ ...laid, lines: laid.lines.map((one) => ({ ...one, left, top })) }).flatMap((one) =>
      this.#shapes(one, said),
    )
  }
}

/** The same SVG in another size, with its text as shapes. It needs none of the fonts to look the same. */
export async function outlined(
  svg: Uint8Array,
  fonts: FontBook,
  size: { readonly width: number; readonly height: number },
): Promise<{ readonly svg: Uint8Array; readonly missing: readonly string[] }> {
  const written = textOfBytes(svg),
    root = readXml(written),
    pen = new Pen(await fonts.toDraw(written), size.width / (Number(root.attributes['width']) || size.width))
  const withShapes = (at: Element, around: Attributes): Element => {
    if (at.name === 'text') {
      const { 'clip-path': clip, transform, opacity } = at.attributes
      return element(
        'g',
        { 'clip-path': clip, transform, opacity },
        rowsIn(at, around).flatMap((row) => pen.row(row)),
      )
    }
    const said = inherited(around, at.attributes)
    return {
      ...at,
      children: at.children.map((child) => (typeof child === 'string' ? child : withShapes(child, said))),
    }
  }
  const drawn = withShapes(root, {})
  const shapes = writeXml({
    ...withAttributes(drawn, size),
    children: [element('defs', {}, [...pen.letters.values()]), ...drawn.children],
  })
  return { svg: bytesOfText(shapes), missing: [...pen.missing] }
}
