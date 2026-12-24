import type { FontKey } from '../model/drawing.ts'
import { FontFace, type Harfbuzz, type ShapedGlyph } from './font-face.ts'
import { type FontFile, fontFiles, rareFontFiles } from './font-files.data.ts'
import { lostLetters } from './lost-letters.ts'
import { type StandIn, standInFor } from './stand-in.ts'
import { symbolLetters } from './symbol-letters.data.ts'

export interface ShapedPiece {
  readonly face: FontFace
  readonly glyphs: readonly ShapedGlyph[]
  readonly missing: string
}
export interface Shaping {
  readonly rightToLeft?: boolean
  readonly kerning?: boolean
}
export interface OwnFont extends FontFile {
  readonly bytes: Uint8Array
}
export interface TextToShow {
  readonly key: FontKey
  readonly letters: string
}
type Read = (file: string) => Promise<Uint8Array>

const symbols = 'DejaVu Sans',
  sans = 'Liberation Sans'
const emoji = 'Noto Emoji',
  joiner = 0x200d
/** What looks like an emoji on a screen, also if one of our other fonts has it as a plain sign. */
const looksEmoji = /\p{Emoji_Presentation}|[#*\d]\ufe0f?\u20e3|\p{Emoji}\ufe0f/uy
const oneByOne =
  /^[\u0020-\u007e\u00a0-\u02ff\u0370-\u0482\u048a-\u0556\u1e00-\u1fff\u2000-\u200a\u2010-\u2027\u202f-\u205f\u2070-\u20cf\u2100-\u2bff\u3000-\u3029\u3030-\u3098\u309b-\ud7ff\uf900-\ufaff\uff00-\uffef]*$/

export async function loadFonts(read: Read, only?: readonly string[]): Promise<FontBook> {
  const hb = await import('harfbuzzjs')
  const book = new FontBook(hb, read)
  await book.want(only ?? fontFiles.map((f) => f.family))
  return book
}

export async function fontsAsNeeded(read: Read): Promise<FontBook> {
  return new FontBook(await import('harfbuzzjs'), read, true)
}

const rounds = 5
export class FontBook {
  readonly #hb: Harfbuzz
  readonly #read: Read
  readonly #asNeeded: boolean
  readonly #coming = new Set<Promise<void>>()
  readonly #whenLate = new Set<() => void>()
  #trouble: unknown
  #arrived = 0
  readonly #faces = new Map<string, FontFace>()
  readonly #asked = new Map<string, FontFace>()
  readonly #loading = new Map<string, Promise<void>>()
  readonly #own = new Map<string, string>()
  readonly #rare = new Map<string, Promise<FontFace>>()
  /** The families for letters of other scripts, if this book is for drawing. */
  readonly #others: string[] = []
  constructor(hb: Harfbuzz, read: Read, asNeeded = false) {
    this.#hb = hb
    this.#read = read
    this.#asNeeded = asNeeded
  }

  get arrived(): number {
    return this.#arrived
  }
  readonly whenLate = (listener: () => void): (() => void) => {
    this.#whenLate.add(listener)
    return () => {
      this.#whenLate.delete(listener)
    }
  }
  readonly wantFor = async (texts: readonly TextToShow[]): Promise<void> => {
    for (let round = 0; round < rounds; round++) {
      for (const { key } of texts) this.#askFor({ ...key, family: this.standIn(key.family).family })
      if (this.#faces.size === 0 && this.#coming.size === 0) this.#askFor({ family: sans, bold: false, italic: false })
      if (this.#faces.size > 0) for (const { key, letters } of texts) this.shape(letters, key)
      if (this.#coming.size === 0) return
      await Promise.all(this.#coming)
    }
    if (this.#faces.size === 0) throw new Error('The fonts did not arrive', { cause: this.#trouble })
  }
  readonly want = async (families: readonly string[]): Promise<void> => {
    if (this.#asNeeded) {
      await Promise.all(this.#coming)
      return
    }
    const wanted = new Set([sans, symbols, ...families.map((f) => this.standIn(f).family)])
    await Promise.all(fontFiles.filter((f) => wanted.has(f.family)).map((f) => this.#load(f)))
  }
  readonly add = (font: OwnFont): void => {
    this.#own.set(font.family.toLowerCase(), font.family)
    this.#put(font, font.bytes)
  }
  /** The fonts to draw these letters with. Lines are measured with the book itself, as on every screen. */
  readonly toDraw = async (letters: string): Promise<FontBook> => {
    const files = rareFontFiles.filter((file) => file.letters.test(letters))
    if (files.length === 0) return this
    const book = new FontBook(this.#hb, this.#read)
    for (const [name, face] of this.#faces) book.#faces.set(name, face)
    for (const [name, family] of this.#own) book.#own.set(name, family)
    for (const file of files) {
      const { family, bold, italic } = file
      const coming =
        this.#rare.get(family) ??
        this.#read(file.file).then((bytes) => new FontFace(this.#hb, { family, bold, italic }, bytes))
      this.#rare.set(family, coming)
      book.#faces.set(nameOf(file), await coming)
      book.#own.set(family.toLowerCase(), family)
      book.#others.push(family)
    }
    return book
  }
  readonly standIn = (family: string): StandIn => {
    const own = this.#own.get(family.trim().toLowerCase())
    return own === undefined ? standInFor(family) : { asked: family, family: own, match: 'itself' }
  }
  readonly note = (family: string): string | undefined => {
    const { family: used, match } = this.standIn(family)
    return match === 'similar' && !symbolLetters.has(family.trim().toLowerCase())
      ? `${family} is drawn with ${used}, because we do not have it. Widths and line breaks can differ`
      : undefined
  }
  readonly face = (key: FontKey): FontFace => {
    const name = `${key.family}|${key.bold ? 'b' : ''}${key.italic ? 'i' : ''}`,
      known = this.#asked.get(name)
    if (known !== undefined) return known
    const { family } = this.standIn(key.family),
      { bold, italic } = key
    const exact = this.#faces.get(nameOf({ family, bold, italic })),
      isComing = exact === undefined && this.#askFor({ family, bold, italic })
    const found =
      exact ??
      this.#faces.get(nameOf({ family, bold, italic: false })) ??
      this.#faces.get(nameOf({ family, bold: false, italic: false })) ??
      this.#faces.get(nameOf({ family: sans, bold, italic })) ??
      this.#faces.values().next().value
    if (found === undefined) throw new Error('No font is loaded')
    if (!isComing && this.#faces.has(nameOf({ family, bold: false, italic: false }))) this.#asked.set(name, found)
    return found
  }
  readonly shape = (
    text: string,
    key: FontKey,
    { rightToLeft = false, kerning = false }: Shaping = {},
  ): readonly ShapedPiece[] => {
    const main = this.face(key),
      letters = symbolLetters.get(key.family.toLowerCase()),
      shown = letters === undefined ? text : inSymbols(text, letters),
      simple = !rightToLeft && !kerning && oneByOne.test(shown)
    const out: ShapedPiece[] = []
    let face = main,
      from = 0,
      missing = '',
      isLost = false,
      glyphs: ShapedGlyph[] = []
    const close = (to: number): void => {
      if (isLost && to > from) {
        glyphs = lostLetters(shown, from, to, key.bold)
        if (rightToLeft) glyphs.reverse()
      } else if (!simple && to > from) glyphs = [...face.shape(shown.slice(from, to), from, rightToLeft, kerning)]
      if (glyphs.length > 0) out.push({ face, glyphs, missing })
      glyphs = []
      missing = ''
      from = to
    }
    for (let i = 0; i < shown.length; ) {
      const code = shown.codePointAt(i) ?? 0,
        size = code > 0xffff ? 2 : 1
      const next = invisible(code)
        ? face
        : (this.#emojiAt(shown, i, code, face) ??
          (main.glyphOf(code) !== 0 ? main : (this.#fallback(code, key) ?? main)))
      const glyph = next.glyphOf(code),
        isNextLost: boolean = invisible(code) ? isLost : glyph === 0
      if (next !== face || isNextLost !== isLost) {
        close(i)
        face = next
        isLost = isNextLost
      }
      if (isLost && !invisible(code)) missing += String.fromCodePoint(code)
      if (simple && !isLost) glyphs.push({ id: glyph, advance: face.advanceOf(glyph), right: 0, up: 0, from: i })
      i += size
    }
    close(shown.length)
    return rightToLeft ? out.reverse() : out
  }
  /** The letters that no font has. */
  readonly lacks = (text: string, key: FontKey): readonly string[] =>
    this.shape(text, key).flatMap(({ missing }) => [...missing])
  readonly width = (text: string, key: FontKey): number => {
    const face = this.face(key)
    let sum = 0
    for (let i = 0; i < text.length; i++) {
      const width = face.widthOf(text.charCodeAt(i))
      if (!(width >= 0) || !oneByOneCode(text.charCodeAt(i)))
        return this.shape(text, key).reduce((all, piece) => all + piece.glyphs.reduce((w, g) => w + g.advance, 0), 0)
      sum += width
    }
    return sum
  }
  /** An emoji can be several characters, which only become one picture in one font. */
  #emojiAt(text: string, at: number, code: number, face: FontFace): FontFace | undefined {
    const pictures = this.#others.includes(emoji)
      ? this.#faces.get(nameOf({ family: emoji, bold: false, italic: false }))
      : undefined
    if (pictures === undefined || pictures.glyphOf(code) === 0) return undefined
    looksEmoji.lastIndex = at
    const isPart = face === pictures && (text.charCodeAt(at - 1) === joiner || code === 0x20e3 || code >= 0xe0020)
    return isPart || looksEmoji.test(text) ? pictures : undefined
  }
  #fallback(code: number, key: FontKey): FontFace | undefined {
    for (const family of [symbols, sans, ...this.#others])
      for (const bold of [key.bold, false]) {
        const face = this.#faces.get(nameOf({ family, bold, italic: false }))
        if (face === undefined && this.#askFor({ family, bold, italic: false })) return undefined
        if (face !== undefined && face.glyphOf(code) !== 0) return face
      }
    return undefined
  }
  #askFor(key: FontKey): boolean {
    const name = nameOf(key),
      report = (error: unknown): void => {
        this.#trouble = error
      },
      file = this.#asNeeded && !this.#faces.has(name) ? fontFiles.find((f) => nameOf(f) === name) : undefined
    if (file === undefined) return false
    if (this.#loading.has(name)) return true
    const coming = this.#load(file)
      .then(
        () => {
          for (const listener of this.#whenLate) listener()
        },
        (error: unknown) => {
          this.#loading.delete(name)
          report(error)
        },
      )
      .finally(() => {
        this.#coming.delete(coming)
      })
    this.#coming.add(coming)
    return true
  }
  readonly #load = async (file: FontFile): Promise<void> => {
    const name = nameOf(file),
      known = this.#loading.get(name)
    if (known !== undefined) return known
    const started = this.#read(file.file).then((bytes) => this.#put(file, bytes))
    this.#loading.set(name, started)
    return started
  }
  #put({ family, bold, italic, squeeze }: FontFile, bytes: Uint8Array): void {
    this.#faces.set(nameOf({ family, bold, italic }), new FontFace(this.#hb, { family, bold, italic }, bytes, squeeze))
    this.#asked.clear()
    this.#arrived++
  }
}
const nameOf = (key: FontKey): string => `${key.family}|${key.bold ? 'b' : ''}${key.italic ? 'i' : ''}`
const oneByOneCode = (code: number): boolean =>
  code < 0x300 || (code >= 0x2010 && code <= 0x2bff) || (code >= 0x370 && code < 0x483)
const invisible = (code: number): boolean =>
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0xfe00 && code <= 0xfe0f) ||
  code === 0xfeff ||
  code === 0xad
const inSymbols = (text: string, letters: ReadonlyMap<string, string>): string => {
  let out = ''
  for (const character of text) {
    const code = character.charCodeAt(0),
      plain = code >= 0xf000 && code <= 0xf0ff ? String.fromCharCode(code - 0xf000) : character
    out += letters.get(plain) ?? plain
  }
  return out
}
