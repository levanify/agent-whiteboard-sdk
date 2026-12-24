import { type Sample, type Viewport, isRefusal } from '@agent-whiteboard/engine'
import { useState, type ReactNode, type PointerEvent } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import type { Controls } from './frame-properties.tsx'
import type { Brush } from './media-controls.tsx'

interface Stroke {
  readonly pointer: number
  readonly start: Viewport
  readonly revision: number
  readonly samples: readonly Sample[]
  readonly line: string
}
interface Options {
  readonly brush: Brush
  readonly viewport: Viewport
  readonly revision: number
  readonly send: Controls['send']
  readonly finish: (issue?: string) => void
}
export function InkPad({ brush, viewport, revision, send, finish }: Options): ReactNode {
  const [stroke, setStroke] = useState<Stroke>()
  function move(e: PointerEvent<HTMLDivElement>, phase: 'begin' | 'move' | 'end') {
    e.stopPropagation()
    if (!e.isPrimary) return
    const first = phase === 'begin',
      down = phase !== 'end'
    if (first) {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
    } else if (e.pointerId !== stroke?.pointer) return
    const start = stroke?.start ?? viewport,
      at = pointIn(e.currentTarget, e)
    const world = start.unproject({ ...at, space: 'pixel' })
    if (isRefusal(world)) {
      finish(world.message)
      return
    }
    const samples = stroke?.samples ?? [],
      last = samples.at(-1)
    const pressure = e.pressure > 0 ? e.pressure : (last?.pressure ?? 0.5)
    const append = last?.x !== world.x || last.y !== world.y || last.pressure !== pressure
    if (append && samples.length >= 4096) {
      finish('Use up to 4096 samples in a stroke.')
      return
    }
    const next = append ? [...samples, { x: world.x, y: world.y, pressure }] : samples
    const since = stroke?.revision ?? revision
    if (down) {
      if (append)
        setStroke({
          start,
          revision: since,
          pointer: e.pointerId,
          samples: next,
          line: (stroke?.line ?? '') + ' ' + at.x + ',' + at.y,
        })
      return
    }
    if (next.length > 1) send([{ edit: 'drawStroke', ...brush, samples: next }], 'Draw stroke', since)
    finish()
  }
  return (
    <div
      style={{ position: 'absolute', inset: 0, cursor: 'crosshair' }}
      onPointerDown={(e) => move(e, 'begin')}
      onPointerMove={(e) => move(e, 'move')}
      onPointerUp={(e) => move(e, 'end')}
      onPointerCancel={() => finish()}
      onLostPointerCapture={() => setStroke(undefined)}
      onWheel={(e) => e.stopPropagation()}
    >
      {stroke === undefined ? null : (
        <svg width="100%" height="100%" aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <polyline
            points={stroke.line}
            fill="none"
            stroke={brush.colour}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={brush.width * stroke.start.camera.zoom}
          />
        </svg>
      )}
    </div>
  )
}
