import {
  type BoardReader,
  type Change,
  type Here,
  isRefusal,
  mostChosen,
  routeEach,
  scene,
} from '@agent-whiteboard/engine'

/** A part of a board. */
export interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
/** Nobody is brought nearer than this many board units, however small what an agent shows. */
const leastShown = { width: 800, height: 500 }

/** Where an agent is that shows people this part of the board. */
export function showing({ x, y, width, height }: Area): Here {
  const pointer = { x: x + width / 2, y: y + height / 2 }
  return {
    pointer,
    camera: {
      ...pointer,
      zoom: 1,
      width: Math.max(width, leastShown.width),
      height: Math.max(height, leastShown.height),
    },
  }
}
/** Where an agent is that made this change: at the last frame that it touched, or else at the last line. */
export function workingAt(reader: BoardReader, { recorded }: Change): Here {
  const touched = new Set(recorded.touched.flatMap((touch) => ('writes' in touch ? [touch.writes.split('/')[0]] : []))),
    all = scene(reader),
    frames = all.filter((frame) => touched.has(frame.id)),
    edges = [...reader.edges.values()].filter((edge) => touched.has(edge.id)),
    last = frames.at(-1),
    line = routeEach(edges.slice(-1), all, reader.edges.values())[0]?.path,
    chosen = [...edges, ...frames].slice(-mostChosen).map(({ id }) => id)
  if (last !== undefined) return { chosen, pointer: { x: last.x + last.width / 2, y: last.y + last.height / 2 } }
  if (line === undefined || isRefusal(line)) return { chosen }
  return { chosen, pointer: { x: line.label.x, y: line.label.y } }
}
