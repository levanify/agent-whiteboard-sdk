import { Result, Schema } from 'effect'
import { record } from '../kernel/define/ids.ts'
import { readAs, type Unread } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'

const camera = record({
  center: record({ x: Schema.Finite, y: Schema.Finite }),
  zoom: Schema.Finite.check(Schema.isGreaterThan(0)),
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
})
type Read = Result.Result<typeof camera.Type, Unread>
export interface WorldPoint {
  readonly space: 'world'
  readonly x: number
  readonly y: number
}
export interface PixelPoint {
  readonly space: 'pixel'
  readonly x: number
  readonly y: number
}
export interface Region {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}
export interface Viewport {
  readonly request: { readonly what: 'object'; readonly place: string }
  readonly camera: typeof camera.Type
  readonly region: Region
  readonly project: (point: WorldPoint) => PixelPoint | Refusal
  readonly unproject: (point: PixelPoint) => WorldPoint | Refusal
  readonly pan: (delta: PixelPoint) => Viewport | Refusal
  readonly zoomAt: (anchor: PixelPoint, zoom: number) => Viewport | Refusal
}

const invalid = () =>
  refuse('invalid', 'Use finite coordinates and a positive zoom with a representable visible region')
function finite(p: PixelPoint | WorldPoint): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y)
}
function inSpace(
  p: PixelPoint | WorldPoint | null | undefined,
  space: PixelPoint['space'] | WorldPoint['space'],
): boolean {
  return p?.space === space && finite(p)
}
function point<T extends PixelPoint | WorldPoint>(p: T): T | Refusal {
  return finite(p) ? p : invalid()
}

const prefix = 'board.viewport:'

export function viewportAt(place: string | undefined): Viewport | Refusal | undefined {
  if (place === undefined || !place.startsWith(prefix)) return undefined
  if (place.length > 2000) return invalid()
  let result: Read
  try {
    result = readAs(camera, JSON.parse(place.slice(prefix.length)))
  } catch (error) {
    if (error instanceof SyntaxError) return invalid()
    throw error
  }
  return fromCamera(result)
}

export function viewport(input: typeof camera.Encoded): Viewport | Refusal {
  return fromCamera(readAs(camera, input))
}

function fromCamera(result: Read): Viewport | Refusal {
  if (Result.isFailure(result)) return invalid()
  const { center, width, height, zoom } = result.success
  const cx = width / 2,
    cy = height / 2
  const left = center.x - cx / zoom,
    right = center.x + cx / zoom
  const top = center.y - cy / zoom,
    bottom = center.y + cy / zoom
  if (![left, right, top, bottom].every(Number.isFinite) || left >= right || top >= bottom) return invalid()
  const project = (value: number, origin: number) => {
    const distance = value - origin
    return Number.isFinite(distance) ? distance * zoom : value * zoom - origin * zoom
  }
  const translate = (origin: number, pixels: number) => {
    const distance = pixels / zoom
    return Number.isFinite(distance) ? origin + distance : (origin * zoom + pixels) / zoom
  }
  const shift = (dx: number, dy: number, scale: number) =>
    viewport({ width, height, center: { x: center.x + dx, y: center.y + dy }, zoom: scale })
  const view: Viewport = {
    get request(): Viewport['request'] {
      return { what: 'object', place: prefix + JSON.stringify(result.success) }
    },
    camera: result.success,
    region: Object.freeze({ left, right, top, bottom }),
    project: (p) =>
      inSpace(p, 'world')
        ? point({ space: 'pixel', x: project(p.x, center.x) + cx, y: project(p.y, center.y) + cy })
        : invalid(),
    unproject: (p) =>
      inSpace(p, 'pixel')
        ? point({ space: 'world', x: translate(center.x, p.x - cx), y: translate(center.y, p.y - cy) })
        : invalid(),
    pan: (p) =>
      inSpace(p, 'pixel')
        ? viewport({ width, height, zoom, center: { x: translate(center.x, -p.x), y: translate(center.y, -p.y) } })
        : invalid(),
    zoomAt: (p, scale) => {
      if (!Number.isFinite(scale) || scale <= 0) return invalid()
      const change = 1 / zoom - 1 / scale
      const offset = (pixels: number) => (Number.isFinite(change) ? pixels * change : pixels / zoom - pixels / scale)
      return inSpace(p, 'pixel') ? shift(offset(p.x - cx), offset(p.y - cy), scale) : invalid()
    },
  }
  return Object.freeze(view)
}
