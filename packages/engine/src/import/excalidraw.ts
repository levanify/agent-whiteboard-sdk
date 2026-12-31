import { Result, Schema } from 'effect'
import { pictureSize } from '../drawing/pictures/picture-size.ts'
import { strokeFace } from '../edits/frames/draw-stroke.ts'
import { freshIds } from '../edits/frames/insert-frames.ts'
import { named } from '../kernel/define/exactly.ts'
import { ifReads, mustBe, readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { orElse } from '../kernel/define/rewriting.ts'
import { type Connector, connected, framesOf } from '../model/connector.ts'
import { type Frame, frame, groupId } from '../model/frame.ts'
import { webAddress, webLink } from '../model/link.ts'
import { byteLimit, pictureHeight } from '../model/media.ts'
import { outlineBox } from '../model/shape.ts'
import { firstStyle } from '../model/style.ts'
import { base64, fromBase64 } from '../xml/base64.ts'
import { colourOf, lineLook, placeOf, sectionStyle, shapeStyle, textStyle } from './excalidraw-looks.ts'
import type { Imported } from './insert.ts'
import { Notes } from './notes.ts'

const mostElements = 10_000,
  mostSamples = 4_096,
  /** Letters of all pictures together, each as often as it shows. It is what the server takes in one change. */
  mostPictures = 12 * 1024 * 1024

const end = orElse(Schema.optional(Schema.NullOr(Schema.Struct({ elementId: Schema.String }))), null)
const cropping = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
  naturalWidth: Schema.Finite.check(Schema.isGreaterThan(0)),
  naturalHeight: Schema.Finite.check(Schema.isGreaterThan(0)),
})
/** What we use of an element. A program may leave out or add fields, so only the place has to be there. */
const element = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  x: Schema.Finite,
  y: Schema.Finite,
  width: orElse(Schema.Finite, 0),
  height: orElse(Schema.Finite, 0),
  angle: orElse(Schema.Finite, 0),
  strokeColor: orElse(Schema.String, '#1e1e1e'),
  backgroundColor: orElse(Schema.String, 'transparent'),
  strokeWidth: orElse(Schema.Finite.check(Schema.isGreaterThan(0)), 2),
  strokeStyle: orElse(Schema.String, 'solid'),
  opacity: orElse(Schema.Finite, 100),
  roughness: orElse(Schema.Finite, 0),
  fillStyle: orElse(Schema.String, 'solid'),
  roundness: Schema.optional(Schema.Unknown),
  groupIds: orElse(Schema.Array(Schema.String), []),
  frameId: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  isDeleted: orElse(Schema.Boolean, false),
  locked: orElse(Schema.Boolean, false),
  link: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  name: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  text: orElse(Schema.String, ''),
  originalText: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  fontSize: orElse(Schema.Finite.check(Schema.isGreaterThan(0)), 20),
  fontFamily: orElse(Schema.Finite, 2),
  textAlign: orElse(Schema.String, ''),
  verticalAlign: orElse(Schema.String, ''),
  containerId: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  points: orElse(
    Schema.Array(Schema.TupleWithRest(Schema.Tuple([Schema.Finite, Schema.Finite]), [Schema.Unknown])),
    [],
  ),
  pressures: orElse(Schema.Array(Schema.Finite), []),
  startBinding: end,
  endBinding: end,
  startArrowhead: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  endArrowhead: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  elbowed: orElse(Schema.Boolean, false),
  fileId: orElse(Schema.optional(Schema.NullOr(Schema.String)), null),
  crop: orElse(Schema.optional(Schema.NullOr(cropping)), null),
  scale: orElse(Schema.Tuple([Schema.Finite, Schema.Finite]), [1, 1]),
})
type Element = typeof element.Type
const file = Schema.Struct({ dataURL: Schema.String })
const drawing = Schema.Struct({
  type: Schema.Literals(['excalidraw', 'excalidraw/clipboard']),
  elements: Schema.Array(Schema.Unknown),
  files: orElse(named(Schema.String, Schema.Unknown), {}),
})
interface Point {
  readonly x: number
  readonly y: number
}

/** The picture in a data address, or nothing if a board cannot hold it. */
function pictureIn(address: string) {
  const [, data] = /^data:[\w/+.-]+;base64,([\s\S]*)$/.exec(address) ?? []
  if (data === undefined || data.length > (byteLimit * 4) / 3 + 1_000) return undefined
  const bytes = fromBase64(data.replaceAll(/\s/g, '')),
    size = bytes.length < 30 ? undefined : pictureSize(bytes)
  if (size === undefined || bytes.length > byteLimit || size.across * size.down > 200_000_000) return undefined
  return { kind: 'picture' as const, type: size.type, across: size.across, down: size.down, data: base64(bytes) }
}

