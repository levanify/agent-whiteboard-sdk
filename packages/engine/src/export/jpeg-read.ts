import { dotsOf, zigzag } from './jpeg-dct.ts'
import type { Area } from './part.ts'
import { canvas, mostDots, type Pixels } from './pixels.ts'

interface Codes {
  /** How many codes there are of each length. */
  readonly counts: Uint8Array
  readonly symbols: Uint8Array
}
interface Plane {
  readonly id: number
  readonly across: number
  readonly down: number
  readonly table: number
  /** Blocks that belong to the picture, and blocks in a row with the ones that fill it up. */
  readonly wide: number
  readonly high: number
  readonly row: number
  readonly waves: Int16Array
  before: number
}
interface Frame {
  readonly width: number
  readonly height: number
  readonly isRefined: boolean
  readonly mostAcross: number
  readonly mostDown: number
  readonly planes: readonly Plane[]
}
/** Programs write about ten passes. A file with thousands of them is made to keep a computer busy. */
const mostPasses = 32

/** The bits of one pass. They stop at the next mark in the file, and after it there are only zeros. */
class Bits {
  at: number
  /** All bits were read, and then some. */
  isOver = false
  readonly #bytes: Uint8Array
  #held = 0
  #left = 0
  constructor(bytes: Uint8Array, at: number) {
    this.#bytes = bytes
    this.at = at
  }
  one(): number {
    if (this.#left === 0) {
      const byte = this.#bytes[this.at]
      if (byte === undefined || (byte === 0xff && this.#bytes[this.at + 1] !== 0)) {
        this.isOver = true
        return 0
      }
      this.at += byte === 0xff ? 2 : 1
      this.#held = byte
      this.#left = 8
    }
    this.#left--
    return (this.#held >> this.#left) & 1
  }
  many(count: number): number {
    let value = 0
    for (let i = 0; i < count; i++) value = (value << 1) | this.one()
    return value
  }
  /** A number whose size says how many bits it has. Its first bit says whether it is above zero. */
  signed(count: number): number {
    if (count === 0) return 0
    const value = this.many(count)
    return value < 1 << (count - 1) ? value - (1 << count) + 1 : value
  }
  symbol({ counts, symbols }: Codes): number {
    let code = 0,
      first = 0,
      index = 0
    for (let long = 1; long <= 16; long++) {
      code |= this.one()
      const count = counts[long] ?? 0
      if (code - count < first) return symbols[index + code - first] ?? 0
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    return 0
  }
  /** Goes on after a restart mark, or says that there is none. */
  restart(): boolean {
    this.#left = 0
    this.isOver = false
    while (this.at + 1 < this.#bytes.length) {
      const next = this.#bytes[this.at + 1] ?? 0
      if (this.#bytes[this.at] === 0xff && next !== 0 && next !== 0xff) {
        if (next < 0xd0 || next > 0xd7) return false
        this.at += 2
        return true
      }
      this.at++
    }
    return false
  }
}

interface Pass {
  readonly from: number
  readonly to: number
  readonly high: number
  readonly low: number
}
/** Reads one block of one plane. A block that a pass leaves alone counts down `skip`. */
class Blocks {
  skip = 0
  readonly #bits: Bits
  readonly #pass: Pass
  readonly #isRefined: boolean
  constructor(bits: Bits, pass: Pass, isRefined: boolean) {
    this.#bits = bits
    this.#pass = pass
    this.#isRefined = isRefined
  }
  read(plane: Plane, at: number, first: Codes, rest: Codes): void {
    if (!this.#isRefined) {
      this.#level(plane, at, first)
      this.#waves(plane.waves, at, rest, 1, 63, 0)
      return
    }
    const { from, to, high, low } = this.#pass
    if (from === 0) {
      if (high === 0) this.#level(plane, at, first)
      else if (this.#bits.one() === 1) plane.waves[at] = (plane.waves[at] ?? 0) | (1 << low)
    } else if (high === 0) this.#waves(plane.waves, at, rest, from, to, low)
    else this.#finer(plane.waves, at, rest)
  }
  #level(plane: Plane, at: number, codes: Codes): void {
    plane.before += this.#bits.signed(Math.min(16, this.#bits.symbol(codes)))
    plane.waves[at] = plane.before << (this.#isRefined ? this.#pass.low : 0)
  }
  #waves(waves: Int16Array, at: number, codes: Codes, from: number, to: number, low: number): void {
    if (this.skip > 0) {
      this.skip--
      return
    }
    for (let k = from; k <= to; k++) {
      const symbol = this.#bits.symbol(codes),
        size = symbol & 15,
        zeros = symbol >> 4
      if (size === 0 && zeros < 15) {
        if (this.#isRefined) this.skip = (1 << zeros) - 1 + this.#bits.many(zeros)
        return
      }
      k += zeros
      if (size > 0 && k <= to) waves[at + (zigzag[k] ?? 0)] = this.#bits.signed(size) << low
    }
  }
  /** One more bit for the waves that are there, and new ones between them. */
  #finer(waves: Int16Array, at: number, codes: Codes): void {
    const { from, to, low } = this.#pass,
      bit = 1 << low
    const refine = (index: number, value: number): void => {
      if (this.#bits.one() === 1 && (value & bit) === 0) waves[index] = value + (value > 0 ? bit : -bit)
    }
    let k = from
    if (this.skip === 0)
      for (; k <= to; k++) {
        const symbol = this.#bits.symbol(codes)
        let zeros = symbol >> 4,
          value = 0
        if ((symbol & 15) === 0) {
          if (zeros < 15) {
            this.skip = (1 << zeros) + this.#bits.many(zeros)
            break
          }
        } else value = this.#bits.one() === 1 ? bit : -bit
        for (; k <= to; k++) {
          const index = at + (zigzag[k] ?? 0),
            here = waves[index] ?? 0
          if (here !== 0) refine(index, here)
          else if (zeros === 0) {
            if (value !== 0) waves[index] = value
            break
          } else zeros--
        }
        if (this.#bits.isOver) return
      }
    if (this.skip === 0) return
    for (; k <= to; k++) {
      const index = at + (zigzag[k] ?? 0),
        here = waves[index] ?? 0
      if (here !== 0) refine(index, here)
    }
    this.skip--
  }
}

/** The dots of one part of a JPEG. Nothing for the kinds that programs hardly write, and for a broken one. */
export function jpegPixels(bytes: Uint8Array, part: Area): Pixels | undefined {
  const steps = new Map<number, Uint16Array>(),
    codes = new Map<number, Codes>(),
    none: Codes = { counts: new Uint8Array(17), symbols: new Uint8Array() }
  let frame: Frame | undefined,
    restart = 0,
    ink: number | undefined,
    passes = 0
  const two = (at: number): number => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0)
  for (let at = 2; at + 4 <= bytes.length; ) {
    if (bytes[at] !== 0xff || bytes[at + 1] === 0xff || bytes[at + 1] === 0) {
      at++
      continue
    }
    const mark = bytes[at + 1] ?? 0
    if (mark === 0xd9) break
    if (mark >= 0xd0 && mark <= 0xd8) {
      at += 2
      continue
    }
    const end = Math.min(bytes.length, at + 2 + two(at + 2)),
      isFrame = mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)
    let here = at + 4
    at = Math.max(here, end)
    if (isFrame) {
      if (frame !== undefined || mark > 0xc2) return undefined
      frame = frameIn(bytes.subarray(here, end), mark === 0xc2)
      if (frame === undefined) return undefined
    } else if (mark === 0xdb)
      while (here < end) {
        const about = bytes[here++] ?? 0,
          size = about >> 4 === 0 ? 1 : 2,
          table = new Uint16Array(64)
        for (const place of zigzag) {
          table[place] = size === 1 ? (bytes[here] ?? 0) : two(here)
          here += size
        }
        steps.set(about & 15, table)
      }
    else if (mark === 0xc4)
      while (here + 17 <= end) {
        const about = bytes[here] ?? 0,
          counts = bytes.slice(here, here + 17)
        const size = counts.subarray(1).reduce((sum, count) => sum + count, 0)
        here += 17
        codes.set(about, { counts, symbols: bytes.subarray(here, here + size) })
        here += size
      }
    else if (mark === 0xdd) restart = two(here)
    else if (mark === 0xee && String.fromCharCode(...bytes.subarray(here, here + 5)) === 'Adobe') ink = bytes[here + 11]
    else if (mark === 0xda) {
      if (frame === undefined || ++passes > mostPasses) return undefined
      const count = bytes[here] ?? 0,
        after = here + 1 + 2 * count,
        shift = bytes[after + 2] ?? 0
      const shown = Array.from({ length: count }, (_, i) => {
        const plane = frame?.planes.find(({ id }) => id === bytes[here + 1 + 2 * i]),
          tables = bytes[here + 2 + 2 * i] ?? 0
        return plane && { plane, first: codes.get(tables >> 4) ?? none, rest: codes.get((tables & 15) | 16) ?? none }
      }).filter((one) => one !== undefined)
      const pass = { from: bytes[after] ?? 0, to: bytes[after + 1] ?? 0, high: shift >> 4, low: shift & 15 }
      if (shown.length !== count || count === 0 || pass.to > 63 || pass.low > 13) return undefined
      at = onePass(new Bits(bytes, at), frame, shown, pass, restart)
    }
  }
  return frame === undefined || passes === 0 ? undefined : shownIn(frame, steps, ink, part)
}

function frameIn(about: Uint8Array, isRefined: boolean): Frame | undefined {
  const two = (at: number): number => ((about[at] ?? 0) << 8) | (about[at + 1] ?? 0)
  const height = two(1),
    width = two(3),
    count = about[5] ?? 0
  if (about[0] !== 8 || ![1, 3, 4].includes(count) || width * height === 0 || width * height > mostDots)
    return undefined
  const planes = Array.from({ length: count }, (_, i) => {
    const at = 6 + 3 * i,
      sizes = about[at + 1] ?? 0
    return { id: about[at] ?? 0, across: sizes >> 4, down: sizes & 15, table: about[at + 2] ?? 0 }
  })
  if (planes.some(({ across, down }) => across < 1 || across > 4 || down < 1 || down > 4)) return undefined
  const mostAcross = Math.max(...planes.map(({ across }) => across)),
    mostDown = Math.max(...planes.map(({ down }) => down))
  return {
    width,
    height,
    isRefined,
    mostAcross,
    mostDown,
    planes: planes.map((plane) => {
      const row = Math.ceil(width / (8 * mostAcross)) * plane.across,
        rows = Math.ceil(height / (8 * mostDown)) * plane.down
      return {
        ...plane,
        wide: Math.ceil((width * plane.across) / mostAcross / 8),
        high: Math.ceil((height * plane.down) / mostDown / 8),
        row,
        waves: new Int16Array(row * rows * 64),
        before: 0,
      }
    }),
  }
}

interface Shown {
  readonly plane: Plane
  readonly first: Codes
  readonly rest: Codes
}
/** Reads one pass and gives the place in the file after it. */
function onePass(bits: Bits, frame: Frame, shown: readonly Shown[], pass: Pass, restart: number): number {
  const blocks = new Blocks(bits, pass, frame.isRefined),
    alone = shown.length === 1 ? shown[0] : undefined
  const wide = alone?.plane.wide ?? Math.ceil(frame.width / (8 * frame.mostAcross)),
    high = alone?.plane.high ?? Math.ceil(frame.height / (8 * frame.mostDown))
  for (const { plane } of shown) plane.before = 0
  for (let unit = 0; unit < wide * high; unit++) {
    if (restart > 0 && unit > 0 && unit % restart === 0) {
      if (!bits.restart()) break
      blocks.skip = 0
      for (const { plane } of shown) plane.before = 0
    }
    const x = unit % wide,
      y = Math.floor(unit / wide)
    for (const { plane, first, rest } of shown) {
      if (alone !== undefined) {
        blocks.read(plane, (y * plane.row + x) * 64, first, rest)
        continue
      }
      for (let below = 0; below < plane.down; below++)
        for (let right = 0; right < plane.across; right++)
          blocks.read(plane, ((y * plane.down + below) * plane.row + x * plane.across + right) * 64, first, rest)
    }
    if (bits.isOver && blocks.skip === 0 && restart === 0) break
  }
  return bits.at
}

function shownIn(
  { planes, mostAcross, mostDown, width, height }: Frame,
  steps: ReadonlyMap<number, Uint16Array>,
  ink: number | undefined,
  part: Area,
): Pixels | undefined {
  if (part.x + part.width > width || part.y + part.height > height) return undefined
  const block = new Float32Array(64)
  const dots = planes.map(({ across, down, row, waves, table }) => {
    const left = Math.floor((part.x * across) / mostAcross / 8),
      top = Math.floor((part.y * down) / mostDown / 8),
      wide = Math.floor(((part.x + part.width - 1) * across) / mostAcross / 8) - left + 1,
      high = Math.floor(((part.y + part.height - 1) * down) / mostDown / 8) - top + 1,
      values = new Uint8ClampedArray(wide * high * 64),
      step = steps.get(table)
    for (let y = 0; y < high; y++)
      for (let x = 0; x < wide; x++) {
        const from = ((top + y) * row + left + x) * 64
        for (let i = 0; i < 64; i++) block[i] = (waves[from + i] ?? 0) * (step?.[i] ?? 1)
        dotsOf(block)
        for (let i = 0; i < 64; i++) values[(y * 8 + (i >> 3)) * wide * 8 + x * 8 + (i & 7)] = (block[i] ?? 0) + 128
      }
    return { values, across: across / mostAcross, down: down / mostDown, left: left * 8, top: top * 8, row: wide * 8 }
  })
  const picture = canvas(part.width, part.height),
    round = new Uint8ClampedArray(3)
  // Three planes are light and two differences of colour, unless a program from Adobe says that they are colours.
  const isLight = planes.length === 3 ? ink !== 0 : ink === 2
  for (let y = 0; y < part.height; y++)
    for (let x = 0; x < part.width; x++) {
      const [a = 0, b = 0, c = 0, d = 255] = dots.map(
        (plane) =>
          plane.values[
            (Math.floor((part.y + y) * plane.down) - plane.top) * plane.row +
              Math.floor((part.x + x) * plane.across) -
              plane.left
          ] ?? 0,
      )
      round[0] = isLight ? a + 1.402 * (c - 128) : a
      round[1] = isLight ? a - 0.344136 * (b - 128) - 0.714136 * (c - 128) : b
      round[2] = isLight ? a + 1.772 * (b - 128) : c
      const isGrey = planes.length === 1,
        share = planes.length === 4 ? d / 255 : 1
      const [red = 0, green = 0, blue = 0] = round
      picture.put(x, y, red * share, (isGrey ? red : green) * share, (isGrey ? red : blue) * share, 255)
    }
  return picture.done()
}
