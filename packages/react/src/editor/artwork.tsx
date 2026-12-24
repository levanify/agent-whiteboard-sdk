import { artworkPaint, type Element, mirror, type Node } from '@agent-whiteboard/engine'
import { createElement, type ReactNode } from 'react'
import type { WorldFrame } from './frame-properties.tsx'
import { onCanvas } from './on-canvas.ts'

const inReact = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
type Tint = (value: string) => string
const asItIs: Tint = (value) => value,
  ink: Tint = (value) => (value.startsWith('#') ? onCanvas(value) : value)
const drawn = (nodes: readonly Node[], tint: Tint): readonly ReactNode[] =>
  nodes.map((node, key) =>
    typeof node === 'string'
      ? node
      : createElement(
          node.name,
          {
            key,
            ...Object.fromEntries(
              Object.entries(node.attributes).map(([name, value]) => [
                name.startsWith('aria-') ? name : inReact(name),
                tint(value),
              ]),
            ),
          },
          ...drawn(node.children, tint),
        ),
  )
/** SVG made by the engine, so that the board and the SVG export are one drawing. */
export function Drawn({ paint, tint }: { readonly paint: readonly Element[]; readonly tint?: Tint }): ReactNode {
  return <>{drawn(paint, tint ?? asItIs)}</>
}

interface Input {
  readonly item: WorldFrame
  /** The size of a pixel in units of the board. */
  readonly pixel: number
}
export function Artwork({ item, pixel }: Input): ReactNode {
  const { artwork } = item
  return (
    <>
      <Drawn paint={artworkPaint(item)} tint={artwork?.kind === 'ink' ? ink : asItIs} />
      {artwork?.kind !== 'ink' ? null : (
        // A thin stroke is hard to hit, so there is a wider one over it that cannot be seen.
        <polyline
          className="ao-board-grab"
          data-stroke={item.id}
          points={artwork.samples.map(({ x, y }) => `${x},${y}`).join(' ')}
          transform={mirror(item)}
          strokeWidth={Math.max(artwork.width, 14 * pixel)}
          data-grab={item.id}
        />
      )}
    </>
  )
}
