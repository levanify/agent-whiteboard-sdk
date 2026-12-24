import {
  type Connector,
  connectorMarks,
  framesOf,
  isRefusal,
  type Route,
  routeEach,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type CSSProperties, createElement, type ReactNode } from 'react'
import type { WorldFrame } from './frame-properties.tsx'
import { onCanvas } from './on-canvas.ts'

const unitsPerSecond = { slow: 24, medium: 48, fast: 96 } as const
/** How the dots of a flow move. The style sheet keeps them still for people who want less movement. */
function moving({ moves }: Mark): { readonly className?: string; readonly style?: CSSProperties } {
  if (moves === undefined) return {}
  const { by, speed, isBack } = moves
  return {
    className: 'ao-line-flow',
    style: {
      '--ao-flow': by,
      animationDuration: `${by / unitsPerSecond[speed]}s`,
      animationDirection: isBack ? 'reverse' : 'normal',
    },
  }
}
const inReact = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
/** The last way of each line, which stays while its ends do. Most of them do in every change of the board. */
const rough = new WeakMap<Connector, { readonly ends: readonly WorldFrame[]; readonly ways: readonly Route[] }>()
/** Where the lines of a board are, more or less. Going round other frames takes long to find, and hardly shows. */
export function roughLines(edges: readonly Connector[], frames: readonly WorldFrame[]): readonly Route[] {
  const byId = new Map(frames.map((frame) => [frame.id, frame]))
  return edges.flatMap((edge) => {
    const ends = framesOf(edge).flatMap((id) => byId.get(id) ?? []),
      before = rough.get(edge)
    if (before?.ends.length === ends.length && ends.every((end, at) => end === before.ends[at])) return before.ways
    const ways = routeEach([edge], ends).flatMap(({ path }) => (isRefusal(path) ? [] : [path]))
    rough.set(edge, { ends, ways })
    return ways
  })
}
/** Where a line starts on the screen. All of it is drawn from there, in board units. */
export function placedAt({ origin }: Route, viewport: Viewport): string | undefined {
  const start = viewport.project({ ...origin, space: 'world' })
  return isRefusal(start) ? undefined : `translate(${start.x} ${start.y}) scale(${viewport.camera.zoom})`
}
type Mark = ReturnType<typeof connectorMarks>[number]
const canvas = 'light-dark(#ffffff, var(--desk))'
/** The rim of the letters and the inside of an open head are like the canvas. All else is drawn on it. */
function tinted({ at, isGround }: Mark): Readonly<Record<string, string | number>> {
  if (isGround === true) return at
  const { fill, stroke } = at,
    isOpen = 'stroke-width' in at && fill === '#ffffff'
  const tint = (colour: string | number) => (String(colour).startsWith('#') ? onCanvas(String(colour)) : colour)
  return {
    ...at,
    ...(fill === undefined ? {} : { fill: isOpen && !('paint-order' in at) ? canvas : tint(fill) }),
    ...(stroke === undefined ? {} : { stroke: 'paint-order' in at ? canvas : tint(stroke) }),
  }
}
/** A line with its heads and label, drawn from the same marks as the SVG export. */
export const DrawnLine = ({ path }: { readonly path: Route }): ReactNode => drawn(connectorMarks(path))
function drawn(marks: readonly Mark[]): ReactNode {
  return marks.map((mark, key) =>
    createElement(
      mark.tag,
      {
        key,
        ...moving(mark),
        ...Object.fromEntries(Object.entries(tinted(mark)).map(([name, said]) => [inReact(name), said])),
      },
      mark.inside === undefined ? mark.text : drawn(mark.inside),
    ),
  )
}
