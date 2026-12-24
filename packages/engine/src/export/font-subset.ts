import { joined } from './bytes.ts'
import { pathSteps } from './path-steps.ts'

interface Table {
  readonly name: string
  readonly bytes: Uint8Array
}
const needed = ['OS/2', 'cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep']

/** The same TrueType font with only the outlines of these glyphs, so that a file with a few words stays small. */
export function subset(font: Uint8Array, used: ReadonlySet<number>): Uint8Array {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16,
      from = view.getUint32(at + 8)
    tables.set(String.fromCharCode(...font.subarray(at, at + 4)), font.subarray(from, from + view.getUint32(at + 12)))
  }
  const part = (name: string): Uint8Array => {
    const bytes = tables.get(name)
    if (bytes === undefined) throw new Error(`The font has no ${name} table`)
    return bytes
  }
  const glyf = part('glyf'),
    glyfView = viewOf(glyf),
    head = new Uint8Array(part('head')),
    count = viewOf(part('maxp')).getUint16(4),
    loca = viewOf(part('loca')),
    isLong = viewOf(head).getUint16(50) === 1
  const startOf = (glyph: number): number => (isLong ? loca.getUint32(glyph * 4) : loca.getUint16(glyph * 2) * 2)

  const kept = new Set([0]),
    waiting = [0, ...used]
  for (let glyph = waiting.pop(); glyph !== undefined; glyph = waiting.pop()) {
    if (glyph >= count) continue
    kept.add(glyph)
    const start = startOf(glyph)
    if (startOf(glyph + 1) === start || glyfView.getInt16(start) >= 0) continue
    // A glyph made of others names them one after another, each with flags that say how long its entry is.
    for (let at = start + 10, more = true; more; ) {
      const flags = glyfView.getUint16(at),
        inside = glyfView.getUint16(at + 2)
      if (!kept.has(inside)) waiting.push(inside)
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0)
      more = (flags & 32) !== 0
    }
  }
  const outlines: Uint8Array[] = [],
    places = new DataView(new ArrayBuffer((count + 1) * 4))
  let size = 0
  for (let glyph = 0; glyph < count; glyph++) {
    places.setUint32(glyph * 4, size)
    if (!kept.has(glyph)) continue
    const outline = glyf.subarray(startOf(glyph), startOf(glyph + 1)),
      padded = new Uint8Array((outline.length + 3) & ~3)
    padded.set(outline)
    outlines.push(padded)
    size += padded.length
  }
  places.setUint32(count * 4, size)
  viewOf(head).setUint16(50, 1)
  viewOf(head).setUint32(8, 0)
  tables.set('glyf', joined(outlines))
  tables.set('loca', new Uint8Array(places.buffer))
  tables.set('head', head)
  return fontOf(
    needed.flatMap((name) => {
      const bytes = tables.get(name)
      return bytes === undefined ? [] : [{ name, bytes }]
    }),
  )
}
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** A font with other outlines than those of TrueType, as a TrueType font with only these glyphs under the same numbers. */
export function redrawn(
  unitsPerEm: number,
  metrics: { readonly ascent: number; readonly descent: number },
  used: ReadonlySet<number>,
  outline: (glyph: number) => string,
  advance: (glyph: number) => number,
): Uint8Array {
  const count = Math.max(0, ...used) + 1,
    places = new DataView(new ArrayBuffer((count + 1) * 4)),
    widths = new DataView(new ArrayBuffer(count * 4)),
    outlines: Uint8Array[] = []
  let size = 0,
    mostPoints = 0,
    mostRings = 0
  const bounds = { left: 0, bottom: 0, right: 0, top: 0 }
  for (let glyph = 0; glyph < count; glyph++) {
    places.setUint32(glyph * 4, size)
    if (!used.has(glyph)) continue
    widths.setUint16(glyph * 4, Math.round(advance(glyph) * unitsPerEm))
    const rings = ringsOf(outline(glyph)),
      points = rings.flat()
    if (points.length === 0) continue
    const left = points.reduce((least, one) => Math.min(least, one.x), Infinity),
      right = points.reduce((most, one) => Math.max(most, one.x), -Infinity),
      bottom = points.reduce((least, one) => Math.min(least, one.y), Infinity),
      top = points.reduce((most, one) => Math.max(most, one.y), -Infinity),
      bytes = (10 + rings.length * 2 + 2 + points.length * 5 + 3) & ~3,
      drawn = new DataView(new ArrayBuffer(bytes))
    widths.setInt16(glyph * 4 + 2, left)
    drawn.setInt16(0, rings.length)
    for (const [i, side] of [left, bottom, right, top].entries()) drawn.setInt16(2 + i * 2, side)
    let at = 10,
      last = -1
    for (const ring of rings) {
      last += ring.length
      drawn.setUint16(at, last)
      at += 2
    }
    at += 2
    for (const one of points) drawn.setUint8(at++, one.on ? 1 : 0)
    for (const axis of ['x', 'y'] as const) {
      let before = 0
      for (const one of points) {
        drawn.setInt16(at, one[axis] - before)
        before = one[axis]
        at += 2
      }
    }
    outlines.push(new Uint8Array(drawn.buffer))
    size += bytes
    mostPoints = Math.max(mostPoints, points.length)
    mostRings = Math.max(mostRings, rings.length)
    bounds.left = Math.min(bounds.left, left)
    bounds.right = Math.max(bounds.right, right)
    bounds.bottom = Math.min(bounds.bottom, bottom)
    bounds.top = Math.max(bounds.top, top)
  }
  places.setUint32(count * 4, size)
  const head = new DataView(new ArrayBuffer(54)),
    hhea = new DataView(new ArrayBuffer(36)),
    maxp = new DataView(new ArrayBuffer(32))
  head.setUint32(0, 0x00010000)
  head.setUint32(4, 0x00010000)
  head.setUint32(12, 0x5f0f3cf5)
  head.setUint16(18, unitsPerEm)
  for (const [i, side] of [bounds.left, bounds.bottom, bounds.right, bounds.top].entries())
    head.setInt16(36 + i * 2, side)
  head.setUint16(46, 8)
  head.setInt16(48, 2)
  head.setInt16(50, 1)
  hhea.setUint32(0, 0x00010000)
  hhea.setInt16(4, Math.round(metrics.ascent * unitsPerEm))
  hhea.setInt16(6, -Math.round(metrics.descent * unitsPerEm))
  hhea.setUint16(10, unitsPerEm)
  hhea.setInt16(18, 1)
  hhea.setUint16(34, count)
  maxp.setUint32(0, 0x00010000)
  maxp.setUint16(4, count)
  maxp.setUint16(6, mostPoints)
  maxp.setUint16(8, mostRings)
  maxp.setUint16(14, 2)
  return fontOf([
    { name: 'glyf', bytes: joined(outlines) },
    ...Object.entries({ head, hhea, hmtx: widths, loca: places, maxp }).map(([name, { buffer }]) => ({
      name,
      bytes: new Uint8Array(buffer),
    })),
  ])
}
interface Dot {
  readonly x: number
  readonly y: number
  readonly on: boolean
}
/** The closed lines of a glyph in whole units. TrueType has only curves with one handle, so others become several. */
function ringsOf(path: string): readonly (readonly Dot[])[] {
  const rings: Dot[][] = []
  let x = 0,
    y = 0
  const put = (toX: number, toY: number, on = true): void => {
    rings.at(-1)?.push({ x: Math.round(toX), y: Math.round(toY), on })
  }
  for (const { kind, at } of pathSteps(path) ?? []) {
    const [a = 0, b = 0, c = 0, d = 0, toX = 0, toY = 0] = at
    if (kind === 'M') rings.push([])
    if (kind === 'M' || kind === 'L') put(a, b)
    if (kind === 'Q') {
      put(a, b, false)
      put(c, d)
    }
    if (kind === 'C') {
      const bend = Math.hypot(toX - 3 * c + 3 * a - x, toY - 3 * d + 3 * b - y),
        pieces = Math.max(1, Math.ceil(Math.cbrt((bend * Math.sqrt(3)) / 36 / closeEnough)))
      const on = (t: number, from: number, first: number, second: number, to: number): number =>
        (1 - t) ** 3 * from + 3 * (1 - t) ** 2 * t * first + 3 * (1 - t) * t ** 2 * second + t ** 3 * to
      const slope = (t: number, from: number, first: number, second: number, to: number): number =>
        3 * (1 - t) ** 2 * (first - from) + 6 * (1 - t) * t * (second - first) + 3 * t ** 2 * (to - second)
      for (let i = 0; i < pieces; i++) {
        const start = i / pieces,
          end = (i + 1) / pieces
        // The handle that is right for both ends of the piece, in the middle between what each of them asks for.
        const handle = (...line: [number, number, number, number]): number =>
          (on(start, ...line) + on(end, ...line)) / 2 + (slope(start, ...line) - slope(end, ...line)) / pieces / 4
        put(handle(x, a, c, toX), handle(y, b, d, toY), false)
        put(on(end, x, a, c, toX), on(end, y, b, d, toY))
      }
    }
    x = at.at(-2) ?? x
    y = at.at(-1) ?? y
  }
  // A line that ends where it began would have that point twice.
  return rings.flatMap((ring) => {
    const first = ring[0],
      last = ring.at(-1),
      isTwice = ring.length > 1 && last?.on === true && first?.x === last.x && first.y === last.y
    const one = isTwice ? ring.slice(0, -1) : ring
    return one.length < 3 ? [] : [one]
  })
}
/** In units of the font, of which most have a thousand in the height of a line. */
const closeEnough = 0.5

function fontOf(tables: readonly Table[]): Uint8Array {
  const power = Math.floor(Math.log2(tables.length)),
    head = new DataView(new ArrayBuffer(12 + tables.length * 16))
  head.setUint32(0, 0x00010000)
  head.setUint16(4, tables.length)
  head.setUint16(6, 2 ** power * 16)
  head.setUint16(8, power)
  head.setUint16(10, (tables.length - 2 ** power) * 16)
  const parts: Uint8Array[] = [new Uint8Array(head.buffer)]
  let at = head.byteLength
  for (const [index, { name, bytes }] of tables.entries()) {
    const padded = new Uint8Array((bytes.length + 3) & ~3),
      entry = 12 + index * 16
    padded.set(bytes)
    const words = viewOf(padded)
    let sum = 0
    for (let i = 0; i < padded.length; i += 4) sum = (sum + words.getUint32(i)) >>> 0
    for (let i = 0; i < 4; i++) head.setUint8(entry + i, name.charCodeAt(i))
    head.setUint32(entry + 4, sum)
    head.setUint32(entry + 8, at)
    head.setUint32(entry + 12, bytes.length)
    parts.push(padded)
    at += padded.length
  }
  return joined(parts)
}
