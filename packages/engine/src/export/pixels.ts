import { inflated, joined } from './bytes.ts'

/** Dots of a picture in rows from the top: red, green and blue, and how solid each one is. */
export interface Pixels {
  readonly across: number
  readonly down: number
  readonly colours: Uint8Array
  readonly solid: Uint8Array
  readonly isSolid: boolean
}
export const mostDots = 25_000_000

export function canvas(across: number, down: number) {
  const colours = new Uint8Array(across * down * 3),
    solid = new Uint8Array(across * down)
  let isSolid = true
  return {
    put: (x: number, y: number, red: number, green: number, blue: number, alpha: number): void => {
      const at = y * across + x
      colours[at * 3] = red
      colours[at * 3 + 1] = green
      colours[at * 3 + 2] = blue
      solid[at] = alpha
      if (alpha !== 255) isSolid = false
    },
    done: (): Pixels => ({ across, down, colours, solid, isSolid }),
  }
}

export interface Png {
  readonly across: number
  readonly down: number
  readonly bits: number
  /** 0 grey, 2 colour, 3 numbers of a palette, 4 grey and alpha, 6 colour and alpha. */
  readonly type: number
  readonly isInterlaced: boolean
  readonly palette: Uint8Array
  readonly clear: Uint8Array | undefined
  readonly packed: Uint8Array
}
const samplesOf: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

export function readPng(bytes: Uint8Array): Png | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let palette = new Uint8Array(),
    clear: Uint8Array | undefined
  const packed: Uint8Array[] = []
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at),
      name = String.fromCharCode(...bytes.subarray(at + 4, at + 8)),
      data = bytes.subarray(at + 8, at + 8 + length)
    if (name === 'PLTE') palette = new Uint8Array(data)
    if (name === 'tRNS') clear = data
    if (name === 'IDAT') packed.push(data)
    if (name === 'IEND') break
    at += 12 + length
  }
  const across = view.getUint32(16),
    down = view.getUint32(20),
    bits = bytes[24] ?? 0,
    type = bytes[25] ?? 9
  if (samplesOf[type] === undefined || ![1, 2, 4, 8, 16].includes(bits) || packed.length === 0) return undefined
  return { across, down, bits, type, isInterlaced: bytes[28] === 1, palette, clear, packed: joined(packed) }
}

const wholePicture = [[0, 0, 1, 1]] as const
const sevenPasses = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const

export async function pngPixels(png: Png): Promise<Pixels | undefined> {
  const { across, down, bits, type, palette, clear } = png
  if (across * down > mostDots) return undefined
  const samples = samplesOf[type] ?? 1,
    step = Math.max(1, (samples * bits) / 8)
  const passes = (png.isInterlaced ? sevenPasses : wholePicture).map(([left, top, right, below]) => {
    const width = Math.ceil((across - left) / right),
      height = Math.ceil((down - top) / below)
    return { left, top, right, below, width, height, line: Math.ceil((width * samples * bits) / 8) }
  })
  const shown = passes.filter(({ width, height }) => width > 0 && height > 0),
    size = shown.reduce((sum, { line, height }) => sum + (line + 1) * height, 0)
  const raw = await inflated(png.packed, size)
  if (raw === undefined || raw.length < size) return undefined
  const picture = canvas(across, down),
    most = 2 ** bits - 1
  const sample = (row: Uint8Array, index: number): number => {
    if (bits === 8) return row[index] ?? 0
    if (bits === 16) return ((row[index * 2] ?? 0) << 8) | (row[index * 2 + 1] ?? 0)
    const at = index * bits
    return ((row[at >> 3] ?? 0) >> (8 - bits - (at & 7))) & most
  }
  const eight = (value: number): number => (bits === 16 ? value >> 8 : bits === 8 ? value : (value * 255) / most)
  const clearAt = (index: number): number => ((clear?.[index * 2] ?? 0) << 8) | (clear?.[index * 2 + 1] ?? 0)
  let at = 0
  for (const { left, top, right, below, width, height, line } of shown) {
    let above = new Uint8Array(line)
    for (let y = 0; y < height; y++) {
      const filter = raw[at] ?? 0,
        row = raw.subarray(at + 1, at + 1 + line)
      unfilter(row, above, filter, step)
      above = row
      at += line + 1
      for (let x = 0; x < width; x++) {
        const first = sample(row, x * samples),
          toX = left + x * right,
          toY = top + y * below
        if (type === 3)
          picture.put(
            toX,
            toY,
            palette[first * 3] ?? 0,
            palette[first * 3 + 1] ?? 0,
            palette[first * 3 + 2] ?? 0,
            clear?.[first] ?? 255,
          )
        else {
          const isGrey = samples < 3,
            green = isGrey ? first : sample(row, x * samples + 1),
            blue = isGrey ? first : sample(row, x * samples + 2)
          const isClear =
            clear !== undefined && first === clearAt(0) && (isGrey || (green === clearAt(1) && blue === clearAt(2)))
          const alpha = samples % 2 === 0 ? eight(sample(row, x * samples + samples - 1)) : isClear ? 0 : 255
          picture.put(toX, toY, eight(first), eight(green), eight(blue), alpha)
        }
      }
    }
  }
  return picture.done()
}
function unfilter(row: Uint8Array, above: Uint8Array, filter: number, step: number): void {
  if (filter === 0) return
  for (let i = 0; i < row.length; i++) {
    const a = i < step ? 0 : (row[i - step] ?? 0),
      b = above[i] ?? 0,
      c = i < step ? 0 : (above[i - step] ?? 0)
    const near = a + b - c,
      toA = Math.abs(near - a),
      toB = Math.abs(near - b),
      toC = Math.abs(near - c)
    const guess =
      filter === 1
        ? a
        : filter === 2
          ? b
          : filter === 3
            ? (a + b) >> 1
            : toA <= toB && toA <= toC
              ? a
              : toB <= toC
                ? b
                : c
    row[i] = (row[i] ?? 0) + guess
  }
}

