import type { FontFace } from '../drawing/fonts/font-face.ts'
import { pictureSize } from '../drawing/pictures/picture-size.ts'
import { bytesOfText } from '../xml/encoding.ts'
import { deflated, joined } from './bytes.ts'
import { redrawn, subset } from './font-subset.ts'
import { bmpPixels, gifPixels, type Pixels, pngPixels, readPng } from './pixels.ts'

export const short = (n: number): string => String(Math.round(n * 10_000) / 10_000 || 0)
export const unicode = (text: string): string =>
  Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')
const glyphNumber = (glyph: number): string => glyph.toString(16).padStart(4, '0')

/** The numbered objects of a PDF. An object can be named before it is written. */
export class PdfFile {
  readonly #objects: Uint8Array[] = []
  keep(): number {
    return this.#objects.push(new Uint8Array())
  }
  put(id: number, body: string | Uint8Array): number {
    this.#objects[id - 1] = typeof body === 'string' ? bytesOfText(body) : body
    return id
  }
  add(body: string | Uint8Array): number {
    return this.put(this.keep(), body)
  }
  stream(about: string, bytes: Uint8Array): number {
    return this.add(
      joined([bytesOfText(`<< ${about} /Length ${bytes.length} >>\nstream\n`), bytes, bytesOfText('\nendstream')]),
    )
  }
  async packed(about: string, bytes: Uint8Array): Promise<number> {
    return this.stream(`${about} /Filter /FlateDecode`, await deflated(bytes, 'deflate'))
  }
  done(root: number, title: string): Uint8Array<ArrayBuffer> {
    const info = this.add(`<< /Title <feff${unicode(title)}> /Producer (Agent Whiteboard) >>`)
    // The second line is not text, so that no program treats the file as text and changes its line ends.
    const parts = [bytesOfText('%PDF-1.7\n%'), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3, 10)],
      places: number[] = []
    let at = parts.reduce((sum, part) => sum + part.length, 0)
    const write = (bytes: Uint8Array): void => {
      parts.push(bytes)
      at += bytes.length
    }
    for (const [index, body] of this.#objects.entries()) {
      places.push(at)
      write(bytesOfText(`${index + 1} 0 obj\n`))
      write(body)
      write(bytesOfText('\nendobj\n'))
    }
    const list = places.map((place) => `${String(place).padStart(10, '0')} 00000 n \n`).join(''),
      size = places.length + 1
    const start = at
    write(
      bytesOfText(
        `xref\n0 ${size}\n0000000000 65535 f \n${list}trailer\n<< /Size ${size} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`,
      ),
    )
    return joined(parts)
  }
}

export interface UsedFont {
  readonly name: string
  readonly face: FontFace
  /** The glyphs that are drawn, each with the text it stands for. */
  readonly glyphs: Map<number, string>
}
export async function putFont(file: PdfFile, { face, glyphs }: UsedFont, index: number): Promise<number> {
  const { key, metrics } = face,
    letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const tag = `AAAA${letters[Math.floor(index / 26) % 26]}${letters[index % 26]}`,
    kind = `${key.bold ? 'Bold' : ''}${key.italic ? 'Italic' : ''}`,
    name = `/${tag}+${key.family.replaceAll(/[^A-Za-z]/g, '')}${kind === '' ? '' : `-${kind}`}`
  const only = new Set(glyphs.keys()),
    isTrueType = face.bytes[0] === 0,
    bytes = isTrueType
      ? subset(face.bytes, only)
      : redrawn(face.unitsPerEm, metrics, only, face.outline, face.advanceOf),
    used = [...glyphs].sort(([a], [b]) => a - b)
  const em = (n: number): string => short(n * 1000)
  const outlines = await file.packed(`/Length1 ${bytes.length}`, bytes)
  const about = file.add(
    `<< /Type /FontDescriptor /FontName ${name} /Flags ${key.italic ? 96 : 32} /FontBBox [-1000 ${em(-metrics.descent)} 2000 ${em(metrics.ascent)}] /ItalicAngle ${key.italic ? -12 : 0} /Ascent ${em(metrics.ascent)} /Descent ${em(-metrics.descent)} /CapHeight ${em(metrics.capital)} /StemV ${key.bold ? 140 : 80} /FontFile2 ${outlines} 0 R >>`,
  )
  const widths = used.map(([glyph]) => `${glyph} [${em(face.advanceOf(glyph) / face.squeeze)}]`).join(' ')
  const inside = file.add(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${about} 0 R /W [${widths}] /CIDToGIDMap /Identity >>`,
  )
  const known = used.filter(([, text]) => text !== ''),
    lists: string[] = []
  for (let i = 0; i < known.length; i += 100) {
    const some = known.slice(i, i + 100).map(([glyph, text]) => `<${glyphNumber(glyph)}> <${unicode(text)}>`)
    lists.push(`${some.length} beginbfchar\n${some.join('\n')}\nendbfchar`)
  }
  const meaning = await file.packed(
    '',
    bytesOfText(
      `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${lists.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
    ),
  )
  return file.add(
    `<< /Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-H /DescendantFonts [${inside} 0 R] /ToUnicode ${meaning} 0 R >>`,
  )
}

