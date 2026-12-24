import {
  type BoardReader,
  isDeep,
  isRefusal,
  patternColour,
  patternStep,
  type Viewport,
} from '@agent-whiteboard/engine'
import type { CSSProperties } from 'react'

type Ground = BoardReader['background']
const line = (way: 'bottom' | 'right', colour: string) => `linear-gradient(to ${way}, ${colour} 1px, transparent 1px)`
/** Lines that are too near to each other are left out by halves. */
export const rasterAt = (zoom: number): number =>
  patternStep * zoom * 2 ** Math.max(0, Math.ceil(Math.log2(10 / (patternStep * zoom))))

/**
 * The board itself. Without a background it has the colour of the page, with dots that stay as far from each other.
 * `snaps` is whether things snap to the grid, which then always shows.
 */
export function groundStyle(ground: Ground, viewport: Viewport, snaps: boolean): CSSProperties {
  const zero = viewport.project({ space: 'world', x: 0, y: 0 })
  if (isRefusal(zero)) return {}
  const raster = rasterAt(viewport.camera.zoom),
    { colour, pattern } = ground ?? {},
    ink = colour === undefined ? 'var(--line-2)' : patternColour(colour),
    paint = (
      colour === undefined ? {} : { '--desk': colour, colorScheme: isDeep(colour) ? 'dark' : 'light' }
    ) as CSSProperties
  if (pattern === 'plain' && !snaps) return { ...paint, backgroundImage: 'none' }
  if (pattern === 'lines' || pattern === 'squares')
    return {
      ...paint,
      backgroundImage: [line('bottom', ink), ...(pattern === 'squares' ? [line('right', ink)] : [])].join(', '),
      backgroundSize: `${raster}px ${raster}px`,
      backgroundPosition: `${zero.x}px ${zero.y}px`,
    }
  const isOwn = pattern === 'dots',
    // The dot is in the middle of its square.
    back = isOwn ? raster / 2 : 0
  return {
    ...paint,
    backgroundPosition: `${zero.x - back}px ${zero.y - back}px`,
    ...(colour === undefined ? {} : { backgroundImage: `radial-gradient(${ink} 1px, transparent 1px)` }),
    ...(isOwn || snaps ? { backgroundSize: `${raster}px ${raster}px` } : {}),
  }
}
/** What is drawn on a board with a colour looks as in every export, so nothing is made lighter in the dark. */
export const groundKind = (ground: Ground): 'deep' | 'light' | undefined =>
  ground?.colour === undefined ? undefined : isDeep(ground.colour) ? 'deep' : 'light'
