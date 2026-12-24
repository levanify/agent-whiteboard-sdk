import { type Difference, isRefusal, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'

/** Outlines around what differs. What was removed is named, because there is nothing else to see of it. */
export function DifferenceMarks({
  marks,
  viewport,
}: {
  readonly marks: readonly Difference[]
  readonly viewport: Viewport
}): ReactNode {
  const { region } = viewport,
    { zoom } = viewport.camera
  return marks.map(({ id, kind, says, box }, index) => {
    if (box === undefined || box.x > region.right || box.x + box.width < region.left) return null
    if (box.y > region.bottom || box.y + box.height < region.top) return null
    const at = viewport.project({ space: 'world', x: box.x, y: box.y })
    if (isRefusal(at)) return null
    const isConnector = id?.startsWith('e_')
    return (
      <span
        key={`${id} ${index}`}
        className="ao-board-mark"
        data-kind={kind}
        data-connector={isConnector || undefined}
        style={{ left: at.x, top: at.y, width: box.width * zoom, height: box.height * zoom }}
      >
        {kind === 'removed' && !isConnector ? <span>{says}</span> : null}
      </span>
    )
  })
}
