import type { Box, Point } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import { collect, split } from '../model/spatial-index.ts'
import type { Style } from '../model/style.ts'
import type { Region } from '../model/viewport.ts'

type Outlined = Pick<Style, 'preset'> & Partial<Pick<Style, 'degrees' | 'outline' | 'flipX' | 'flipY'>>
export interface Placed extends Box {
  readonly id: FrameId
  readonly parent: FrameId | null
  /** What gives a frame an outline other than its box. */
  readonly style?: Outlined | undefined
  /** Its own size, if this is the box around it as it is turned. */
  readonly flat?: Pick<Box, 'width' | 'height'>
}
type Moved = ReadonlyMap<FrameId, Placed | undefined>
export interface Obstacles {
  /** How many frames a straight line between these points runs over. */
  readonly crossed: (a: Point, b: Point, except: ReadonlySet<string>) => number
  /** The edges of the space that all the frames take up together. */
  readonly around: (except: ReadonlySet<string>) => Region
  /** The frames that a point is in, or on the border of. */
  readonly at: (point: Point) => readonly FrameId[]
}

/** Sorts the frames once, so that a connector looks only at those near it. A large board has thousands of both. */
export function obstaclesIn(frames: readonly Placed[]): Obstacles & { readonly with: (moved: Moved) => Obstacles } {
  const tree = split(frames.map((item, order) => ({ item, order })))
  const outermost = (edge: (box: Box) => number) => {
    const sorted = frames.toSorted((a, b) => edge(a) - edge(b))
    return (moved: Moved, except: ReadonlySet<string>): number => {
      const first = sorted.find((box) => !moved.has(box.id) && !except.has(box.id))
      let least = first === undefined ? Infinity : edge(first)
      for (const box of moved.values()) if (box !== undefined && !except.has(box.id)) least = Math.min(least, edge(box))
      return least
    }
  }
  const top = outermost((box) => box.y),
    left = outermost((box) => box.x),
    bottom = outermost((box) => -box.y - box.height),
    right = outermost((box) => -box.x - box.width)
  /** The same frames, with a few of them somewhere else or gone. */
  const withMoved = (moved: Moved): Obstacles => {
    const near = (region: Region, add: (box: Placed) => void) => {
      collect(tree, region, ({ item }) => {
        if (!moved.has(item.id)) add(item)
      })
      for (const box of moved.values()) if (box !== undefined) add(box)
    }
    return {
      crossed: (a, b, except) => {
        const region = {
          left: Math.min(a.x, b.x),
          right: Math.max(a.x, b.x),
          top: Math.min(a.y, b.y),
          bottom: Math.max(a.y, b.y),
        }
        let count = 0
        near(region, ({ id, x, y, width, height }) => {
          const isOver = region.left < x + width && region.right > x && region.top < y + height && region.bottom > y
          if (isOver && !except.has(id)) count++
        })
        return count
      },
      around: (except) => ({
        top: top(moved, except),
        left: left(moved, except),
        bottom: -bottom(moved, except),
        right: -right(moved, except),
      }),
      at: ({ x, y }) => {
        const found: FrameId[] = []
        near({ left: x, right: x, top: y, bottom: y }, (box) => {
          if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) found.push(box.id)
        })
        return found
      },
    }
  }
  return { ...withMoved(new Map()), with: withMoved }
}