/** The first picture of a GIF. */
export function gifPixels(bytes: Uint8Array): Pixels | undefined {
  const two = (at: number): number => (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8)
  const across = two(6),
    down = two(8),
    about = bytes[10] ?? 0
  if (across * down > mostDots) return undefined
  const colours = (flags: number, at: number) => bytes.subarray(at, at + (flags & 128 ? 3 * 2 ** ((flags & 7) + 1) : 0))
  const shared = colours(about, 13)
  let at = 13 + shared.length,
    clear = -1
  for (;;) {
    const kind = bytes[at]
    if (kind === 0x21) {
      if (bytes[at + 1] === 0xf9 && (bytes[at + 3] ?? 0) & 1) clear = bytes[at + 6] ?? -1
      at += 2
      while ((bytes[at] ?? 0) !== 0) at += (bytes[at] ?? 0) + 1
      at++
      continue
    }
    if (kind !== 0x2c) return undefined
    const left = two(at + 1),
      top = two(at + 3),
      width = two(at + 5),
      height = two(at + 7),
      flags = bytes[at + 9] ?? 0,
      own = colours(flags, at + 10),
      palette = own.length > 0 ? own : shared
    at += 10 + own.length
    if (width * height > mostDots) return undefined
    const smallest = bytes[at++] ?? 0,
      blocks: Uint8Array[] = []
    for (let size = bytes[at] ?? 0; size !== 0; size = bytes[at] ?? 0) {
      blocks.push(bytes.subarray(at + 1, at + 1 + size))
      at += size + 1
    }
    const dots = unpackGif(joined(blocks), smallest, width * height),
      picture = canvas(across, down)
    if (dots === undefined) return undefined
    const rows =
      flags & 64
        ? [
            [0, 8],
            [4, 8],
            [2, 4],
            [1, 2],
          ].flatMap(([from = 0, step = 1]) => {
            const some: number[] = []
            for (let y = from; y < height; y += step) some.push(y)
            return some
          })
        : undefined
    for (let i = 0; i < width * height; i++) {
      const row = Math.floor(i / width),
        x = left + (i % width),
        y = top + (rows?.[row] ?? row),
        dot = dots[i] ?? 0
      if (x < across && y < down && dot !== clear)
        picture.put(x, y, palette[dot * 3] ?? 0, palette[dot * 3 + 1] ?? 0, palette[dot * 3 + 2] ?? 0, 255)
    }
    const { colours: painted, solid } = picture.done()
    return { across, down, colours: painted, solid, isSolid: solid.every((one) => one === 255) }
  }
}
function unpackGif(packed: Uint8Array, smallest: number, count: number): Uint8Array | undefined {
  if (smallest < 1 || smallest > 11) return undefined
  const reset = 2 ** smallest,
    end = reset + 1
  const before = new Uint16Array(4096),
    last = new Uint8Array(4096),
    long = new Uint16Array(4096)
  for (let i = 0; i < reset; i++) {
    last[i] = i
    long[i] = 1
  }
  const out = new Uint8Array(count)
  let at = 0,
    size = smallest + 1,
    next = end + 1,
    previous = -1,
    bits = 0,
    held = 0
  const firstOf = (code: number): number => {
    let one = code
    while ((long[one] ?? 0) > 1) one = before[one] ?? 0
    return last[one] ?? 0
  }
  for (const byte of packed) {
    held |= byte << bits
    bits += 8
    while (bits >= size) {
      const code = held & (2 ** size - 1)
      held >>>= size
      bits -= size
      if (code === end || at >= count) return out
      if (code === reset) {
        size = smallest + 1
        next = end + 1
        previous = -1
        continue
      }
      if (code > next || (code === next && previous < 0)) return undefined
      if (previous >= 0 && next < 4096) {
        before[next] = previous
        last[next] = firstOf(code === next ? previous : code)
        long[next] = (long[previous] ?? 0) + 1
        next++
        if (next === 2 ** size && size < 12) size++
      }
      const length = long[code] ?? 0
      for (let one = code, i = length - 1; i >= 0; i--) {
        if (at + i < count) out[at + i] = last[one] ?? 0
        one = before[one] ?? 0
      }
      at += length
      previous = code
    }
  }
  return out
}

/** A BMP without packing, of 8, 24 or 32 bits a dot. That is what programs write today. */
export function bmpPixels(bytes: Uint8Array): Pixels | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const start = view.getUint32(10, true),
    head = view.getUint32(14, true),
    across = view.getInt32(18, true),
    high = view.getInt32(22, true),
    bits = view.getUint16(28, true),
    packing = view.getUint32(30, true),
    down = Math.abs(high),
    line = Math.ceil((across * bits) / 32) * 4
  if (![8, 24, 32].includes(bits) || packing !== 0 || across <= 0 || across * down > mostDots) return undefined
  if (start + line * down > bytes.length) return undefined
  const picture = canvas(across, down)
  for (let y = 0; y < down; y++) {
    const row = start + line * (high > 0 ? down - 1 - y : y)
    for (let x = 0; x < across; x++) {
      const at = bits === 8 ? 14 + head + (bytes[row + x] ?? 0) * 4 : row + (x * bits) / 8
      picture.put(x, y, bytes[at + 2] ?? 0, bytes[at + 1] ?? 0, bytes[at] ?? 0, 255)
    }
  }
  return picture.done()
}
