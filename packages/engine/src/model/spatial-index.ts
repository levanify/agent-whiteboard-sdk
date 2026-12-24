import { z } from 'zod'
import { lastingId, record } from '../kernel/define/ids.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import type { Region, Viewport } from './viewport.ts'

export const objectId = lastingId('BoardObject', 'b_')
const bounds = record({
  id: objectId,
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
}).refine(
  (o) =>
    Number.isFinite(o.x + o.width) && o.x + o.width > o.x && Number.isFinite(o.y + o.height) && o.y + o.height > o.y,
)
export type Bounds = z.output<typeof bounds>
interface Entry {
  readonly item: Bounds
  readonly order: number
}
type Tile = Region & ({ readonly entries: readonly Entry[] } | { readonly first: Tile; readonly second: Tile })
export interface SpatialIndex {
  readonly visible: (view: Viewport) => readonly Bounds[]
}

function split(entries: readonly Entry[]): Tile {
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
  if (entries.length <= 8) return { left, top, right, bottom, entries }
  const axis = right - left >= bottom - top ? 'x' : 'y'
  const sorted = entries.toSorted((a, b) => a.item[axis] - b.item[axis])
  const middle = Math.floor(entries.length / 2)
  return { left, top, right, bottom, first: split(sorted.slice(0, middle)), second: split(sorted.slice(middle)) }
}

function collect(tile: Tile, region: Region, add: (entry: Entry) => void): void {
  if (tile.left > region.right || tile.right < region.left || tile.top > region.bottom || tile.bottom < region.top)
    return
  if ('entries' in tile) {
    for (const entry of tile.entries) {
      const { x, y, width, height } = entry.item
      if (x <= region.right && x + width >= region.left && y <= region.bottom && y + height >= region.top) add(entry)
    }
  } else {
    collect(tile.first, region, add)
    collect(tile.second, region, add)
  }
}

export function spatialIndex(objects: readonly z.input<typeof bounds>[]): SpatialIndex | Refusal {
  const result = z.array(bounds).safeParse(objects)
  if (!result.success || new Set(result.data.map((o) => o.id)).size !== result.data.length) {
    return refuse('invalid', 'Supply distinct board IDs and finite positive bounds')
  }
  const root = split(result.data.map((item, order) => ({ item, order })))
  return {
    visible: (view) => {
      const found: Entry[] = []
      collect(root, view.region, (entry) => found.push(entry))
      return found.sort((a, b) => a.order - b.order).map((entry) => entry.item)
    },
  }
}