/** Reads the file format that Excalidraw documents. It says what is not carried over instead of leaving it out in silence. */
export function readExcalidraw(source: string, next: () => string): Imported | Refusal {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch (error) {
    if (error instanceof SyntaxError) return refuse('invalid', 'This is not an Excalidraw file')
    throw error
  }
  const read = readAs(drawing, value)
  if (Result.isFailure(read)) return refuse('invalid', 'This is not an Excalidraw file')
  if (read.success.elements.length > mostElements)
    return refuse('too_large', `Choose a drawing with at most ${mostElements} shapes`)
  const notes = new Notes(),
    elements: Element[] = [],
    ids = new Set<string>()
  for (const one of read.success.elements) {
    const known = readAs(element, one)
    if (Result.isFailure(known) || ids.has(known.success.id)) notes.add('Something in the file could not be read')
    else if (!known.success.isDeleted) {
      ids.add(known.success.id)
      elements.push(known.success)
    }
  }
  const reading = new Reading(elements, read.success.files, notes),
    made = reading.all()
  if (reading.pictures > mostPictures)
    return refuse(
      'too_large',
      'The pictures in this drawing are too large together. Take some out, or make them smaller',
    )
  if (made.frames.length + made.connectors.length === 0)
    return refuse('invalid', 'There is nothing in this drawing that a board can show')
  // Reading gives every part a plain number. A board needs IDs that no other board has.
  const fresh = freshIds(made, next)
  return isRefusal(fresh) ? fresh : { ...fresh, leftOut: notes.all }
}

