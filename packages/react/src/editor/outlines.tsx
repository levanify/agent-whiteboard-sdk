import type { Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { Lifetime } from '../controls/hooks/lifetime.ts'
import type { WorldFrame } from './frame-properties.tsx'
import { World } from './world.tsx'

/** Around a frame, turned as it is. */
function outline({ x, y, width, height, style }: WorldFrame): string {
  const angle = ((style?.degrees ?? 0) * Math.PI) / 180,
    [across, down] = [Math.cos(angle), Math.sin(angle)],
    middle = { x: x + width / 2, y: y + height / 2 }
  const corner = (right: number, below: number) => {
    const [dx, dy] = [(right * width) / 2, (below * height) / 2]
    return `${middle.x + dx * across - dy * down} ${middle.y + dx * down + dy * across}`
  }
  return `M${corner(-1, -1)}L${corner(1, -1)}L${corner(1, 1)}L${corner(-1, 1)}Z`
}
/** The frame that a press or the mouse is on. A drawing is held by its line. */
export const frameUnder = (target: EventTarget | null): string | undefined => {
  const at = target instanceof Element ? target.closest<HTMLElement | SVGElement>('[data-frame], [data-grab]') : null
  return at?.dataset['frame'] ?? at?.dataset['grab']
}

interface Input {
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly chosen: ReadonlySet<string>
  readonly viewport: Viewport
}
/**
 * The lines around what is chosen, and around the frame under the mouse or with the focus. They are as wide at every
 * zoom, so they lie over the board and not in the frames, which stay as they are when one is chosen.
 */
export function Outlines({ byId, chosen, viewport }: Input): ReactNode {
  const [under, setUnder] = useState<string>(),
    [focused, setFocused] = useState<string>()
  const [watch] = useState(() => (svg: SVGSVGElement | null) => {
    const canvas = svg?.closest<HTMLElement>('.ao-board-canvas')
    if (canvas === null || canvas === undefined) return undefined
    const life = new Lifetime()
    life.listen<HTMLElementEventMap, 'pointerover'>(canvas, 'pointerover', ({ target }) => setUnder(frameUnder(target)))
    life.listen<HTMLElementEventMap, 'pointerleave'>(canvas, 'pointerleave', () => setUnder(undefined))
    life.listen<HTMLElementEventMap, 'focusin'>(canvas, 'focusin', ({ target }) =>
      setFocused(target instanceof Element && target.matches(':focus-visible') ? frameUnder(target) : undefined),
    )
    life.listen<HTMLElementEventMap, 'focusout'>(canvas, 'focusout', () => setFocused(undefined))
    return life.close
  })
  const { zoom } = viewport.camera
  const linesOf = (ids: Iterable<string | undefined>) =>
    [...ids].flatMap((id) => {
      const frame = byId.get(id ?? '')
      return frame === undefined ? [] : [outline(frame)]
    })
  const strong = linesOf(focused === undefined ? chosen : new Set([...chosen, focused])).join(''),
    thin = under === undefined || chosen.has(under) ? '' : linesOf([under]).join('')
  return (
    <World viewport={viewport}>
      <svg ref={watch} className="ao-outlines" aria-hidden="true">
        {strong === '' ? null : <path d={strong} strokeWidth={2 / zoom} />}
        {thin === '' ? null : <path d={thin} strokeWidth={1 / zoom} />}
      </svg>
    </World>
  )
}
