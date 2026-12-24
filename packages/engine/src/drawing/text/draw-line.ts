import type { Glyph, Instruction } from '../model/drawing.ts'
import type { FontFace } from '../fonts/font-face.ts'
import { advanceAt, placeItems, type LaidLine, type LaidParagraph, type PlacedItem } from './lay-paragraph.ts'
import type { TextRun } from './paragraph.ts'

export const rectangle = (x: number, y: number, width: number, height: number): string =>
  `M${x} ${y}H${x + width}V${y + height}H${x}Z`

export function drawLine(laid: LaidParagraph, line: LaidLine, left: number, top: number): readonly Instruction[] {
  const out: Instruction[] = [],
    placed = placeItems(laid, line),
    baseline = top + line.baseline
  for (const { item, x, width } of placed) {
    const { highlight, of } = item.run
    if (highlight !== undefined)
      out.push({
        kind: 'path',
        path: rectangle(left + x, baseline - line.ascent, width, line.ascent + line.descent),
        fill: { kind: 'solid', colour: highlight },
        ...named(of),
      })
  }
  if (laid.bullet?.item !== undefined && line === laid.lines[0]) {
    const { item, run, x } = laid.bullet
    let at = left + x
    const glyphs = item.glyphs.map((g): Glyph => {
      const here = { id: g.id, x: at, y: baseline, advance: g.advance * item.size, from: g.from }
      at += here.advance
      return here
    })
    out.push({ kind: 'glyphs', font: item.face.key, size: item.size, colour: run.colour, text: run.text, glyphs })
  }
  for (const part of placed) out.push(...drawItem(laid, line, part, left, baseline))
  return out
}
const named = (of: string | undefined): { readonly of?: string } => (of === undefined ? {} : { of })

function drawItem(
  laid: LaidParagraph,
  line: LaidLine,
  part: PlacedItem,
  left: number,
  base: number,
): readonly Instruction[] {
  const out: Instruction[] = [],
    { item, from, to, width } = part,
    { run, face, size } = item,
    x = left + part.x,
    baseline = base - (run.raise ?? 0) * run.size * laid.scale
  const glyphs: Glyph[] = []
  let at = x,
    seen = -1
  for (const g of item.glyphs) {
    if (g.from < from || g.from >= to) continue
    const own = g.advance * size,
      extra =
        g.from === seen
          ? 0
          : advanceAt(laid.shaped, line, g.from) -
            (g.from === line.to - 1 ? (line.hyphen ?? 0) : 0) -
            (laid.shaped.widths[g.from] ?? 0) +
            (run.spacing ?? 0) * laid.scale
    glyphs.push({
      id: g.id,
      x: at + g.right * size,
      y: baseline - g.up * size,
      advance: own + extra,
      from: g.from - from,
    })
    at += own + extra
    seen = g.from
  }
  const tab = line.tabs.get(from),
    shown = tab?.leader === undefined ? undefined : leader(face, tab.leader, size, x, width, baseline)
  if (shown !== undefined)
    out.push({ kind: 'glyphs', font: face.key, size, colour: run.colour, text: shown.text, glyphs: shown.glyphs })
  if (glyphs.length > 0)
    out.push({
      kind: 'glyphs',
      font: face.key,
      size,
      colour: run.colour,
      ...(run.opacity === undefined ? {} : { opacity: run.opacity }),
      text: laid.shaped.text.slice(from, to),
      glyphs,
      ...named(run.of),
    })
  if (line.hyphen !== undefined && to === line.to)
    out.push({
      kind: 'glyphs',
      font: face.key,
      size,
      colour: run.colour,
      ...(run.opacity === undefined ? {} : { opacity: run.opacity }),
      text: '-',
      glyphs: [{ id: face.glyphOf(45), x: x + width - line.hyphen, y: baseline, advance: line.hyphen, from: 0 }],
      ...named(run.of),
    })
  out.push(...decorations(run, face, size, x, width, baseline))
  if (run.link !== undefined)
    out.push({
      kind: 'link',
      frame: { x, y: base - line.ascent, width, height: line.ascent + line.descent },
      to: run.link,
    })
  return out
}
function leader(
  face: FontFace,
  character: string,
  size: number,
  x: number,
  width: number,
  baseline: number,
): { readonly text: string; readonly glyphs: readonly Glyph[] } | undefined {
  const id = face.glyphOf(character.codePointAt(0) ?? 46),
    advance = face.advanceOf(id) * size,
    count = advance <= 0 ? 0 : Math.floor(width / advance)
  if (count <= 0) return undefined
  const end = Math.floor((x + width) / advance) * advance
  return {
    text: character.repeat(count),
    glyphs: Array.from({ length: count }, (_, i) => ({
      id,
      x: end - (count - i) * advance,
      y: baseline,
      advance,
      from: i,
    })).filter((g) => g.x >= x - 0.01),
  }
}
export function decorations(
  run: Pick<TextRun, 'underline' | 'strike' | 'colour'>,
  face: FontFace,
  size: number,
  x: number,
  width: number,
  baseline: number,
): readonly Instruction[] {
  const out: Instruction[] = [],
    { underline, strike } = face.metrics
  const bar = (y: number, thick: number, dash?: readonly number[]): void => {
    out.push({
      kind: 'path',
      path: `M${x} ${y}H${x + width}`,
      stroke: { colour: run.colour, width: thick, ...(dash === undefined ? {} : { dash }) },
    })
  }
  if (width <= 0) return out
  if (run.underline !== undefined) {
    const thick = underline.thick * size,
      y = baseline + underline.down * size + thick / 2
    if (run.underline === 'double') {
      bar(y - thick * 0.2, thick * 0.7)
      bar(y + thick * 1.3, thick * 0.7)
    } else if (run.underline === 'wavy')
      out.push({ kind: 'path', path: wave(x, y, width, thick), stroke: { colour: run.colour, width: thick * 0.7 } })
    else
      bar(
        y,
        run.underline === 'heavy' ? thick * 2 : thick,
        run.underline === 'dotted' ? [thick, thick] : run.underline === 'dashed' ? [thick * 4, thick * 2] : undefined,
      )
  }
  if (run.strike !== undefined) {
    const thick = strike.thick * size,
      y = baseline - strike.up * size + thick / 2
    if (run.strike === 'double') {
      bar(y - thick, thick * 0.8)
      bar(y + thick, thick * 0.8)
    } else bar(y, thick)
  }
  return out
}
function wave(x: number, y: number, width: number, thick: number): string {
  const step = thick * 2
  let path = `M${x} ${y}`,
    up = true
  for (let at = x; at < x + width; at += step) {
    const next = Math.min(at + step, x + width)
    path += `Q${(at + next) / 2} ${y + (up ? -step : step)} ${next} ${y}`
    up = !up
  }
  return path
}
