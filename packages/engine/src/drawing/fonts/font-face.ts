import type { Face, Font, Buffer as ShapingBuffer } from 'harfbuzzjs'
import type { FontKey } from '../model/drawing.ts'

export type Harfbuzz = typeof import('harfbuzzjs')
export interface FontMetrics {
  readonly ascent: number
  readonly descent: number
  readonly gap: number
  readonly underline: { readonly down: number; readonly thick: number }
  readonly strike: { readonly up: number; readonly thick: number }
  readonly capital: number
}
export interface ShapedGlyph {
  readonly id: number
  readonly advance: number
  readonly right: number
  readonly up: number
  readonly from: number
}

const fewGlyphs = 0x3000

export class FontFace {
  readonly key: FontKey
  readonly unitsPerEm: number
  readonly metrics: FontMetrics
  readonly bytes: Uint8Array
  readonly squeeze: number
  readonly #hb: Harfbuzz
  readonly #font: Font
  readonly #buffer: ShapingBuffer
  readonly #widths = new Float64Array(fewGlyphs).fill(Number.NaN)
  readonly #glyphs = new Map<number, number>()
  readonly #advances = new Map<number, number>()
  readonly #outlines = new Map<number, string>()
  constructor(hb: Harfbuzz, key: FontKey, bytes: Uint8Array, squeeze = 1) {
    const face = new hb.Face(new hb.Blob(bytes))
    this.#hb = hb
    this.key = key
    this.bytes = bytes
    this.squeeze = squeeze
    this.unitsPerEm = face.upem
    this.#font = new hb.Font(face)
    if (squeeze !== 1) this.#font.setScale(Math.round(face.upem * squeeze), face.upem)
    this.#buffer = new hb.Buffer()
    this.metrics = readMetrics(face)
  }
  readonly glyphOf = (codePoint: number): number => {
    const known = this.#glyphs.get(codePoint)
    if (known !== undefined) return known
    const glyph = this.#font.nominalGlyph(codePoint) ?? 0
    this.#glyphs.set(codePoint, glyph)
    return glyph
  }
  readonly advanceOf = (glyph: number): number => {
    const known = this.#advances.get(glyph)
    if (known !== undefined) return known
    const advance = this.#font.glyphHAdvance(glyph) / this.unitsPerEm
    this.#advances.set(glyph, advance)
    return advance
  }
  readonly widthOf = (codePoint: number): number => {
    const known = codePoint < fewGlyphs ? (this.#widths[codePoint] ?? Number.NaN) : Number.NaN
    if (known >= 0) return known
    const glyph = this.glyphOf(codePoint)
    if (glyph === 0) return Number.NaN
    const width = this.advanceOf(glyph)
    if (codePoint < fewGlyphs) this.#widths[codePoint] = width
    return width
  }
  readonly outline = (glyph: number): string => {
    const known = this.#outlines.get(glyph)
    if (known !== undefined) return known
    const path = this.#font.glyphToPath(glyph)
    this.#outlines.set(glyph, path)
    return path
  }
  readonly shape = (text: string, from: number, rightToLeft: boolean, kerning: boolean): readonly ShapedGlyph[] => {
    const hb = this.#hb,
      buffer = this.#buffer
    buffer.reset()
    buffer.addText(text)
    buffer.guessSegmentProperties()
    buffer.setDirection(rightToLeft ? hb.Direction.RTL : hb.Direction.LTR)
    hb.shape(this.#font, buffer, [
      new hb.Feature('kern', kerning ? 1 : 0),
      new hb.Feature('liga', 0),
      new hb.Feature('clig', 0),
    ])
    const places = buffer.getGlyphPositions()
    return buffer.getGlyphInfos().map((glyph, i) => {
      const at = places[i],
        scale = this.unitsPerEm
      return {
        id: glyph.codepoint,
        advance: (at?.xAdvance ?? 0) / scale,
        right: (at?.xOffset ?? 0) / scale,
        up: (at?.yOffset ?? 0) / scale,
        from: from + glyph.cluster,
      }
    })
  }
}

type Tables = Pick<Face, 'upem' | 'referenceTable'>
export function readMetrics(face: Tables): FontMetrics {
  const unit = face.upem,
    os2 = view(face, 'OS/2')
  const typo = (os2.getUint16(62) & 0x80) !== 0
  const ascent = typo ? os2.getInt16(68) : os2.getUint16(74),
    descent = typo ? -os2.getInt16(70) : os2.getUint16(76)
  const strike = { up: os2.getInt16(28) / unit, thick: os2.getInt16(26) / unit }
  const capital = (os2.byteLength >= 90 ? os2.getInt16(88) : ascent * 0.75) / unit
  const typoGap = typo ? os2.getInt16(72) : undefined
  const hhea = view(face, 'hhea')
  const gap = typoGap ?? Math.max(0, hhea.getInt16(8) - (ascent + descent - (hhea.getInt16(4) - hhea.getInt16(6))))
  const post = view(face, 'post')
  return {
    ascent: ascent / unit,
    descent: descent / unit,
    gap: gap / unit,
    underline: { down: -post.getInt16(8) / unit, thick: post.getInt16(10) / unit },
    strike,
    capital,
  }
}
function view(face: Tables, table: string): DataView {
  const bytes = face.referenceTable(table)
  if (bytes === undefined) throw new Error(`The font has no ${table} table`)
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