function partsOfJpeg(bytes: Uint8Array): number {
  for (let at = 2; at + 9 < bytes.length; ) {
    const mark = bytes[at + 1] ?? 0
    if (mark === 0xff) at++
    else if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8)) at += 2
    else if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) return bytes[at + 9] ?? 3
    else at += 2 + ((bytes[at + 2] ?? 0) << 8) + (bytes[at + 3] ?? 0)
  }
  return 3
}
/** Puts a picture in the file, or gives nothing if it cannot be read. */
export async function putPicture(file: PdfFile, bytes: Uint8Array): Promise<number | undefined> {
  const size = pictureSize(bytes)
  if (size === undefined) return undefined
  const about = `/Type /XObject /Subtype /Image /Width ${size.across} /Height ${size.down}`
  if (size.type === 'image/jpeg') {
    const parts = partsOfJpeg(bytes)
    // Programs write the four inks of a JPEG the other way round.
    const colours = parts === 1 ? '/DeviceGray' : parts === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB'
    return file.stream(`${about} /BitsPerComponent 8 /ColorSpace ${colours} /Filter /DCTDecode`, bytes)
  }
  let pixels: Pixels | undefined
  if (size.type === 'image/png') {
    const png = readPng(bytes)
    if (png === undefined) return undefined
    // A PDF reads the packed rows of a PNG as they are, as long as nothing in it is see-through.
    if (!png.isInterlaced && png.clear === undefined && png.type < 4 && (png.type !== 3 || png.palette.length > 0)) {
      const colours =
        png.type === 3
          ? `[/Indexed /DeviceRGB ${png.palette.length / 3 - 1} <${Array.from(png.palette, (n) => n.toString(16).padStart(2, '0')).join('')}>]`
          : png.type === 0
            ? '/DeviceGray'
            : '/DeviceRGB'
      return file.stream(
        `${about} /BitsPerComponent ${png.bits} /ColorSpace ${colours} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ${png.type === 2 ? 3 : 1} /BitsPerComponent ${png.bits} /Columns ${png.across} >>`,
        png.packed,
      )
    }
    pixels = await pngPixels(png)
  } else pixels = size.type === 'image/gif' ? gifPixels(bytes) : bmpPixels(bytes)
  if (pixels === undefined) return undefined
  const mask = pixels.isSolid
    ? undefined
    : await file.packed(`${about} /BitsPerComponent 8 /ColorSpace /DeviceGray`, pixels.solid)
  return file.packed(
    `${about} /BitsPerComponent 8 /ColorSpace /DeviceRGB${mask === undefined ? '' : ` /SMask ${mask} 0 R`}`,
    pixels.colours,
  )
}