type Draft = typeof frame.Encoded
class Reading {
  readonly #elements: readonly Element[]
  readonly #files: Readonly<Record<string, unknown>>
  readonly #notes: Notes
  readonly #byId: ReadonlyMap<string, Element>
  /** The frames by the ID that their element has in the drawing, and by their own. */
  readonly #frames = new Map<string, Frame>()
  readonly #boxes = new Map<string, Frame>()
  readonly #words = new Map<string, Element>()
  readonly #groups = new Map<string, NonNullable<Frame['group']>>()
  /** How many letters its pictures take so far. No more of them are read once that is too many. */
  pictures = 0
  constructor(elements: readonly Element[], files: Readonly<Record<string, unknown>>, notes: Notes) {
    this.#elements = elements
    this.#files = files
    this.#notes = notes
    this.#byId = new Map(elements.map((one) => [one.id, one]))
    for (const one of elements)
      if (one.type === 'text' && one.containerId && this.#byId.has(one.containerId))
        this.#words.set(one.containerId, one)
  }

  all(): { readonly frames: readonly Frame[]; readonly connectors: readonly Connector[] } {
    const lines: Element[] = []
    let count = 0
    const add = (one: Element, make: (one: Element, id: string) => Draft | undefined): void => {
      const link = one.link ? ifReads(webLink, one.link.trim()) : undefined,
        draft = make(one, `b_${++count}`),
        made = readAs(
          frame,
          draft && { ...draft, ...(link === undefined || draft.artwork?.kind === 'link' ? {} : { link }) },
        )
      if (Result.isFailure(made)) {
        this.#notes.add('Something in the file could not be read')
        return
      }
      this.#frames.set(one.id, made.success)
      this.#boxes.set(made.success.id, made.success)
      if (one.link && link === undefined) this.#notes.add('A link that is not a web or mail address')
      if (one.locked) this.#notes.add('Something locked came in unlocked')
    }
    const isDrawnByHand = this.#elements.some((one) => one.roughness > 0 || one.type === 'text')
    if (isDrawnByHand) this.#notes.add('Hand-drawn lines and lettering became plain ones')
    for (const one of inPaintOrder(this.#elements)) {
      if (this.#words.get(one.containerId ?? '') === one || one.type === 'selection') continue
      if (isLoop(one)) add(one, this.#closed)
      else if (one.type === 'arrow' || one.type === 'line') lines.push(one)
      else add(one, this.#frame)
    }
    const connectors: Connector[] = []
    for (const [index, one] of lines.entries()) {
      const edge = this.#connector(one, `e_${index + 1}`)
      if (edge !== undefined) connectors.push(edge)
      else add(one, this.#stroke)
    }
    return { frames: this.#nested(this.#frames), connectors }
  }

  readonly #frame = (one: Element, id: string): Draft | undefined => {
    const words = this.#words.get(one.id),
      box = { id, parent: null, x: one.x, y: one.y, ...sizeOf(one), clip: true, locked: false },
      says = words === undefined ? '' : textOf(words)
    switch (one.type) {
      case 'rectangle':
      case 'diamond':
      case 'ellipse': {
        const preset = one.type !== 'rectangle' ? one.type : one.roundness ? 'rounded' : 'rect'
        return { ...box, ...this.#group(one), label: says, style: shapeStyle(preset, one, words, this.#notes) }
      }
      case 'text':
        return { ...box, ...roomFor(one), ...this.#group(one), label: textOf(one), style: textStyle(one) }
      case 'frame':
      case 'magicframe':
        return { ...box, label: one.name ?? 'Frame', style: sectionStyle(one) }
      case 'embeddable':
      case 'iframe': {
        const address = webAddress(one.link ?? '')?.href,
          label = says || (address === undefined ? (one.link ?? 'Embedded page') : '')
        return {
          ...box,
          ...this.#group(one),
          label,
          ...(address === undefined
            ? { style: shapeStyle('rect', one, words, this.#notes) }
            : { artwork: { kind: 'link', address }, ...lookOf(one) }),
        }
      }
      case 'image':
        return this.#picture(one, box)
      case 'freedraw':
        return this.#stroke(one, id)
      default:
        this.#notes.add(`A shape of the kind ${one.type.slice(0, 40)} became a box`)
        return { ...box, label: says }
    }
  }
  #picture(one: Element, box: Omit<Draft, 'label'>): Draft {
    const known = readAs(file, this.#files[one.fileId ?? '']),
      artwork = Result.isSuccess(known) && this.pictures <= mostPictures ? pictureIn(known.success.dataURL) : undefined
    this.pictures += artwork?.data.length ?? 0
    if (artwork === undefined) {
      this.#notes.add(
        'A picture that is missing, larger than 2 MB or of another kind than PNG, JPEG, GIF or BMP became an empty box',
      )
      return { ...box, label: 'Picture' }
    }
    const { width } = box,
      crop = one.crop ? cropOf(one.crop, artwork) : undefined,
      height = pictureHeight({ ...artwork, crop }, width)
    return {
      ...box,
      ...this.#group(one),
      label: 'Picture',
      height,
      artwork: {
        ...artwork,
        ...(crop === undefined ? {} : { crop }),
        ...(one.roundness ? { corner: Math.min(32, width / 4, height / 4) } : {}),
      },
      ...lookOf(one),
    }
  }
  /** A line that ends where it starts is a shape with an outline of its own. */
  readonly #closed = (one: Element, id: string): Draft | undefined => {
    const path = thinned(pathOf(one, true)),
      box = around(path)
    if (box.width < 1 || box.height < 1) return this.#stroke(one, id)
    const words = this.#words.get(one.id),
      { degrees: _turned, ...look } = shapeStyle('rect', one, words, this.#notes),
      half = look.borderWidth / 2
    const steps = path.map(({ x, y }) => {
      const share = (at: number, from: number, size: number) => Math.round(((at - from) / size) * outlineBox)
      return `${share(x, box.x, box.width)} ${share(y, box.y, box.height)}`
    })
    return {
      ...{ id, parent: null, clip: true, locked: false, ...this.#group(one) },
      // The border of a frame is inside of it. That of a line is on both sides.
      ...{ x: box.x - half, y: box.y - half, width: box.width + 2 * half, height: box.height + 2 * half },
      label: words === undefined ? '' : textOf(words),
      style: { ...look, outline: `M${steps.join('L')}Z` },
    }
  }
  /** A stroke of a pen, and a line that a connector cannot be, such as one that ends where it starts. */
  readonly #stroke = (one: Element, id: string): Draft | undefined => {
    const isPen = one.type === 'freedraw',
      path = pathOf(one, true),
      // Excalidraw draws a pen about three times as wide as a line of the same width.
      width = Math.min(1_000, one.strokeWidth * (isPen ? 3 : 1)),
      colour = colourOf(one.strokeColor) ?? '#1e1e1e'
    if (!isPen) {
      if (one.strokeStyle !== 'solid') this.#notes.add('A dashed or dotted outline that a pen drew became a solid one')
      const words = this.#words.get(one.id)
      if (words !== undefined && textOf(words) !== '')
        this.#notes.add(`The text on a line is gone: ${textOf(words).slice(0, 60)}`)
    } else if (isClosed(one) && colourOf(one.backgroundColor) !== undefined)
      this.#notes.add('An outline that a pen drew lost its fill')
    const samples = path.map((point, index) => ({
      ...point,
      pressure: isPen ? Math.min(1, Math.max(0.05, one.pressures[index] ?? 1)) : 1,
    }))
    const face = strokeFace(thinned(samples), { width, colour, smooth: isPen })
    return face === undefined
      ? undefined
      : { id, parent: null, ...face, label: '', clip: true, locked: false, ...this.#group(one), ...lookOf(one) }
  }
  #group({ groupIds }: Element): { readonly group?: NonNullable<Frame['group']> } {
    const outer = groupIds.at(-1)
    if (outer === undefined) return {}
    if (groupIds.length > 1) this.#notes.add('Groups inside a group became one group')
    const group = this.#groups.get(outer) ?? mustBe(groupId, `g_${this.#groups.size + 1}`)
    this.#groups.set(outer, group)
    return { group }
  }

  /** The frame that an end of a line holds on to, and the side of it. Lines and strokes cannot be held. */
  #end(id: string | undefined, at: Point) {
    const held = this.#byId.get(id ?? ''),
      item = this.#frames.get(id ?? '')
    return held === undefined || item === undefined || held.type === 'freedraw'
      ? at
      : { id: item.id, side: sideOf(held, at) }
  }
  #connector(one: Element, id: string): Connector | undefined {
    const path = pathOf(one, false),
      first = path[0],
      last = path.at(-1)
    if (first === undefined || last === undefined || path.length > 102) return undefined
    const from = this.#end(one.startBinding?.elementId, first),
      held = this.#end(one.endBinding?.elementId, last),
      to = 'id' in from && 'id' in held && from.id === held.id ? last : held
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1 && !('id' in from && 'id' in to)) return undefined
    const words = this.#words.get(one.id),
      isRouted = one.elbowed && 'id' in from && 'id' in to
    const made = connected(
      {
        id,
        from,
        to,
        label: words === undefined ? '' : textOf(words),
        bends: isRouted ? [] : path.slice(1, -1),
        ...lineLook(one, words, this.#notes),
      },
      (frame) => this.#boxes.get(frame),
    )
    if (isRefusal(made)) return undefined
    if (one.link) this.#notes.add('A link on a line')
    if ((one.frameId || one.groupIds.length > 0) && framesOf(made).length < 2)
      this.#notes.add('A line does not move with its group or its frame, unless both its ends are on shapes')
    return made
  }

  /** Puts what is in a frame of the drawing into that frame, and parents before what is in them. */
  #nested(frames: ReadonlyMap<string, Frame>): readonly Frame[] {
    const roots: Frame[] = [],
      inside = new Map<string, Frame[]>()
    for (const [id, item] of frames) {
      const holder = this.#byId.get(id)?.frameId ?? '',
        parent = frames.get(holder)
      const isHolder = parent !== undefined && holder !== id && !this.#byId.get(holder)?.frameId
      if (!isHolder) {
        roots.push(item)
        continue
      }
      const list = inside.get(parent.id) ?? []
      list.push(mustBe(frame, { ...item, parent: parent.id, x: item.x - parent.x, y: item.y - parent.y }))
      inside.set(parent.id, list)
    }
    return roots.flatMap((item) => {
      const own = inside.get(item.id) ?? []
      if (own.length < 1_000) return [item, ...own]
      this.#notes.add('A frame with more than 1000 shapes in it no longer holds them')
      return [item, ...own.map((one) => mustBe(frame, { ...one, parent: null, x: one.x + item.x, y: one.y + item.y }))]
    })
  }
}

const sizeOf = ({ width, height }: Element) => ({
  width: Math.max(1, Math.abs(width)),
  height: Math.max(1, Math.abs(height)),
})
/** Our letters are a little wider than those of a drawing, so that text without a box gets some room. */
function roomFor(one: Element) {
  const { width, height } = sizeOf(one),
    more = one.fontSize * 1.6,
    share = one.textAlign === 'center' ? 0.5 : one.textAlign === 'right' ? 1 : 0
  return { x: one.x - more * share, width: width + more, height: height + one.fontSize * 0.2 }
}
/** How far something without a style of its own is turned, and how solid it is. */
function lookOf(one: Element) {
  const [across, down] = one.scale,
    // Only pictures have a scale, and below zero it mirrors them.
    place = {
      ...placeOf(one),
      ...(across < 0 ? { flipX: true as const } : {}),
      ...(down < 0 ? { flipY: true as const } : {}),
    }
  return Object.keys(place).length === 0 ? {} : { style: { ...firstStyle('rect'), ...place } }
}
/** The part of a picture that shows, in its own dots. */
function cropOf(crop: typeof cropping.Type, { across, down }: { readonly across: number; readonly down: number }) {
  const part = (from: number, long: number, whole: number, dots: number) => {
    const start = Math.min(dots - 1, Math.max(0, Math.round((from / whole) * dots)))
    return [start, Math.max(1, Math.min(dots - start, Math.round((long / whole) * dots)))] as const
  }
  const [x, width] = part(crop.x, crop.width, crop.naturalWidth, across),
    [y, height] = part(crop.y, crop.height, crop.naturalHeight, down)
  return { x, y, width, height }
}
const textOf = ({ originalText, text }: Element): string => (originalText ?? text).toWellFormed().slice(0, 32_767)

/** Frames lie under what is in them. */
function inPaintOrder(elements: readonly Element[]): readonly Element[] {
  const isFrame = ({ type }: Element): boolean => type === 'frame' || type === 'magicframe'
  return [...elements.filter(isFrame), ...elements.filter((one) => !isFrame(one))]
}

/** The points of a line on the page. For a pen, a round line gets points between, on a curve through all of them. */
/** Excalidraw closes and fills a line whose ends are this near. */
function isClosed({ points }: Element): boolean {
  const [first, last] = [points[0], points.at(-1)]
  return (
    points.length > 3 && Math.hypot((first?.[0] ?? 0) - (last?.[0] ?? 0), (first?.[1] ?? 0) - (last?.[1] ?? 0)) <= 8
  )
}
const isLoop = (one: Element): boolean => one.type === 'line' && isClosed(one)
function around(points: readonly Point[]) {
  const least = (list: readonly number[]) => list.reduce((a, b) => Math.min(a, b), Infinity),
    most = (list: readonly number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity)
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)],
    [x, y] = [least(xs), least(ys)]
  return { x, y, width: most(xs) - x, height: most(ys) - y }
}
function pathOf(one: Element, isPen: boolean): readonly Point[] {
  const given = one.points.map(([x, y]) => ({ x: one.x + x, y: one.y + y })),
    points = isPen && one.type !== 'freedraw' && one.roundness ? curved(given) : given
  if (one.angle === 0) return points
  const box = around(points),
    midX = box.x + box.width / 2,
    midY = box.y + box.height / 2,
    cos = Math.cos(one.angle),
    sin = Math.sin(one.angle)
  return points.map(({ x, y }) => ({
    x: midX + (x - midX) * cos - (y - midY) * sin,
    y: midY + (x - midX) * sin + (y - midY) * cos,
  }))
}
function curved(points: readonly Point[]): readonly Point[] {
  if (points.length < 3 || points.length > 400) return points
  const steps = 8
  return points.flatMap((b, index) => {
    const c = points[index + 1]
    if (c === undefined) return [b]
    const a = points[index - 1] ?? b,
      d = points[index + 2] ?? c
    return Array.from({ length: steps }, (_, step) => {
      const t = step / steps
      const on = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
      return { x: on(a.x, b.x, c.x, d.x), y: on(a.y, b.y, c.y, d.y) }
    })
  })
}
/** Keeps every so many points, and always the last. */
function thinned<T>(samples: readonly T[]): readonly T[] {
  if (samples.length <= mostSamples) return samples
  const every = Math.ceil(samples.length / (mostSamples - 1))
  return samples.filter((_, index) => index % every === 0 || index === samples.length - 1)
}
function sideOf(one: Element, at: Point): 'left' | 'right' | 'top' | 'bottom' {
  const { width, height } = sizeOf(one),
    x = at.x - one.x - width / 2,
    y = at.y - one.y - height / 2,
    cos = Math.cos(-one.angle),
    sin = Math.sin(-one.angle)
  const across = (x * cos - y * sin) / width,
    down = (x * sin + y * cos) / height
  return Math.abs(across) > Math.abs(down) ? (across < 0 ? 'left' : 'right') : down < 0 ? 'top' : 'bottom'
}
