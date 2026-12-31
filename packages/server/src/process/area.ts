import {
  type Area,
  type BoardReader,
  branchBox,
  type Connector,
  type Frame,
  isRefusal,
  labelRoom,
  labelsOf,
  mapNodes,
  type Refusal,
  reachOf,
  refuse,
  routeEach,
  scene,
} from '@agent-whiteboard/engine'

const margin = 24

type Side = 'left' | 'right' | 'top' | 'bottom'
type Edges = Readonly<Record<Side, number>>
/** Where each connector is drawn. A label can be wider than its line. */
function reaches(reader: BoardReader, placed: ReturnType<typeof scene>): ReadonlyMap<Connector['id'], Edges> {
  return new Map(
    routeEach(reader.edges.values(), placed).flatMap(({ edge, path }) => {
      if (isRefusal(path)) return []
      const drawn = [reachOf(path), ...labelsOf(path).map((label) => labelRoom(label, path.look))]
      const box = {
        left: Math.min(...drawn.map(({ x }) => x)),
        right: Math.max(...drawn.map(({ x, width }) => x + width)),
        top: Math.min(...drawn.map(({ y }) => y)),
        bottom: Math.max(...drawn.map(({ y, height }) => y + height)),
      }
      return [[edge.id, box]]
    }),
  )
}
/** What the asked frames take up, or the whole board, with a little room around it. */
export function areaOf(reader: BoardReader, ids: readonly string[] | undefined): Area | Refusal {
  const placed = scene(reader),
    asked = ids === undefined ? undefined : new Set(ids)
  const missing = ids?.find((id) => !reader.frames.has(id as Frame['id']))
  if (missing !== undefined) return refuse('not_there', `There is no frame ${missing} on this board`)
  const framed = placed.flatMap((frame): Edges[] => {
    if (asked?.has(frame.id) === false || frame.paint === null) return []
    const nodes = frame.branches === undefined ? [] : mapNodes(frame)
    return [frame.paint, ...nodes.map(branchBox)]
  })
  const boxes = asked === undefined ? [...framed, ...reaches(reader, placed).values()] : framed
  if (boxes.length === 0)
    return asked === undefined
      ? { x: 0, y: 0, width: 400, height: 300 }
      : refuse('invalid', 'None of these frames can be seen. Their parents hide them')
  const x = boxes.reduce((least, box) => Math.min(least, box.left), Infinity) - margin,
    y = boxes.reduce((least, box) => Math.min(least, box.top), Infinity) - margin
  return {
    x,
    y,
    width: boxes.reduce((most, box) => Math.max(most, box.right), -Infinity) + margin - x,
    height: boxes.reduce((most, box) => Math.max(most, box.bottom), -Infinity) + margin - y,
  }
}
/** The board with only the connectors that come near this part, because each one takes time to draw. */
export function near(reader: BoardReader, { x, y, width, height }: Area): BoardReader {
  const seen = reaches(reader, scene(reader))
  const edges = [...reader.edges].filter(([id]) => {
    const box = seen.get(id)
    return box !== undefined && box.right >= x && box.left <= x + width && box.bottom >= y && box.top <= y + height
  })
  const { template, title, frames, children, margin: comments, anchorFor, addressOf, background } = reader
  return {
    background,
    template,
    title,
    frames,
    children,
    margin: comments,
    anchorFor,
    addressOf,
    edges: new Map(edges),
  }
}
