import { isRefusal, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import type { Box, Point } from './chosen.ts'
import type { Guide } from './snapping.ts'

interface Input {
  readonly viewport: Viewport
  readonly area: Box | undefined
  readonly guides: readonly Guide[]
}
/** The box that is drawn to choose what is in it, and the lines that show what a frame lines up with. */
export function Guides({ viewport, area, guides }: Input): ReactNode {
  if (area === undefined && guides.length === 0) return null
  const { zoom } = viewport.camera
  const on = ({ x, y }: Point) => {
    const at = viewport.project({ space: 'world', x, y })
    return isRefusal(at) ? { x: 0, y: 0 } : at
  }
  const corner = area === undefined ? undefined : on(area)
  return (
    <svg className="ao-board-guides" aria-hidden="true">
      {area === undefined || corner === undefined ? null : (
        <rect x={corner.x} y={corner.y} width={area.width * zoom} height={area.height * zoom} />
      )}
      {guides.map((guide, i) => {
        const from = on(guide.from),
          to = on(guide.to),
          isAcross = from.y === to.y
        const tick = isAcross ? 'v8m0-4' : 'h8m-4 0'
        return guide.kind === 'line' ? (
          <path key={i} d={`M${from.x} ${from.y}L${to.x} ${to.y}`} />
        ) : (
          <path
            key={i}
            d={`M${from.x - (isAcross ? 0 : 4)} ${from.y - (isAcross ? 4 : 0)}${tick}L${to.x} ${to.y}m${isAcross ? '0-4v8' : '-4 0h8'}`}
          />
        )
      })}
    </svg>
  )
}
