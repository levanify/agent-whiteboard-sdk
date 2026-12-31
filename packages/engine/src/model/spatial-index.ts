import { Result, Schema } from 'effect'
import { lastingId, record } from '../kernel/define/ids.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import type { Region, Viewport } from './viewport.ts'

export const objectId = lastingId('BoardObject', 'b_')
const bounds = record({
  id: objectId,
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite.check(Schema.isGreaterThan(0)),
  height: Schema.Finite.check(Schema.isGreaterThan(0)),
}).check(
  Schema.makeFilter(
    (o) =>
      Number.isFinite(o.x + o.width) && o.x + o.width > o.x && Number.isFinite(o.y + o.height) && o.y + o.height > o.y,
  ),
)
export type Bounds = typeof bounds.Type
type Sized = Pick<Bounds, 'id'> & Readonly<Record<'x' | 'y' | 'width' | 'height', number>>
interface Entry<Item extends Sized = Bounds> {
  readonly item: Item
  readonly order: number
}
type Tile<Item extends Sized> = Region &
  ({ readonly entries: readonly Entry<Item>[] } | { readonly tiles: readonly Tile<Item>[] })
export interface SpatialIndex<Item extends Sized = Bounds> {
  readonly visible: (view: Viewport) => readonly Item[]
  /** What touches this part of the board, in the order it was given. */
  readonly within: (region: Region) => readonly Item[]
}

const together = 8
const inParts = <T>(all: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, part) => all.slice(part * size, (part + 1) * size))
function tileOf<Item extends Sized>(entries: readonly Entry<Item>[]): Tile<Item> {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const { item } of entries) {
    left = Math.min(left, item.x)
    top = Math.min(top, item.y)
    right = Math.max(right, item.x + item.width)
    bottom = Math.max(bottom, item.y + item.height)
  }
  return { left, top, right, bottom, entries }
}
const joined = <Item extends Sized>(tiles: readonly Tile<Item>[]): Tile<Item> => ({
  left: Math.min(...tiles.map((tile) => tile.left)),
  top: Math.min(...tiles.map((tile) => tile.top)),
  right: Math.max(...tiles.map((tile) => tile.right)),
  bottom: Math.max(...tiles.map((tile) => tile.bottom)),
  tiles,
})
/**
 * Puts what is near each other into one tile: upright strips first, then pieces of those. This is done for each change
 * of the board, so everything is sorted only twice and not again in each half.
 */
export function split<Item extends Sized>(entries: readonly Entry<Item>[]): Tile<Item> {
  const strip = together * Math.ceil(Math.sqrt(entries.length / together))
  let tiles = inParts(
    entries.toSorted((a, b) => a.item.x - b.item.x),
    strip,
  )
    .flatMap((some) =>
      inParts(
        some.toSorted((a, b) => a.item.y - b.item.y),
        together,
      ),
    )
    .map(tileOf)
  while (tiles.length > together) tiles = inParts(tiles, together).map(joined)
  return joined(tiles)
}

export function collect<Item extends Sized>(tile: Tile<Item>, region: Region, add: (entry: Entry<Item>) => void): void {
  if (tile.left > region.right || tile.right < region.left || tile.top > region.bottom || tile.bottom < region.top)
    return
  if ('entries' in tile) {
    for (const entry of tile.entries) {
      const { x, y, width, height } = entry.item
      if (x <= region.right && x + width >= region.left && y <= region.bottom && y + height >= region.top) add(entry)
    }
  } else for (const part of tile.tiles) collect(part, region, add)
}

const allBounds = Schema.Array(bounds)
export function spatialIndex(objects: readonly (typeof bounds.Encoded)[]): SpatialIndex | Refusal {
  const result = readAs(allBounds, objects)
  if (Result.isFailure(result) || new Set(result.success.map((o) => o.id)).size !== result.success.length) {
    return refuse('invalid', 'Supply distinct board IDs and finite positive bounds')
  }
  return placeIndex(result.success)
}
/** The same for what is known to have good places, such as the frames of a board. */
export function placeIndex<Item extends Sized>(items: readonly Item[]): SpatialIndex<Item> {
  const root = split(items.map((item, order) => ({ item, order })))
  const within = (region: Region) => {
    const found: Entry<Item>[] = []
    collect(root, region, (entry) => found.push(entry))
    return found.sort((a, b) => a.order - b.order).map((entry) => entry.item)
  }
  return { within, visible: (view) => within(view.region) }
}
