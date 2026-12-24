import {
  type Box,
  labelRoom,
  labelsOf,
  type Region,
  type Route,
  reachOf,
  semanticLabels,
} from '@agent-whiteboard/engine'
import { memo, type ReactNode } from 'react'
import { DrawnLine } from './drawn-line.tsx'
import { type LineWords, withoutWords } from './line-words.ts'
import { schemeOn } from './on-canvas.ts'

const covered = new WeakMap<Route, Region>()
/** All that a line draws: its bends and curves, its heads and everything written on it. */
function coveredBy(path: Route): Region {
  const known = covered.get(path)
  if (known !== undefined) return known
  const { look, origin } = path,
    { x, y, width, height } = reachOf(path)
  const rooms: readonly Box[] = [
    { x, y, width, height },
    ...labelsOf(path).map((label) => labelRoom(label, look)),
    ...semanticLabels(path).map((one) => {
      const across = one.text.length * 5
      return { x: origin.x + one.x - across, y: origin.y + one.y - 16, width: 2 * across, height: 32 }
    }),
  ]
  const region = {
    left: Math.min(...rooms.map((room) => room.x)),
    right: Math.max(...rooms.map((room) => room.x + room.width)),
    top: Math.min(...rooms.map((room) => room.y)),
    bottom: Math.max(...rooms.map((room) => room.y + room.height)),
  }
  covered.set(path, region)
  return region
}
/** Whether any of a line can be seen, also when both its ends are elsewhere. */
export function isIn(path: Route, region: Region): boolean {
  const { left, right, top, bottom } = coveredBy(path)
  return left <= region.right && right >= region.left && top <= region.bottom && bottom >= region.top
}

interface Placed {
  readonly path: Route
  /** What a screen reader calls it. */
  readonly name: string
  readonly isChosen: boolean
  readonly isOpen: boolean
  /** The words on it that are being written now, in a field of their own. */
  readonly writing: LineWords | undefined
  readonly isOnPaper: boolean
}
/**
 * One line at its place on the board. The layer around it moves and zooms, so while the board is panned the lines
 * themselves stay as they are. `--ao-pixel` is the size of a pixel in board units, and
 * `--ao-reach` how many of them a press may be wide.
 */
export const PlacedLine = memo(function PlacedLine({
  path,
  name,
  isChosen,
  isOpen,
  writing,
  isOnPaper,
}: Placed): ReactNode {
  const { arrow, look, origin } = path
  return (
    <g
      {...(isOpen ? { role: 'button', tabIndex: 0, 'aria-pressed': isChosen } : { role: 'img' })}
      aria-label={name}
      className="ao-line"
      data-line={path.id}
      data-chosen={isChosen}
      style={schemeOn(isOnPaper)}
      transform={`translate(${origin.x} ${origin.y})`}
    >
      <path
        className="ao-line-glow"
        d={arrow.path}
        style={{ strokeWidth: `calc(${look.width}px + 8px * var(--ao-pixel))` }}
      />
      <DrawnLine path={writing === undefined ? path : withoutWords(path, writing.which)} />
      {isOpen ? (
        <path
          className="ao-line-hit"
          d={arrow.path}
          data-grip="line"
          style={{ strokeWidth: `max(${look.width}px, var(--ao-reach) * var(--ao-pixel) * 1px)` }}
        />
      ) : null}
      {isOpen
        ? labelsOf(path).map((label) => {
            const { x, y, width, height } = labelRoom(label, look)
            return (
              <rect
                key={label.which ?? 'first'}
                className="ao-line-label"
                data-grip="label"
                data-which={label.which}
                x={x - origin.x}
                y={y - origin.y}
                width={width}
                height={height}
              />
            )
          })
        : null}
    </g>
  )
})
