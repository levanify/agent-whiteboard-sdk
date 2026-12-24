import { isRefusal } from '../kernel/define/refusal.ts'
import { mapNodes } from '../layout/mind-map.ts'
import { routeEach } from '../layout/routes.ts'
import { type BoardReader, scene } from '../model/frame.ts'

export interface BoardPart {
  /** Only what overlaps this part of the board, in board units. */
  readonly region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly ids?: readonly string[]
  readonly text?: string
}

/** The board as plain data for an agent. Pictures and strokes are described, not included. */
export function describeBoard(state: BoardReader, { region, ids, text }: BoardPart = {}) {
  const asked = ids === undefined ? undefined : new Set(ids),
    words = text?.toLowerCase()
  const placed = scene(state)
  const frames = placed
    .filter(
      (frame) =>
        (asked === undefined || asked.has(frame.id)) &&
        (words === undefined ||
          JSON.stringify([frame.label, frame.matrix, frame.calendar, frame.branches]).toLowerCase().includes(words)) &&
        (region === undefined ||
          (frame.x < region.x + region.width &&
            frame.x + frame.width > region.x &&
            frame.y < region.y + region.height &&
            frame.y + frame.height > region.y)),
    )
    .map(({ clip, local: _local, paint, mapClip: _mapClip, artwork, matrix, branches, calendar, ...frame }) => ({
      ...frame,
      ...(clip ? {} : { clip }),
      ...(paint === null ? { outOfSight: 'its parent hides it completely' } : {}),
      ...(matrix === undefined ? {} : { table: matrix }),
      ...(calendar === undefined ? {} : { schedule: calendar }),
      ...(branches === undefined ? {} : { mindMap: mapNodes({ ...frame, branches }) }),
      ...(artwork === undefined
        ? {}
        : artwork.kind === 'picture'
          ? { picture: { type: artwork.type, across: artwork.across, down: artwork.down } }
          : { stroke: { colour: artwork.colour, width: artwork.width, points: artwork.samples.length } }),
    }))
  const shown = new Set<string>(frames.map((frame) => frame.id)),
    whole = asked === undefined && words === undefined && region === undefined
  const connectors = [...routeEach(state.edges.values(), placed)]
    .filter(
      ({ edge }) =>
        whole ||
        shown.has(edge.from.id) ||
        shown.has(edge.to.id) ||
        asked?.has(edge.id) === true ||
        (words !== undefined && edge.label.toLowerCase().includes(words)),
    )
    .map(({ edge, path }) => ({ ...edge, ...(isRefusal(path) ? { noRoute: path.message } : {}) }))
  const comments = state.margin.comments.filter((comment) => whole || shown.has(comment.at.split('/')[0] ?? ''))
  return { frames, connectors, comments }
}
